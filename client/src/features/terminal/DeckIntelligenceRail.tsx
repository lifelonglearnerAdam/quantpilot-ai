import { LoaderCircle } from 'lucide-react';

import FreshnessBadge from '@client/src/features/terminal/FreshnessBadge';
import type { MarketIntelligenceFeed } from '@shared/market-research.interface';

interface DeckIntelligenceRailProps {
  feed: MarketIntelligenceFeed | null;
  loading: boolean;
}

function relativeNewsTime(value: string) {
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60_000));
  if (elapsedMinutes < 1) return '刚刚';
  if (elapsedMinutes < 60) return `${elapsedMinutes}m`;
  if (elapsedMinutes < 1_440) return `${Math.floor(elapsedMinutes / 60)}h`;
  return new Date(value).toLocaleDateString('zh-CN');
}

const impactLabel = {
  critical: '重大',
  high: '高',
  medium: '跟踪',
} as const;

export default function DeckIntelligenceRail({ feed, loading }: DeckIntelligenceRailProps) {
  const items = feed?.items.slice(0, 18) ?? [];

  return (
    <section className="td-panel td-wire" aria-label="情报流">
      <header className="td-panel-head">
        <h3>Event Wire</h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FreshnessBadge fetchedAt={feed?.generatedAt} label="聚合" />
          <small>
            {feed
              ? `${feed.sources.filter((item) => item.status === 'available').length}/${feed.sources.length} 源`
              : loading ? '同步中' : '不可用'}
          </small>
        </div>
      </header>
      <div className="td-panel-body">
        {!feed ? (
          <div className="td-wire-empty">
            {loading ? <LoaderCircle className="spin" size={18} /> : null}
            <span>{loading ? '正在聚合公开事件' : '情报流暂时不可用'}</span>
          </div>
        ) : items.length === 0 ? (
          <div className="td-wire-empty">当前无新事件 · 不会用旧闻填空</div>
        ) : items.map((item) => (
          <a
            key={item.id}
            className="td-wire-row"
            href={item.url}
            target="_blank"
            rel="noreferrer"
            title={item.summary}
          >
            <time>{relativeNewsTime(item.publishedAt)}</time>
            <em className={item.impact}>{impactLabel[item.impact]}</em>
            <b>{item.title}</b>
            <small>{item.source}</small>
          </a>
        ))}
      </div>
    </section>
  );
}
