import type { DictKey, Lang } from './i18n';

export function formatRelativeTime(unixSec: number | null | undefined, t: (k: DictKey) => string, lang: Lang): string {
  if (!unixSec) return '—';
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSec);
  if (diff < 60) return t('justNow');
  if (diff < 3600) {
    const mins = Math.floor(diff / 60);
    return lang === 'zh' ? `${mins} ${t('minutesAgo')}` : `${mins}${t('minutesAgo')}`;
  }
  if (diff < 86400) {
    const hrs = Math.floor(diff / 3600);
    return lang === 'zh' ? `${hrs} ${t('hoursAgo')}` : `${hrs}${t('hoursAgo')}`;
  }
  const days = Math.floor(diff / 86400);
  if (days < 30) {
    return lang === 'zh' ? `${days} ${t('daysAgo')}` : `${days}${t('daysAgo')}`;
  }
  const d = new Date(unixSec * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function formatCompactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function shortSha(sha: string): string {
  return sha ? sha.slice(0, 7) : '';
}

export function formatOrderNumber(order: number): string {
  return String(order).padStart(2, '0');
}
