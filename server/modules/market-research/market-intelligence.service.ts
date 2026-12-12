import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { createHash } from 'crypto';
import { XMLParser } from 'fast-xml-parser';

import type {
  IntelligenceCategory,
  IntelligenceImpact,
  IntelligenceItem,
  IntelligenceSourceStatus,
  MarketIntelligenceFeed,
} from '@shared/market-research.interface';

type SourceType = IntelligenceItem['sourceType'];

interface FeedSource {
  id: string;
  name: string;
  url: string;
  sourceType: SourceType;
  defaultCategory: IntelligenceCategory;
  entity?: string;
  forceInclude?: boolean;
  isGdelt?: boolean;
}

interface RawSyndicationItem {
  title: string;
  url: string;
  summary: string;
  publishedAt: string;
}

interface CacheEntry {
  value: MarketIntelligenceFeed;
  expiresAt: number;
}

const SERVER_CACHE_MS = 5 * 60 * 1000;
const FORCE_MIN_INTERVAL_MS = 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;
const CLIENT_POLL_SECONDS = 60;
const MAX_ITEM_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const USER_AGENT = 'QuantPilot-Research/0.6 https://ocnqg3jyaqky.feishuapp.com/app/app_17a9rhvbek7';

const TRACKED_ENTITY_ALIASES: Array<{ name: string; aliases: string[] }> = [
  { name: 'Apple', aliases: ['apple', 'aapl'] },
  { name: 'Microsoft', aliases: ['microsoft', 'msft'] },
  { name: 'NVIDIA', aliases: ['nvidia', 'nvda'] },
  { name: 'Alphabet', aliases: ['alphabet', 'google', 'googl'] },
  { name: 'Amazon', aliases: ['amazon', 'amzn'] },
  { name: 'Meta', aliases: ['meta platforms', 'facebook', 'meta'] },
  { name: 'Tesla', aliases: ['tesla', 'tsla'] },
  { name: 'Broadcom', aliases: ['broadcom', 'avgo'] },
  { name: 'Berkshire Hathaway', aliases: ['berkshire hathaway', 'brk.a', 'brk.b'] },
  { name: 'JPMorgan', aliases: ['jpmorgan', 'jpmorgan chase', 'jpm'] },
];

const SOURCES: FeedSource[] = [
  { id: 'bbc-world', name: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', sourceType: 'news_index', defaultCategory: 'geopolitical' },
  { id: 'un-news', name: 'UN News', url: 'https://news.un.org/feed/subscribe/en/news/all/rss.xml', sourceType: 'official', defaultCategory: 'geopolitical' },
  { id: 'dw-world', name: 'Deutsche Welle World', url: 'https://rss.dw.com/rdf/rss-en-world', sourceType: 'news_index', defaultCategory: 'geopolitical' },
  { id: 'npr-world', name: 'NPR World', url: 'https://feeds.npr.org/1004/rss.xml', sourceType: 'news_index', defaultCategory: 'geopolitical' },
  { id: 'federal-reserve', name: 'Federal Reserve', url: 'https://www.federalreserve.gov/feeds/press_all.xml', sourceType: 'official', defaultCategory: 'monetary_policy', forceInclude: true },
  { id: 'sec-current', name: 'SEC EDGAR current filings', url: 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&output=atom', sourceType: 'regulatory', defaultCategory: 'regulation' },
  { id: 'apple-newsroom', name: 'Apple Newsroom', url: 'https://www.apple.com/newsroom/rss-feed.rss', sourceType: 'official', defaultCategory: 'company', entity: 'Apple', forceInclude: true },
  { id: 'microsoft-blog', name: 'Microsoft official blog', url: 'https://blogs.microsoft.com/feed/', sourceType: 'official', defaultCategory: 'company', entity: 'Microsoft', forceInclude: true },
  { id: 'nvidia-newsroom', name: 'NVIDIA Newsroom', url: 'https://nvidianews.nvidia.com/rss.xml', sourceType: 'official', defaultCategory: 'company', entity: 'NVIDIA', forceInclude: true },
  { id: 'google-blog', name: 'Google official blog', url: 'https://blog.google/rss/', sourceType: 'official', defaultCategory: 'company', entity: 'Alphabet', forceInclude: true },
  { id: 'meta-newsroom', name: 'Meta Newsroom', url: 'https://about.fb.com/news/feed/', sourceType: 'official', defaultCategory: 'company', entity: 'Meta', forceInclude: true },
  { id: 'amazon-news', name: 'Amazon official news', url: 'https://www.aboutamazon.com/news/rss', sourceType: 'official', defaultCategory: 'company', entity: 'Amazon', forceInclude: true },
  { id: 'broadcom-news', name: 'Broadcom investor news', url: 'https://investors.broadcom.com/rss/news-releases.xml?items=15', sourceType: 'official', defaultCategory: 'company', entity: 'Broadcom', forceInclude: true },
  { id: 'google-news-etf-companies', name: 'Google News: ETF core companies', url: 'https://news.google.com/rss/search?q=(Apple%20OR%20Microsoft%20OR%20Nvidia%20OR%20Alphabet%20OR%20Amazon%20OR%20Meta%20OR%20Tesla%20OR%20Broadcom%20OR%20Berkshire%20Hathaway%20OR%20JPMorgan)%20when%3A1d&hl=en-US&gl=US&ceid=US%3Aen', sourceType: 'news_index', defaultCategory: 'company' },
  { id: 'gdelt-events', name: 'GDELT public event index', url: 'https://api.gdeltproject.org/api/v2/doc/doc', sourceType: 'news_index', defaultCategory: 'geopolitical', isGdelt: true },
];

const CRITICAL_TERMS = [
  'war', 'invasion', 'missile', 'nuclear', 'terrorist attack', 'ceasefire', 'martial law',
  'bank collapse', 'bank failure', 'default', 'trading halt', 'cyberattack', 'pandemic',
  '战争', '入侵', '导弹', '核', '停火', '银行倒闭', '违约', '熔断', '网络攻击', '疫情',
];

const HIGH_TERMS = [
  'sanction', 'tariff', 'export control', 'central bank', 'federal reserve', 'interest rate',
  'inflation', 'jobs report', 'unemployment', 'antitrust', 'earnings', 'guidance', 'acquisition',
  'chip', 'semiconductor', 'supply chain', 'port closure', 'earthquake', 'hurricane', 'oil price',
  '制裁', '关税', '出口管制', '央行', '利率', '通胀', '就业', '反垄断', '财报', '指引', '并购',
  '芯片', '半导体', '供应链', '港口', '地震', '飓风', '油价',
];

const CATEGORY_TERMS: Array<{ category: IntelligenceCategory; terms: string[] }> = [
  { category: 'geopolitical', terms: ['war', 'invasion', 'missile', 'nuclear', 'ceasefire', 'sanction', '战争', '入侵', '导弹', '核', '停火', '制裁'] },
  { category: 'monetary_policy', terms: ['central bank', 'federal reserve', 'interest rate', 'inflation', 'jobs report', 'unemployment', '央行', '利率', '通胀', '就业'] },
  { category: 'regulation', terms: ['sec ', 'antitrust', 'tariff', 'export control', 'regulator', 'lawsuit', '监管', '反垄断', '关税', '出口管制'] },
  { category: 'supply_chain', terms: ['supply chain', 'port closure', 'shipping', 'earthquake', 'hurricane', 'oil price', 'chip', 'semiconductor', '供应链', '港口', '地震', '飓风', '油价', '芯片', '半导体'] },
];

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  trimValues: true,
});

function asArray(value: unknown): unknown[] {
  return value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];
}

function textValue(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (value && typeof value === 'object' && '#text' in value) return textValue((value as Record<string, unknown>)['#text']);
  return '';
}

function linkValue(value: unknown): string {
  if (Array.isArray(value)) {
    const preferred = value.find((item) => item && typeof item === 'object' && (item as Record<string, unknown>)['@_rel'] === 'alternate');
    return linkValue(preferred ?? value[0]);
  }
  if (value && typeof value === 'object' && '@_href' in value) return textValue((value as Record<string, unknown>)['@_href']);
  return textValue(value);
}

function cleanText(value: unknown, maxLength = 360): string {
  return textValue(value).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function normalizeDate(value: string, fallback: string): string {
  const gdelt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  const parsed = gdelt ? Date.parse(`${gdelt[1]}-${gdelt[2]}-${gdelt[3]}T${gdelt[4]}:${gdelt[5]}:${gdelt[6]}Z`) : Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
}

export function parseFeedDocument(xml: string): RawSyndicationItem[] {
  const document = xmlParser.parse(xml) as Record<string, any>;
  const rssItems = asArray(document.rss?.channel?.item);
  const atomEntries = asArray(document.feed?.entry);
  return [...rssItems, ...atomEntries].flatMap((raw): RawSyndicationItem[] => {
    if (!raw || typeof raw !== 'object') return [];
    const item = raw as Record<string, unknown>;
    const title = cleanText(item.title, 300);
    const url = linkValue(item.link ?? item.guid);
    if (!title || !url) return [];
    const publishedAt = textValue(item.pubDate ?? item.published ?? item.updated ?? item['dc:date']);
    return [{ title, url, summary: cleanText(item.description ?? item.summary ?? item.content), publishedAt }];
  });
}

function entityMatches(text: string): string[] {
  const lower = text.toLowerCase();
  return TRACKED_ENTITY_ALIASES.filter(({ aliases }) => aliases.some((alias) => lower.includes(alias))).map(({ name }) => name);
}

function classify(title: string, summary: string, source: FeedSource): { category: IntelligenceCategory; impact: IntelligenceImpact; entities: string[]; matchedTerms: string[] } {
  const text = `${title} ${summary}`.toLowerCase();
  const normalizedTitle = title.toLowerCase();
  const matchedTerms = [...new Set([...CRITICAL_TERMS, ...HIGH_TERMS].filter((term) => text.includes(term.toLowerCase())))];
  const entities = [...new Set([...(source.entity ? [source.entity] : []), ...entityMatches(text)])];
  const category = source.defaultCategory === 'company'
    ? 'company'
    : CATEGORY_TERMS.find((group) => group.terms.some((term) => text.includes(term)))?.category ?? source.defaultCategory;
  const impact: IntelligenceImpact = CRITICAL_TERMS.some((term) => normalizedTitle.includes(term.toLowerCase()))
    ? 'critical'
    : matchedTerms.length > 0 || source.id === 'federal-reserve' ? 'high' : 'medium';
  return { category, impact, entities, matchedTerms };
}

function makeItem(raw: RawSyndicationItem, source: FeedSource, fetchedAt: string): IntelligenceItem | null {
  const classified = classify(raw.title, raw.summary, source);
  const relevant = Boolean(source.forceInclude || source.entity || source.isGdelt || classified.matchedTerms.length > 0 || classified.entities.length > 0);
  if (!relevant) return null;
  const id = createHash('sha256').update(`${source.id}|${raw.url}|${raw.title}`).digest('hex').slice(0, 20);
  return {
    id,
    title: raw.title,
    summary: raw.summary || '来源未提供公开摘要，请打开原文核对。',
    url: raw.url,
    source: source.name,
    sourceType: source.sourceType,
    publishedAt: normalizeDate(raw.publishedAt, fetchedAt),
    fetchedAt,
    category: classified.category,
    impact: classified.impact,
    entities: classified.entities,
    matchedTerms: classified.matchedTerms,
  };
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: { Accept: 'application/rss+xml, application/atom+xml, application/json, text/xml', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

async function fetchSource(source: FeedSource, fetchedAt: string): Promise<{ items: IntelligenceItem[]; status: IntelligenceSourceStatus }> {
  try {
    if (source.isGdelt) {
      const query = 'war OR sanctions OR invasion OR missile OR nuclear OR ceasefire OR centralbank OR tariff OR cyberattack OR semiconductor OR Nvidia OR Microsoft OR Apple OR Amazon OR Google OR Meta OR Tesla';
      const url = `${source.url}?query=${encodeURIComponent(`${query} sourcelang:English`)}&mode=ArtList&maxrecords=40&format=json&sort=DateDesc&timespan=6h`;
      const payload = JSON.parse(await fetchText(url)) as { articles?: Array<{ url?: string; title?: string; seendate?: string; language?: string }> };
      const items = (payload.articles ?? []).flatMap((article) => makeItem({ title: cleanText(article.title, 300), url: article.url ?? '', summary: '', publishedAt: article.seendate ?? '' }, source, fetchedAt) ?? []);
      return { items, status: { id: source.id, name: source.name, status: 'available', fetchedAt, itemCount: items.length } };
    }
    const items = parseFeedDocument(await fetchText(source.url)).slice(0, 40).flatMap((item) => makeItem(item, source, fetchedAt) ?? []);
    return { items, status: { id: source.id, name: source.name, status: 'available', fetchedAt, itemCount: items.length } };
  } catch (error) {
    return { items: [], status: { id: source.id, name: source.name, status: 'unavailable', fetchedAt, itemCount: 0, message: (error as Error).message } };
  }
}

@Injectable()
export class MarketIntelligenceService implements OnModuleDestroy {
  private readonly timer: NodeJS.Timeout;
  private cache: CacheEntry | null = null;
  private inFlight: Promise<MarketIntelligenceFeed> | null = null;
  private lastFetchAt = 0;

  constructor() {
    this.timer = setInterval(() => void this.getFeed().catch(() => undefined), SERVER_CACHE_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async getFeed(forceRefresh = false): Promise<MarketIntelligenceFeed> {
    const now = Date.now();
    if (this.cache && (!forceRefresh && this.cache.expiresAt > now)) return this.cache.value;
    if (this.cache && forceRefresh && now - this.lastFetchAt < FORCE_MIN_INTERVAL_MS) return this.cache.value;
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.refresh(now).finally(() => { this.inFlight = null; });
    return this.inFlight;
  }

  private async refresh(now: number): Promise<MarketIntelligenceFeed> {
    this.lastFetchAt = now;
    const fetchedAt = new Date(now).toISOString();
    const results = await Promise.all(SOURCES.map((source) => fetchSource(source, fetchedAt)));
    const seen = new Set<string>();
    const minimumPublishedAt = now - MAX_ITEM_AGE_MS;
    const previousItems = this.cache?.value.items ?? [];
    const items = [...results.flatMap((result) => result.items), ...previousItems].filter((item) => {
      if (Date.parse(item.publishedAt) < minimumPublishedAt) return false;
      const key = `${item.url}|${item.title}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, 160);
    const generatedAt = new Date().toISOString();
    const value: MarketIntelligenceFeed = {
      generatedAt,
      items,
      sources: results.map((result) => result.status),
      trackedEntities: TRACKED_ENTITY_ALIASES.map(({ name }) => name),
      disclosure: '这是公开 RSS/Atom、监管披露和 GDELT 事件索引的近实时聚合，不是交易所 Level-2，也不保证每条事件已被主流媒体确认。突发事件请打开原文交叉核对；系统不复制付费墙全文。',
      autoRefresh: {
        enabled: true,
        serverIntervalMinutes: SERVER_CACHE_MS / 60_000,
        clientPollSeconds: CLIENT_POLL_SECONDS,
        nextServerRefreshAt: new Date(Date.parse(generatedAt) + SERVER_CACHE_MS).toISOString(),
        sourceMode: 'near_real_time_public',
      },
    };
    this.cache = { value, expiresAt: now + SERVER_CACHE_MS };
    return value;
  }
}
