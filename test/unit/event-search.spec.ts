import { searchEvents } from '../../client/src/features/research-workspace/event-search';
import type { IntelligenceItem } from '../../shared/market-research.interface';

const item: IntelligenceItem = {
  id: 'a', title: 'Report', source: 'Example', summary: 'Chip output', url: '',
  sourceType: 'official', category: 'company', impact: 'high', entities: ['Acme'],
  matchedTerms: [], fetchedAt: '', publishedAt: '2026-08-01T00:00:00Z',
};
const feed = {
  generatedAt: '2026-08-02T00:00:00Z',
  items: [item, { ...item, id: 'b', impact: 'medium' as const },
    { ...item, id: 'c', sourceType: 'news_index' as const },
    { ...item, id: 'd', publishedAt: '2026-07-31T23:59:59Z' }],
};
const opts = { query: 'Ａcme   chip EXAMPLE', days: 1, priority: false, primary: false };

test('event search intersects entity, text, source and snapshot-relative time', () => {
  expect(searchEvents(feed, opts).map((e) => e.id)).toEqual(['a', 'b', 'c']);
  expect(searchEvents(feed, { ...opts, primary: true, priority: true })).toEqual([item]);
  expect(searchEvents(feed, { ...opts, days: 7 })).toHaveLength(4);
  expect(searchEvents(feed, { ...opts, query: 'acme other' })).toHaveLength(0);
});
