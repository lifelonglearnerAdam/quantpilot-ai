import { BadRequestException, Injectable } from '@nestjs/common';

import type {
  EarningsCompany,
  EarningsFeed,
  EarningsReport,
  MarketSymbol,
} from '@shared/market-research.interface';
import { ASSET_CATALOG, isMarketSymbol } from './asset-catalog';

interface CompanyDefinition {
  ticker: string;
  name: string;
  market: string;
  cik?: string;
  officialUrl: string;
  disclosureUrl: string;
}

interface SecSubmissions {
  filings?: {
    recent?: {
      form?: string[];
      filingDate?: string[];
      reportDate?: Array<string | null>;
      accessionNumber?: string[];
      primaryDocument?: string[];
    };
  };
}

const REFRESH_MS = 10 * 60 * 1000;
const FORCE_MIN_INTERVAL_MS = 60 * 1000;
const COMPANY_CACHE_MS = 30 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;
const USER_AGENT = 'QuantPilot-Research/0.7 https://ocnqg3jyaqky.feishuapp.com/app/app_17a9rhvbek7';

const US_COMPANIES: Record<string, CompanyDefinition> = {
  AAPL: { ticker: 'AAPL', name: 'Apple', market: 'US', cik: '0000320193', officialUrl: 'https://www.apple.com/newsroom/', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=320193' },
  MSFT: { ticker: 'MSFT', name: 'Microsoft', market: 'US', cik: '0000789019', officialUrl: 'https://news.microsoft.com/', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=789019' },
  NVDA: { ticker: 'NVDA', name: 'NVIDIA', market: 'US', cik: '0001045810', officialUrl: 'https://nvidianews.nvidia.com/', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=1045810' },
  AMZN: { ticker: 'AMZN', name: 'Amazon', market: 'US', cik: '0001018724', officialUrl: 'https://www.aboutamazon.com/news', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=1018724' },
  GOOGL: { ticker: 'GOOGL', name: 'Alphabet', market: 'US', cik: '0001652044', officialUrl: 'https://blog.google/', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=1652044' },
  META: { ticker: 'META', name: 'Meta', market: 'US', cik: '0001326801', officialUrl: 'https://about.fb.com/news/', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=1326801' },
  TSLA: { ticker: 'TSLA', name: 'Tesla', market: 'US', cik: '0001318605', officialUrl: 'https://ir.tesla.com/', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=1318605' },
  AVGO: { ticker: 'AVGO', name: 'Broadcom', market: 'US', cik: '0001730168', officialUrl: 'https://investors.broadcom.com/', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=1730168' },
  BRKA: { ticker: 'BRK.A', name: 'Berkshire Hathaway', market: 'US', cik: '0001067983', officialUrl: 'https://www.berkshirehathaway.com/', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=1067983' },
  JPM: { ticker: 'JPM', name: 'JPMorgan', market: 'US', cik: '0000019617', officialUrl: 'https://www.jpmorganchase.com/ir', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=19617' },
  V: { ticker: 'V', name: 'Visa', market: 'US', cik: '0001403161', officialUrl: 'https://investor.visa.com/', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=1403161' },
  GS: { ticker: 'GS', name: 'Goldman Sachs', market: 'US', cik: '0000886982', officialUrl: 'https://www.goldmansachs.com/investor-relations/', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=886982' },
  WMT: { ticker: 'WMT', name: 'Walmart', market: 'US', cik: '0000104169', officialUrl: 'https://stock.walmart.com/', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=104169' },
  AMD: { ticker: 'AMD', name: 'AMD', market: 'US', cik: '0000002488', officialUrl: 'https://ir.amd.com/', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=2488' },
  NFLX: { ticker: 'NFLX', name: 'Netflix', market: 'US', cik: '0001065280', officialUrl: 'https://ir.netflix.net/', disclosureUrl: 'https://www.sec.gov/edgar/browse/?CIK=1065280' },
};

const HK_COMPANIES: Record<string, CompanyDefinition> = {
  '0700.HK': { ticker: '0700.HK', name: '腾讯控股', market: 'HK', officialUrl: 'https://www.tencent.com/en-us/investors.html', disclosureUrl: 'https://www.hkexnews.hk/index.htm' },
  '9988.HK': { ticker: '9988.HK', name: '阿里巴巴', market: 'HK', officialUrl: 'https://www.alibabagroup.com/en-US/ir-home', disclosureUrl: 'https://www.hkexnews.hk/index.htm' },
  '3690.HK': { ticker: '3690.HK', name: '美团', market: 'HK', officialUrl: 'https://about.meituan.com/en/investor', disclosureUrl: 'https://www.hkexnews.hk/index.htm' },
  '1810.HK': { ticker: '1810.HK', name: '小米集团', market: 'HK', officialUrl: 'https://ir.mi.com/', disclosureUrl: 'https://www.hkexnews.hk/index.htm' },
  '1211.HK': { ticker: '1211.HK', name: '比亚迪', market: 'HK', officialUrl: 'https://www.bydglobal.com/en/InvestorRelations.html', disclosureUrl: 'https://www.hkexnews.hk/index.htm' },
  '9618.HK': { ticker: '9618.HK', name: '京东集团', market: 'HK', officialUrl: 'https://ir.jd.com/', disclosureUrl: 'https://www.hkexnews.hk/index.htm' },
  '9888.HK': { ticker: '9888.HK', name: '百度', market: 'HK', officialUrl: 'https://ir.baidu.com/', disclosureUrl: 'https://www.hkexnews.hk/index.htm' },
  '9999.HK': { ticker: '9999.HK', name: '网易', market: 'HK', officialUrl: 'https://ir.netease.com/', disclosureUrl: 'https://www.hkexnews.hk/index.htm' },
};

const CN_COMPANIES: Record<string, CompanyDefinition> = {
  '600519.SH': { ticker: '600519.SH', name: '贵州茅台', market: 'CN', officialUrl: 'https://www.moutai.com.cn/', disclosureUrl: 'https://www.cninfo.com.cn/' },
  '300750.SZ': { ticker: '300750.SZ', name: '宁德时代', market: 'CN', officialUrl: 'https://www.catl.com/en/investor/', disclosureUrl: 'https://www.cninfo.com.cn/' },
  '601318.SH': { ticker: '601318.SH', name: '中国平安', market: 'CN', officialUrl: 'https://group.pingan.com/investor-relations.html', disclosureUrl: 'https://www.cninfo.com.cn/' },
  '600036.SH': { ticker: '600036.SH', name: '招商银行', market: 'CN', officialUrl: 'https://www.cmbchina.com/ir/', disclosureUrl: 'https://www.cninfo.com.cn/' },
  '000333.SZ': { ticker: '000333.SZ', name: '美的集团', market: 'CN', officialUrl: 'https://www.midea.com/global/about-midea/investor-relations', disclosureUrl: 'https://www.cninfo.com.cn/' },
};

const INDEX_UNIVERSE: Record<MarketSymbol, CompanyDefinition[]> = {
  CSI300: [CN_COMPANIES['600519.SH'], CN_COMPANIES['300750.SZ'], CN_COMPANIES['601318.SH'], CN_COMPANIES['600036.SH'], CN_COMPANIES['000333.SZ']],
  GOLD_ETF: [],
  CSI500: [],
  SSE50: [CN_COMPANIES['600519.SH'], CN_COMPANIES['601318.SH'], CN_COMPANIES['600036.SH']],
  SP500_QDII: [US_COMPANIES.AAPL, US_COMPANIES.MSFT, US_COMPANIES.NVDA, US_COMPANIES.AMZN, US_COMPANIES.GOOGL, US_COMPANIES.META, US_COMPANIES.TSLA, US_COMPANIES.AVGO, US_COMPANIES.BRKA, US_COMPANIES.JPM],
  NASDAQ100_QDII: [US_COMPANIES.AAPL, US_COMPANIES.MSFT, US_COMPANIES.NVDA, US_COMPANIES.AMZN, US_COMPANIES.GOOGL, US_COMPANIES.META, US_COMPANIES.TSLA, US_COMPANIES.AVGO, US_COMPANIES.AMD, US_COMPANIES.NFLX],
  HANGSENG_INDEX: [HK_COMPANIES['0700.HK'], HK_COMPANIES['9988.HK'], HK_COMPANIES['3690.HK'], HK_COMPANIES['1810.HK'], HK_COMPANIES['1211.HK'], HK_COMPANIES['9618.HK'], HK_COMPANIES['9888.HK'], HK_COMPANIES['9999.HK']],
  HSTECH_QDII: [HK_COMPANIES['0700.HK'], HK_COMPANIES['9988.HK'], HK_COMPANIES['3690.HK'], HK_COMPANIES['1810.HK'], HK_COMPANIES['9618.HK'], HK_COMPANIES['9888.HK'], HK_COMPANIES['9999.HK']],
  DOW_JONES: [US_COMPANIES.AAPL, US_COMPANIES.MSFT, US_COMPANIES.NVDA, US_COMPANIES.AMZN, US_COMPANIES.JPM, US_COMPANIES.V, US_COMPANIES.GS, US_COMPANIES.WMT],
  DOW30_QDII: [US_COMPANIES.AAPL, US_COMPANIES.MSFT, US_COMPANIES.NVDA, US_COMPANIES.AMZN, US_COMPANIES.JPM, US_COMPANIES.V, US_COMPANIES.GS, US_COMPANIES.WMT],
};

const cache = new Map<MarketSymbol, { expiresAt: number; value: EarningsFeed }>();
const companyCache = new Map<string, { expiresAt: number; value: EarningsCompany }>();

function filingUrl(cik: string, accession: string, primaryDocument: string) {
  return `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replaceAll('-', '')}/${primaryDocument}`;
}

async function fetchLatestSecReport(company: CompanyDefinition): Promise<EarningsReport | null> {
  if (!company.cik) return null;
  const response = await fetch(`https://data.sec.gov/submissions/CIK${company.cik}.json`, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`SEC HTTP ${response.status}`);
  const payload = await response.json() as SecSubmissions;
  const recent = payload.filings?.recent;
  if (!recent?.form || !recent.filingDate || !recent.accessionNumber || !recent.primaryDocument) return null;
  const financialIndex = recent.form.findIndex((form) => form === '10-K' || form === '10-Q');
  const fallbackIndex = recent.form.findIndex((form) => form === '8-K');
  const index = financialIndex >= 0 ? financialIndex : fallbackIndex;
  if (index >= 0) {
    const form = recent.form[index] as EarningsReport['form'];
    const accession = recent.accessionNumber[index];
    const document = recent.primaryDocument[index];
    const filedAt = recent.filingDate[index];
    if (!accession || !document || !filedAt) return null;
    return {
      form,
      filedAt,
      reportPeriod: recent.reportDate?.[index] ?? null,
      title: `${company.name} ${form} 公共申报`,
      url: filingUrl(company.cik, accession, document),
      source: 'SEC EDGAR',
    };
  }
  return null;
}

async function buildCompany(company: CompanyDefinition): Promise<EarningsCompany> {
  if (!company.cik) {
    return {
      ticker: company.ticker,
      name: company.name,
      market: company.market,
      status: 'public_link',
      latestReport: null,
      officialUrl: company.officialUrl,
      disclosureUrl: company.disclosureUrl,
      message: '港股或 A 股公司披露入口已提供；最新财报请在交易所公告或公司 IR 页面核对。',
    };
  }
  try {
    const latestReport = await fetchLatestSecReport(company);
    return {
      ticker: company.ticker,
      name: company.name,
      market: company.market,
      status: latestReport ? 'available' : 'unavailable',
      latestReport,
      officialUrl: company.officialUrl,
      disclosureUrl: company.disclosureUrl,
      message: latestReport ? '已取得 SEC 最近一份季度或年度申报；没有 10-Q/10-K 时才回退 8-K。' : 'SEC 未返回可用的最近财报申报。',
    };
  } catch (error) {
    return {
      ticker: company.ticker,
      name: company.name,
      market: company.market,
      status: 'unavailable',
      latestReport: null,
      officialUrl: company.officialUrl,
      disclosureUrl: company.disclosureUrl,
      message: `自动获取失败：${(error as Error).message}；请打开官方披露入口。`,
    };
  }
}

async function loadCompany(company: CompanyDefinition, forceRefresh: boolean): Promise<EarningsCompany> {
  const current = companyCache.get(company.ticker);
  if (current && !forceRefresh && current.expiresAt > Date.now()) return current.value;
  const value = await buildCompany(company);
  companyCache.set(company.ticker, { value, expiresAt: Date.now() + COMPANY_CACHE_MS });
  return value;
}

@Injectable()
export class EarningsFeedService {
  async getFeed(symbolValue: string, forceRefresh = false): Promise<EarningsFeed> {
    if (!isMarketSymbol(symbolValue)) throw new BadRequestException('不支持该指数的财报追踪');
    const symbol = symbolValue as MarketSymbol;
    const current = cache.get(symbol);
    const now = Date.now();
    if (current && !forceRefresh && current.expiresAt > now) return current.value;
    if (current && forceRefresh && now - (current.expiresAt - REFRESH_MS) < FORCE_MIN_INTERVAL_MS) return current.value;
    const generatedAt = new Date().toISOString();
    const companies = await Promise.all(INDEX_UNIVERSE[symbol].map((company) => loadCompany(company, forceRefresh)));
    const value: EarningsFeed = {
      symbol,
      indexLabel: ASSET_CATALOG[symbol].name,
      generatedAt,
      companies,
      availableCount: companies.filter((company) => company.status === 'available').length,
      publicLinkCount: companies.filter((company) => company.status === 'public_link').length,
      disclosure: '美国公司自动读取 SEC 公共申报，优先选择最近一份 10-Q 或 10-K，没有季度/年度申报时才回退 8-K；港股和 A 股先提供交易所/公司 IR 入口。财报全文、电话会议和商业数据授权不通过爬虫绕过。',
      autoRefresh: {
        enabled: true,
        intervalMinutes: REFRESH_MS / 60_000,
        nextRefreshAt: new Date(Date.parse(generatedAt) + REFRESH_MS).toISOString(),
        sourceMode: 'public_filings_and_official_links',
      },
    };
    cache.set(symbol, { value, expiresAt: now + REFRESH_MS });
    return value;
  }
}
