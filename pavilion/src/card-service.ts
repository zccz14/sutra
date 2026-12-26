import type { CardLang, CardTheme } from './card';

export type CardLangParam = 'auto' | CardLang;
import type { GitHubClient } from './github';
import { HttpError } from './http';
import { ingestRepository } from './ingest';
import { getSutraDetail, type SutraDetail } from './store';

/** One day (24h) default freshness window for rendered cards & D1 snapshots. */
export const CARD_CACHE_TTL_SEC = 24 * 60 * 60;
export const CARD_ERROR_TTL_SEC = 5 * 60;

export type CardResolution =
  | {
      kind: 'ok';
      sutra: SutraDetail;
      cacheStatus: 'hit' | 'analyzed' | 'refreshed' | 'stale';
    }
  | {
      kind: 'error';
      code: string;
      message: string;
      status: number;
    };

export async function resolveCardData(
  db: D1Database,
  github: GitHubClient,
  opts: {
    owner: string;
    repo: string;
    sutraPath?: string;
    nowSec?: number;
  },
): Promise<CardResolution> {
  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const fullName = `${opts.owner}/${opts.repo}`.toLowerCase();

  const existing = await getSutraDetail(db, fullName);
  const targetPath = opts.sutraPath || existing?.sutraPath || 'sutra.json';

  if (existing && existing.sutraPath === targetPath && now - existing.fetchedAt < CARD_CACHE_TTL_SEC) {
    return { kind: 'ok', sutra: existing, cacheStatus: 'hit' };
  }

  try {
    const outcome = await ingestRepository(db, github, {
      owner: existing?.owner || opts.owner,
      repo: existing?.repo || opts.repo,
      sutraPath: targetPath,
      source: 'card',
      bypassCooldown: true,
    });
    return {
      kind: 'ok',
      sutra: outcome.sutra,
      cacheStatus: existing ? 'refreshed' : 'analyzed',
    };
  } catch (err) {
    // Graceful stale-while-error fallback: never break an already-embedded README image
    // during transient GitHub API hiccups or rate limits.
    const isPermanentMissing =
      err instanceof HttpError &&
      (err.code === 'repo_not_found' ||
        err.code === 'private_repo_unsupported' ||
        err.code === 'sutra_file_not_found' ||
        err.code === 'invalid_sutra_schema');

    if (existing && existing.sutraPath === targetPath && !isPermanentMissing) {
      return { kind: 'ok', sutra: existing, cacheStatus: 'stale' };
    }

    if (err instanceof HttpError) {
      return {
        kind: 'error',
        code: err.code,
        message: err.message,
        status: err.status,
      };
    }

    return {
      kind: 'error',
      code: 'upstream_error',
      message: 'Failed to fetch sutra.json from GitHub. Please retry later.',
      status: 502,
    };
  }
}

export function buildCardCacheUrl(
  origin: string,
  owner: string,
  repo: string,
  params: { theme: CardTheme; lang: CardLangParam; path?: string },
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const u = new URL(
    `${cleanOrigin}/card/${encodeURIComponent(owner.toLowerCase())}/${encodeURIComponent(repo.toLowerCase())}.svg`,
  );
  u.searchParams.set('theme', params.theme);
  u.searchParams.set('lang', params.lang);
  if (params.path && params.path !== 'sutra.json') {
    u.searchParams.set('path', params.path);
  }
  return u.toString();
}

export function getDefaultEdgeCache(): Cache | null {
  try {
    const storage = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
    return storage?.default ?? null;
  } catch {
    return null;
  }
}

export async function purgeDefaultCardEdgeCache(
  origin: string,
  owner: string,
  repo: string,
  sutraPath?: string,
): Promise<void> {
  const cache = getDefaultEdgeCache();
  if (!cache) return;
  const themes: CardTheme[] = ['light', 'dark'];
  const langs: CardLangParam[] = ['auto', 'en', 'zh'];
  const deletes: Promise<boolean>[] = [];
  for (const theme of themes) {
    for (const lang of langs) {
      const url = buildCardCacheUrl(origin, owner, repo, { theme, lang, path: sutraPath });
      deletes.push(cache.delete(new Request(url, { method: 'GET' })).catch(() => false));
    }
  }
  await Promise.all(deletes);
}
