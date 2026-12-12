import type { MarketIntelligenceFeed } from '../../../../shared/market-research.interface';

interface Search {
  query: string;
  days: number;
  priority: boolean;
  primary: boolean;
}

const normalize = (text: string) => text.normalize('NFKC').toLowerCase();

export function searchEvents(
  feed: Pick<MarketIntelligenceFeed, 'items' | 'generatedAt'>,
  { query, days, priority, primary }: Search,
) {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  // Anchor the window to the displayed snapshot, even during a refresh outage.
  const cutoff = Date.parse(feed.generatedAt) - days * 86_400_000;
  return feed.items.filter((item) => {
    if (priority && item.impact === 'medium') return false;
    if (primary && item.sourceType === 'news_index') return false;
    if (!(Date.parse(item.publishedAt) >= cutoff)) return false;
    if (!terms.length) return true;
    const text = normalize([item.title, item.source, item.summary, ...item.entities,
      ...item.matchedTerms].join(' '));
    return terms.every((term) => text.includes(term));
  });
}
