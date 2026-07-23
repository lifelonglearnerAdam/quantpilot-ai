import { BadGatewayException, BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';

import type {
  AssetDefinition,
  DataSourceInfo,
  MarketOverview,
  MarketSnapshot,
  MarketSymbol,
  PriceBar,
} from '@shared/market-research.interface';
import { ASSET_CATALOG, isMarketSymbol, type IndustryEtfDefinition } from './asset-catalog';

interface HistoricalSeries {
  symbol: string;
  bars: PriceBar[];
  source: DataSourceInfo;
}

interface CacheEntry {
  expiresAt: number;
  value: HistoricalSeries;
}

interface SnapshotManifest {
  generatedAt: string;
  symbols: Record<MarketSymbol, {
    generatedAt?: string;
    file: string;
    firstDate: string;
    lastDate: string;
    rows: number;
    sha256: string;
    sourceUrl: string;
  }>;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CACHE_TTL_MS = 10 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 10_000;
const AUTO_REFRESH_MS = 10 * 60 * 1000;

function finiteNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeDate(value: string) {
  return value.replaceAll('-', '');
}

function validateDateRange(startDate: string, endDate: string, maxYears = 15) {
  if (!DATE_PATTERN.test(startDate) || !DATE_PATTERN.test(endDate)) {
    throw new BadRequestException('日期必须使用 YYYY-MM-DD 格式');
  }
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
    throw new BadRequestException('开始日期必须早于结束日期');
  }
  const days = (end - start) / 86_400_000;
  if (days > 365.25 * maxYears) {
    throw new BadRequestException('单次查询最长支持 15 年');
  }
}

export function parseEastmoneyKlines(rows: unknown): PriceBar[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (typeof row !== 'string') return [];
    const fields = row.split(',');
    const open = finiteNumber(fields[1]);
    const close = finiteNumber(fields[2]);
    const high = finiteNumber(fields[3]);
    const low = finiteNumber(fields[4]);
    const volume = finiteNumber(fields[5]);
    const amount = finiteNumber(fields[6]);
    if (!DATE_PATTERN.test(fields[0]) || open === null || close === null || high === null || low === null || volume === null) {
      return [];
    }
    return [{ date: fields[0], open, close, high, low, volume, amount }];
  });
}

export function parseSnapshotCsv(csv: string): PriceBar[] {
  const rows = csv.trim().split(/\r?\n/);
  if (rows.shift()?.trim() !== 'date,open,close,high,low,volume,amount') return [];
  return parseEastmoneyKlines(rows);
}

function percentChange(current: number, previous: number | undefined) {
  if (!previous || previous === 0) return null;
  return Number((((current / previous) - 1) * 100).toFixed(2));
}

@Injectable()
export class MarketDataService {
  private readonly cache = new Map<string, CacheEntry>();
  private snapshotManifest: SnapshotManifest | null = null;

  constructor() {
    const autoRefreshTimer = setInterval(() => {
      this.cache.clear();
      void this.overview().catch(() => undefined);
    }, AUTO_REFRESH_MS);
    autoRefreshTimer.unref();
  }

  catalog() {
    return Object.values(ASSET_CATALOG).map(({ eastmoneySecId: _eastmoney, yahooSymbol: _yahoo, ...asset }) => asset);
  }

  async history(symbolValue: string, startDate: string, endDate: string, maxYears = 15): Promise<HistoricalSeries> {
    if (!isMarketSymbol(symbolValue)) throw new BadRequestException('不支持该标的');
    validateDateRange(startDate, endDate, maxYears);
    const cacheKey = `${symbolValue}:${startDate}:${endDate}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const errors: string[] = [];
    let value: HistoricalSeries | null = null;
    try {
      value = await this.fetchEastmoney(symbolValue, startDate, endDate);
    } catch (error) {
      errors.push(`东方财富：${(error as Error).message}`);
    }
    if (!value) {
      try {
        value = await this.fetchYahoo(symbolValue, startDate, endDate);
      } catch (error) {
        errors.push(`Yahoo Finance：${(error as Error).message}`);
      }
    }
    if (!value) {
      try {
        value = this.readSnapshot(symbolValue, startDate, endDate);
      } catch (error) {
        errors.push(`审计快照：${(error as Error).message}`);
      }
    }
    if (!value || value.bars.length < 2) {
      throw new BadGatewayException(`公开行情源暂时不可用。${errors.join('；')}`);
    }
    this.cache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, value });
    return value;
  }

  async industryEtfHistory(
    asset: IndustryEtfDefinition,
    startDate: string,
    endDate: string,
    maxYears = 15,
  ): Promise<HistoricalSeries> {
    validateDateRange(startDate, endDate, maxYears);
    const cacheKey = `industry:${asset.code}:${startDate}:${endDate}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    try {
      const value = await this.fetchEastmoneyAsset(asset.code, asset, startDate, endDate);
      this.cache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, value });
      return value;
    } catch (error) {
      throw new BadGatewayException(
        `${asset.name}（${asset.code}）公开前复权行情不可用，十行业池失败关闭：${(error as Error).message}`,
      );
    }
  }

  async overview(forceRefresh = false): Promise<MarketOverview> {
    if (forceRefresh) this.cache.clear();
    const endDate = new Date().toISOString().slice(0, 10);
    const startDate = new Date(Date.now() - 430 * 86_400_000).toISOString().slice(0, 10);
    const symbols = Object.keys(ASSET_CATALOG) as MarketSymbol[];
    const settled = await Promise.allSettled(symbols.map((symbol) => this.history(symbol, startDate, endDate)));
    const snapshots: MarketSnapshot[] = settled.map((result, index) => {
      const symbol = symbols[index];
      const asset = ASSET_CATALOG[symbol];
      if (result.status === 'rejected') {
        return {
          symbol,
          name: asset.name,
          date: null,
          fetchedAt: null,
          close: null,
          dailyChangePercent: null,
          twentyDayChangePercent: null,
          oneYearChangePercent: null,
          provider: null,
          sourceUrl: null,
          status: 'unavailable',
          message: (result.reason as Error).message,
        };
      }
      const { bars, source } = result.value;
      const latest = bars.at(-1)!;
      return {
        symbol,
        name: asset.name,
        date: latest.date,
        fetchedAt: source.fetchedAt,
        close: latest.close,
        dailyChangePercent: percentChange(latest.close, bars.at(-2)?.close),
        twentyDayChangePercent: percentChange(latest.close, bars.at(-21)?.close ?? bars[0]?.close),
        oneYearChangePercent: percentChange(latest.close, bars.at(-253)?.close ?? bars[0]?.close),
        provider: source.providerLabel,
        sourceUrl: source.sourceUrl,
        status: 'available',
      };
    });
    const generatedAt = new Date().toISOString();
    return {
      generatedAt,
      snapshots,
      disclosure: '本页是交易日日线快照，不是盘中实时行情。服务端使用10分钟缓存；公开行情源失败时可能回退到更早的校验快照。交易前应核对交易所或持牌数据源。',
      autoRefresh: {
        enabled: true,
        intervalMinutes: AUTO_REFRESH_MS / 60_000,
        nextRefreshAt: new Date(Date.parse(generatedAt) + AUTO_REFRESH_MS).toISOString(),
        sourceMode: 'public_daily',
      },
    };
  }

  private async fetchEastmoney(symbol: MarketSymbol, startDate: string, endDate: string): Promise<HistoricalSeries> {
    const asset = ASSET_CATALOG[symbol];
    return this.fetchEastmoneyAsset(symbol, asset, startDate, endDate);
  }

  private async fetchEastmoneyAsset(
    symbol: string,
    asset: Pick<AssetDefinition, 'eastmoneySecId' | 'assetType'> | IndustryEtfDefinition,
    startDate: string,
    endDate: string,
  ): Promise<HistoricalSeries> {
    const params = new URLSearchParams({
      secid: asset.eastmoneySecId,
      klt: '101',
      fqt: '1',
      lmt: '5000',
      beg: normalizeDate(startDate),
      end: normalizeDate(endDate),
      fields1: 'f1,f2,f3,f4,f5,f6',
      fields2: 'f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61',
    });
    const sourceUrl = `https://push2his.eastmoney.com/api/qt/stock/kline/get?${params.toString()}`;
    const response = await fetch(sourceUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'QuantPilot-Research/0.4 (+public-market-data)',
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json() as { data?: { klines?: unknown } | null };
    const bars = parseEastmoneyKlines(payload.data?.klines);
    if (bars.length < 2) throw new Error('返回数据不足');
    return {
      symbol,
      bars,
      source: {
        provider: 'eastmoney',
        providerLabel: '东方财富公开行情',
        fetchedAt: new Date().toISOString(),
        adjusted: 'assetType' in asset ? asset.assetType === 'etf' : true,
        timezone: 'Asia/Shanghai',
        sourceUrl,
        usageNote: '公开接口仅用于个人研究原型；稳定性和授权范围需在商业化前与数据提供方确认。',
      },
    };
  }

  private async fetchYahoo(symbol: MarketSymbol, startDate: string, endDate: string): Promise<HistoricalSeries> {
    const asset = ASSET_CATALOG[symbol];
    const period1 = Math.floor(Date.parse(`${startDate}T00:00:00Z`) / 1000);
    const period2 = Math.floor(Date.parse(`${endDate}T23:59:59Z`) / 1000);
    const params = new URLSearchParams({
      period1: String(period1),
      period2: String(period2),
      interval: '1d',
      events: 'history',
      includeAdjustedClose: 'true',
    });
    const sourceUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset.yahooSymbol)}?${params.toString()}`;
    const response = await fetch(sourceUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 QuantPilot-Research/0.4' },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json() as {
      chart?: {
        result?: Array<{
          timestamp?: number[];
          indicators?: {
            quote?: Array<{ open?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null>; close?: Array<number | null>; volume?: Array<number | null> }>;
            adjclose?: Array<{ adjclose?: Array<number | null> }>;
          };
        }>;
      };
    };
    const result = payload.chart?.result?.[0];
    const quote = result?.indicators?.quote?.[0];
    const adjusted = result?.indicators?.adjclose?.[0]?.adjclose;
    const bars = (result?.timestamp ?? []).flatMap((timestamp, index) => {
      const open = finiteNumber(quote?.open?.[index]);
      const close = finiteNumber(adjusted?.[index] ?? quote?.close?.[index]);
      const high = finiteNumber(quote?.high?.[index]);
      const low = finiteNumber(quote?.low?.[index]);
      const volume = finiteNumber(quote?.volume?.[index]) ?? 0;
      if (open === null || close === null || high === null || low === null) return [];
      return [{
        date: new Date(timestamp * 1000).toISOString().slice(0, 10),
        open,
        close,
        high,
        low,
        volume,
        amount: null,
      }];
    });
    if (bars.length < 2) throw new Error('返回数据不足');
    return {
      symbol,
      bars,
      source: {
        provider: 'yahoo',
        providerLabel: 'Yahoo Finance（故障回退）',
        fetchedAt: new Date().toISOString(),
        adjusted: true,
        timezone: 'Asia/Shanghai',
        sourceUrl,
        usageNote: '仅在主数据源不可用时回退；公开接口稳定性与授权范围需在商业化前确认。',
      },
    };
  }

  private readSnapshot(symbol: MarketSymbol, startDate: string, endDate: string): HistoricalSeries {
    const snapshotDirectory = join(__dirname, 'snapshots');
    if (!this.snapshotManifest) {
      this.snapshotManifest = JSON.parse(
        readFileSync(join(snapshotDirectory, 'manifest.json'), 'utf8'),
      ) as SnapshotManifest;
    }
    const metadata = this.snapshotManifest.symbols[symbol];
    if (!metadata) throw new Error('该标的没有快照');
    const content = readFileSync(join(snapshotDirectory, metadata.file), 'utf8');
    const actualHash = createHash('sha256').update(content).digest('hex');
    if (actualHash !== metadata.sha256) throw new Error('文件校验失败');
    const bars = parseSnapshotCsv(content).filter((bar) => bar.date >= startDate && bar.date <= endDate);
    if (bars.length < 2) throw new Error(`请求区间不在快照覆盖范围 ${metadata.firstDate}—${metadata.lastDate}`);
    return {
      symbol,
      bars,
      source: {
        provider: 'snapshot',
        providerLabel: `东方财富公开行情快照（截至${metadata.lastDate}）`,
        fetchedAt: metadata.generatedAt ?? this.snapshotManifest.generatedAt,
        adjusted: true,
        timezone: 'Asia/Shanghai',
        sourceUrl: metadata.sourceUrl,
        usageNote: '云端无法访问在线行情时使用的只读前复权快照；文件带SHA-256校验，不代表实时价格。',
      },
    };
  }
}

export type { HistoricalSeries };
