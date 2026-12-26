import { Hono, type Context } from 'hono';
import {
  CARD_RENDER_VERSION,
  renderStatusCardSvg,
  renderSutraCardSvg,
  type CardLang,
  type CardTheme,
} from './card';
import {
  buildCardCacheUrl,
  CARD_CACHE_TTL_SEC,
  CARD_ERROR_TTL_SEC,
  getDefaultEdgeCache,
  purgeDefaultCardEdgeCache,
  resolveCardData,
} from './card-service';
import { DEFAULT_PUBLIC_ORIGIN, SERVICE_NAME, SERVICE_VERSION, type Env } from './env';
import { createGitHubClient, parseRepoInput, sanitizeSutraPath, type GitHubClient } from './github';
import { HttpError, readJsonBody } from './http';
import { ingestRepository, runDiscoveryCycle } from './ingest';
import {
  getSutraDetail,
  getSutraExportRows,
  listDiscoveryRuns,
  listSutras,
  type SortMode,
} from './store';
import { formatSutraExport, sha256Hex } from './sutra-schema';

export interface AppOptions {
  createGitHub?: (env: Env) => GitHubClient;
}

const VALID_SORTS = new Set<SortMode>(['stars', 'updated', 'contracts', 'recent']);

function safeWaitUntil(c: Context<{ Bindings: Env }>, task: Promise<unknown>): void {
  try {
    c.executionCtx.waitUntil(task);
  } catch {
    // No ExecutionContext in unit test runtime.
  }
}

export function createApp(options: AppOptions = {}) {
  const app = new Hono<{ Bindings: Env }>();
  const getGitHub = (env: Env) =>
    options.createGitHub ? options.createGitHub(env) : createGitHubClient(env.GITHUB_TOKEN);

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      return c.json(
        {
          error: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
        err.status,
      );
    }
    return c.json({ error: 'internal_error', message: 'Unexpected server error.' }, 500);
  });

  app.use('/api/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
  });

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      origin: c.env.PUBLIC_ORIGIN?.trim() || DEFAULT_PUBLIC_ORIGIN,
      code_search_enabled: Boolean(c.env.GITHUB_TOKEN?.trim()),
      now: Math.floor(Date.now() / 1000),
    }),
  );

  app.get('/api/attestation', (c) =>
    c.json({
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      commit: c.env.ATTEST_COMMIT || '',
      source_sha256: c.env.ATTEST_SOURCE_SHA256 || '',
      assets_sha256: c.env.ATTEST_ASSETS_SHA256 || '',
      built_at: c.env.ATTEST_BUILT_AT || '',
      run_url: c.env.ATTEST_RUN_URL || '',
      policy: {
        visibility: 'public-github-only',
        schema: 'sutra-v1-strict',
        verification: 'snapshot-only-no-source-check',
      },
    }),
  );

  app.get('/api/sutras', async (c) => {
    const q = c.req.query('q') ?? '';
    const lang = c.req.query('lang') ?? '';
    const rawSort = (c.req.query('sort') ?? 'stars') as SortMode;
    const sort: SortMode = VALID_SORTS.has(rawSort) ? rawSort : 'stars';
    const limit = Number(c.req.query('limit') ?? '60') || 60;
    const offset = Number(c.req.query('offset') ?? '0') || 0;

    const result = await listSutras(c.env.DB, { q, lang, sort, limit, offset });
    return c.json(result);
  });

  app.post('/api/sutras/ingest', async (c) => {
    const body = await readJsonBody<{ repo?: string; path?: string }>(c.req.raw);
    const target = parseRepoInput(body.repo ?? '', body.path);
    const outcome = await ingestRepository(c.env.DB, getGitHub(c.env), {
      owner: target.owner,
      repo: target.repo,
      sutraPath: target.sutraPath,
      source: 'manual',
    });
    const origin = c.env.PUBLIC_ORIGIN?.trim() || DEFAULT_PUBLIC_ORIGIN;
    safeWaitUntil(
      c,
      purgeDefaultCardEdgeCache(origin, outcome.sutra.owner, outcome.sutra.repo, outcome.sutra.sutraPath),
    );
    return c.json(outcome, outcome.status === 'ingested' ? 201 : 200);
  });

  app.get('/api/sutras/:owner/:repo', async (c) => {
    const target = parseRepoInput(`${c.req.param('owner')}/${c.req.param('repo')}`);
    const detail = await getSutraDetail(c.env.DB, target.fullName);
    if (!detail) {
      throw new HttpError(
        404,
        'sutra_not_indexed',
        `Repository "${target.owner}/${target.repo}" is not yet in Sutra Pavilion.`,
      );
    }
    return c.json(detail);
  });

  app.post('/api/sutras/:owner/:repo/refresh', async (c) => {
    const body = await readJsonBody<{ path?: string }>(c.req.raw);
    const target = parseRepoInput(`${c.req.param('owner')}/${c.req.param('repo')}`);
    const existing = await getSutraDetail(c.env.DB, target.fullName);
    const sutraPath = body.path
      ? sanitizeSutraPath(body.path)
      : existing?.sutraPath || 'sutra.json';

    const outcome = await ingestRepository(c.env.DB, getGitHub(c.env), {
      owner: existing?.owner || target.owner,
      repo: existing?.repo || target.repo,
      sutraPath,
      source: 'manual',
    });
    const origin = c.env.PUBLIC_ORIGIN?.trim() || DEFAULT_PUBLIC_ORIGIN;
    safeWaitUntil(
      c,
      purgeDefaultCardEdgeCache(origin, outcome.sutra.owner, outcome.sutra.repo, outcome.sutra.sutraPath),
    );
    return c.json(outcome);
  });

  app.get('/api/sutras/:owner/:repo/export', async (c) => {
    const target = parseRepoInput(`${c.req.param('owner')}/${c.req.param('repo')}`);
    const rows = await getSutraExportRows(c.env.DB, target.fullName);
    if (!rows) {
      throw new HttpError(
        404,
        'sutra_not_indexed',
        `Repository "${target.owner}/${target.repo}" is not yet in Sutra Pavilion.`,
      );
    }
    const format = c.req.query('format') ?? 'text';
    if (format === 'json') {
      return c.json(
        rows.map((r) => ({
          order: r.order,
          id: r.id,
          slices: r.sliceCount,
          text: r.text,
        })),
      );
    }
    return c.text(formatSutraExport(rows), 200, {
      'Content-Type': 'text/plain; charset=utf-8',
    });
  });

  app.get('/api/discovery/status', async (c) => {
    const runs = await listDiscoveryRuns(c.env.DB, 10);
    return c.json({
      codeSearchEnabled: Boolean(c.env.GITHUB_TOKEN?.trim()),
      runs,
    });
  });

  app.post('/api/discovery/run', async (c) => {
    const outcome = await runDiscoveryCycle(c.env.DB, getGitHub(c.env), {
      trigger: 'manual',
      maxCandidates: 10,
      maxRefreshes: 5,
    });
    return c.json(outcome);
  });

  // Embeddable README Card SVG: on-demand analysis with 24h D1 + Edge cache
  app.get('/card/:owner/:repo', async (c) => {
    const rawOwner = c.req.param('owner');
    const rawRepo = c.req.param('repo').replace(/\.svg$/i, '');
    const rawPath = c.req.query('path');
    const target = parseRepoInput(`${rawOwner}/${rawRepo}`, rawPath);

    const theme: CardTheme = c.req.query('theme') === 'dark' ? 'dark' : 'light';
    const lang: CardLang = c.req.query('lang') === 'zh' ? 'zh' : 'en';
    const publicOrigin = c.env.PUBLIC_ORIGIN?.trim() || DEFAULT_PUBLIC_ORIGIN;
    const explicitPath = rawPath ? target.sutraPath : undefined;

    const edgeCache = getDefaultEdgeCache();
    const cacheKeyUrl = buildCardCacheUrl(publicOrigin, target.owner, target.repo, {
      theme,
      lang,
      path: explicitPath,
    });
    const cacheKey = new Request(cacheKeyUrl, { method: 'GET' });

    if (edgeCache) {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const incomingEtag = c.req.header('If-None-Match');
        const cachedEtag = cached.headers.get('ETag');
        if (incomingEtag && cachedEtag && incomingEtag === cachedEtag) {
          return new Response(null, {
            status: 304,
            headers: {
              ETag: cachedEtag,
              'Cache-Control': cached.headers.get('Cache-Control') || `public, max-age=${CARD_CACHE_TTL_SEC}`,
              'X-Sutra-Card-Cache': 'edge-hit',
            },
          });
        }
        const hitHeaders = new Headers(cached.headers);
        hitHeaders.set('X-Sutra-Card-Cache', 'edge-hit');
        return new Response(cached.body, {
          status: cached.status,
          headers: hitHeaders,
        });
      }
    }

    const resolved = await resolveCardData(c.env.DB, getGitHub(c.env), {
      owner: target.owner,
      repo: target.repo,
      sutraPath: explicitPath,
    });

    if (resolved.kind === 'error') {
      const svg = renderStatusCardSvg({
        owner: target.owner,
        repo: target.repo,
        code: resolved.code,
        message: resolved.message,
        theme,
        lang,
        publicOrigin,
      });
      return new Response(svg, {
        status: 200,
        headers: {
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Cache-Control': `public, max-age=${CARD_ERROR_TTL_SEC}, s-maxage=${CARD_ERROR_TTL_SEC}`,
          'X-Content-Type-Options': 'nosniff',
          'X-Sutra-Card-Status': resolved.code,
          'X-Sutra-Card-Cache': 'error',
        },
      });
    }

    const svg = renderSutraCardSvg(resolved.sutra, {
      theme,
      lang,
      publicOrigin,
      stale: resolved.cacheStatus === 'stale',
    });

    const etagDigest = (
      await sha256Hex(
        `${CARD_RENDER_VERSION}:${resolved.sutra.rawSha256}:${resolved.sutra.commitSha}:${resolved.sutra.stars}:${resolved.sutra.fetchedAt}:${theme}:${lang}`,
      )
    ).slice(0, 20);
    const etag = `"sutra-card-${etagDigest}"`;

    const isStale = resolved.cacheStatus === 'stale';
    const cacheControl = isStale
      ? `public, max-age=${CARD_ERROR_TTL_SEC}, s-maxage=${CARD_ERROR_TTL_SEC}`
      : `public, max-age=${CARD_CACHE_TTL_SEC}, s-maxage=${CARD_CACHE_TTL_SEC}, stale-while-revalidate=3600`;

    if (c.req.header('If-None-Match') === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': cacheControl,
          'X-Sutra-Card-Status': 'ok',
          'X-Sutra-Card-Cache': resolved.cacheStatus,
        },
      });
    }

    const response = new Response(svg, {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': cacheControl,
        ETag: etag,
        'X-Content-Type-Options': 'nosniff',
        'X-Sutra-Card-Status': 'ok',
        'X-Sutra-Card-Cache': resolved.cacheStatus,
      },
    });

    if (edgeCache && !isStale) {
      safeWaitUntil(c, edgeCache.put(cacheKey, response.clone()));
    }

    return response;
  });

  app.all('/api/*', (c) => c.json({ error: 'not_found', message: 'API route not found.' }, 404));

  app.all('*', async (c) => {
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.text('Sutra Pavilion Worker is running.', 200);
  });

  return app;
}

const app = createApp();

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      runDiscoveryCycle(env.DB, createGitHubClient(env.GITHUB_TOKEN), {
        trigger: 'cron',
        maxCandidates: 12,
        maxRefreshes: 6,
      }).catch(() => {
        // Error already persisted in discovery_runs.
      }),
    );
  },
};
