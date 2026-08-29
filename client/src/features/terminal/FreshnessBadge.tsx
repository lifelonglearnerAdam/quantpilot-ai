import { useEffect, useState } from 'react';

interface FreshnessBadgeProps {
  fetchedAt?: string | null;
  label?: string;
  className?: string;
}

function ageSeconds(fetchedAt?: string | null) {
  if (!fetchedAt) return null;
  const ts = Date.parse(fetchedAt);
  if (!Number.isFinite(ts)) return null;
  return Math.max(0, Math.floor((Date.now() - ts) / 1000));
}

function formatAge(seconds: number | null) {
  if (seconds === null) return '源时间未知';
  if (seconds < 60) return `${seconds}s 前`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m 前`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h 前`;
  return `${Math.floor(seconds / 86_400)}d 前`;
}

function toneClass(seconds: number | null) {
  if (seconds === null) return 'unknown';
  if (seconds <= 12 * 60) return '';
  if (seconds <= 60 * 60) return 'stale';
  return 'old';
}

export default function FreshnessBadge({
  fetchedAt,
  label = '源更新',
  className = '',
}: FreshnessBadgeProps) {
  const [seconds, setSeconds] = useState(() => ageSeconds(fetchedAt));

  useEffect(() => {
    setSeconds(ageSeconds(fetchedAt));
    const timer = window.setInterval(() => setSeconds(ageSeconds(fetchedAt)), 15_000);
    return () => window.clearInterval(timer);
  }, [fetchedAt]);

  return (
    <span className={`tm-fresh ${toneClass(seconds)} ${className}`.trim()} title={fetchedAt ? new Date(fetchedAt).toLocaleString('zh-CN') : '未取得抓取时间'}>
      <i className="dot" />
      {label} {formatAge(seconds)}
    </span>
  );
}
