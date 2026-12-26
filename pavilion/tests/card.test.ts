import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { escapeXml, renderStatusCardSvg, renderSutraCardSvg, wrapText } from '../src/card';
import { CARD_CACHE_TTL_SEC, resolveCardData } from '../src/card-service';
import type { Env } from '../src/env';
import type { GitHubClient, GitHubRepoMeta } from '../src/github';
import { HttpError } from '../src/http';
import { createApp } from '../src/index';

function createMockD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  const m1 = readFileSync(resolve(process.cwd(), 'migrations/0001_init.sql'), 'utf8');
  const m2 = readFileSync(resolve(process.cwd(), 'migrations/0002_translations.sql'), 'utf8');
  sqlite.exec(m1);
  sqlite.exec(m2);

  function makeStmt(sql: string, bound: unknown[] = []) {
    return {
      bind(...values: unknown[]) {
        return makeStmt(sql, values);
      },
      async first<T = Record<string, unknown>>() {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...(bound as never[])) as T | undefined;
        return row ?? null;
      },
      async all<T = Record<string, unknown>>() {
        const stmt = sqlite.prepare(sql);
        const results = stmt.all(...(bound as never[])) as T[];
        return { results, success: true, meta: {} };
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...(bound as never[]));
        return {
          success: true,
          meta: {
            changes: Number(info.changes),
            last_row_id: Number(info.lastInsertRowid),
          },
        };
      },
    };
  }

  const db = {
    prepare(sql: string) {
      return makeStmt(sql) as unknown as D1PreparedStatement;
    },
    async batch(statements: D1PreparedStatement[]) {
      const out = [];
      for (const s of statements) {
        out.push(await s.run());
      }
      return out as D1Result[];
    },
  } as unknown as D1Database;

  return { db, sqlite };
}

const REAL_SUTRA_JSON = readFileSync(resolve(process.cwd(), '../sutra.json'), 'utf8');

function createInstrumentedGitHub() {
  let fetchCount = 0;
  let shouldFailUpstream = false;

  const repos: Record<string, { meta: GitHubRepoMeta; sha: string; file: string }> = {
    'zccz14/sutra': {
      meta: {
        fullName: 'zccz14/sutra',
        displayName: 'zccz14/sutra',
        owner: 'zccz14',
        repo: 'sutra',
        ownerAvatarUrl: 'https://avatars.githubusercontent.com/u/1',
        htmlUrl: 'https://github.com/zccz14/sutra',
        description: 'Total-order contract list with byte-exact unique slices.',
        language: 'Rust',
        license: 'MIT',
        topics: ['sutra', 'contracts'],
        stars: 128,
        forks: 9,
        defaultBranch: 'main',
        pushedAt: '2026-12-26T00:00:00Z',
      },
      sha: '461b820000000000000000000000000000000001',
      file: REAL_SUTRA_JSON,
    },
    'bikeindex/bikebook': {
      meta: {
        fullName: 'bikeindex/bikebook',
        displayName: 'bikeindex/bikebook',
        owner: 'bikeindex',
        repo: 'bikebook',
        ownerAvatarUrl: '',
        htmlUrl: 'https://github.com/bikeindex/bikebook',
        description: 'Bike catalog',
        language: 'JSON',
        license: 'MIT',
        topics: [],
        stars: 5,
        forks: 1,
        defaultBranch: 'main',
        pushedAt: '2026-12-01T00:00:00Z',
      },
      sha: '1111111111111111111111111111111111111111',
      file: JSON.stringify({ brand: 'Kona', model: 'Sutra' }),
    },
  };

  const client: GitHubClient = {
    async fetchRepoMeta(owner, repo) {
      fetchCount++;
      if (shouldFailUpstream) {
        throw new HttpError(502, 'github_api_error', 'Simulated GitHub outage');
      }
      const entry = repos[`${owner}/${repo}`.toLowerCase()];
      if (!entry) throw new HttpError(404, 'repo_not_found', 'Not found');
      return entry.meta;
    },
    async fetchBranchHeadSha(owner, repo) {
      return repos[`${owner}/${repo}`.toLowerCase()]?.sha ?? '';
    },
    async fetchRawFile(owner, repo) {
      const entry = repos[`${owner}/${repo}`.toLowerCase()];
      if (!entry) throw new HttpError(404, 'sutra_file_not_found', 'Missing');
      return entry.file;
    },
    async discoverCandidates() {
      return { candidates: [], notes: [] };
    },
  };

  return {
    client,
    getFetchCount: () => fetchCount,
    setFailUpstream: (v: boolean) => {
      shouldFailUpstream = v;
    },
  };
}

describe('Sutra Card SVG renderer', () => {
  it('escapes XML entities and wraps mixed CJK/ASCII text safely without foreignObject or external images', () => {
    expect(escapeXml('<a & "b">')).toBe('&lt;a &amp; &quot;b&quot;&gt;');

    const lines = wrapText(
      '文档和代码会在几天内静默漂移；Sutra 用纯计算全序契约和字节精确的唯一源码切片绑定 100% 源码覆盖率，避免人工审查缓慢昂贵。',
      300,
      13.5,
      3,
    );
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.length).toBeLessThanOrEqual(3);

    const statusSvg = renderStatusCardSvg({
      owner: 'foo',
      repo: 'bar',
      code: 'sutra_file_not_found',
      message: 'No "sutra.json" found on <main>.',
      theme: 'dark',
      lang: 'zh',
    });
    expect(statusSvg).toContain('<svg ');
    expect(statusSvg).toContain('&lt;main&gt;');
    expect(statusSvg).not.toContain('<script');
    expect(statusSvg).not.toContain('<foreignObject');
    expect(statusSvg).not.toContain('<image');
  });
});

describe('Sutra Card route & 24h on-demand caching', () => {
  it('analyzes unindexed repo on demand, serves SVG with 24h cache headers, hits D1 cache on repeat, and supports ETag 304', async () => {
    const { db } = createMockD1();
    const gh = createInstrumentedGitHub();
    const env = { DB: db, PUBLIC_ORIGIN: 'https://sutra.ntnl.io' } as Env;
    const app = createApp({ createGitHub: () => gh.client });

    // First request: repo is NOT indexed yet -> analyzes on demand
    const first = await app.fetch(new Request('http://localhost/card/zccz14/sutra.svg'), env);
    expect(first.status).toBe(200);
    expect(first.headers.get('Content-Type')).toBe('image/svg+xml; charset=utf-8');
    expect(first.headers.get('Cache-Control')).toContain(`max-age=${CARD_CACHE_TTL_SEC}`);
    expect(first.headers.get('X-Sutra-Card-Status')).toBe('ok');
    expect(first.headers.get('X-Sutra-Card-Cache')).toBe('analyzed');
    const etag = first.headers.get('ETag');
    expect(etag).toBeTruthy();
    expect(gh.getFetchCount()).toBe(1);

    const svgText = await first.text();
    expect(svgText).toContain('<svg ');
    expect(svgText).toContain('zccz14');
    expect(svgText).toContain('sutra');
    expect(svgText).toContain('Rust');
    expect(svgText).toContain('461b820');
    expect(svgText).not.toContain('<foreignObject');
    expect(svgText).not.toContain('<script');

    // Second request within 24h (also without .svg suffix, dark + zh): hits D1 cache with ZERO GitHub calls
    const second = await app.fetch(
      new Request('http://localhost/card/zccz14/sutra?theme=dark&lang=zh'),
      env,
    );
    expect(second.status).toBe(200);
    expect(second.headers.get('X-Sutra-Card-Cache')).toBe('hit');
    expect(gh.getFetchCount()).toBe(1);
    const darkZhSvg = await second.text();
    expect(darkZhSvg).toContain('#0d1117');
    expect(darkZhSvg).toContain('卷首公理');
    expect(darkZhSvg).toContain('全序契约结构');

    // Conditional request with matching ETag returns 304
    const notMod = await app.fetch(
      new Request('http://localhost/card/zccz14/sutra.svg', {
        headers: { 'If-None-Match': etag! },
      }),
      env,
    );
    expect(notMod.status).toBe(304);
    expect(gh.getFetchCount()).toBe(1);
  });

  it('refreshes after 24h expiry and falls back gracefully to stale snapshot on upstream failure', async () => {
    const { db } = createMockD1();
    const gh = createInstrumentedGitHub();
    const t0 = Math.floor(Date.now() / 1000);

    // Seed initial card analysis
    const initial = await resolveCardData(db, gh.client, {
      owner: 'zccz14',
      repo: 'sutra',
      nowSec: t0,
    });
    expect(initial.kind).toBe('ok');
    if (initial.kind === 'ok') {
      expect(initial.cacheStatus).toBe('analyzed');
      // Sanity check SVG rendering with real Sutra detail
      const rendered = renderSutraCardSvg(initial.sutra, { theme: 'light', lang: 'en' });
      expect(rendered).toContain('OPENING AXIOM');
    }
    expect(gh.getFetchCount()).toBe(1);

    // After 24h + 10s, with GitHub failing -> returns stale cached snapshot instead of broken image
    gh.setFailUpstream(true);
    const staleRes = await resolveCardData(db, gh.client, {
      owner: 'zccz14',
      repo: 'sutra',
      nowSec: t0 + CARD_CACHE_TTL_SEC + 10,
    });
    expect(staleRes.kind).toBe('ok');
    if (staleRes.kind === 'ok') {
      expect(staleRes.cacheStatus).toBe('stale');
    }
    expect(gh.getFetchCount()).toBe(2);

    // When GitHub recovers after 24h -> refreshes cleanly
    gh.setFailUpstream(false);
    const refreshed = await resolveCardData(db, gh.client, {
      owner: 'zccz14',
      repo: 'sutra',
      nowSec: t0 + CARD_CACHE_TTL_SEC + 20,
    });
    expect(refreshed.kind).toBe('ok');
    if (refreshed.kind === 'ok') {
      expect(refreshed.cacheStatus).toBe('refreshed');
    }
    expect(gh.getFetchCount()).toBe(3);
  });

  it('renders graceful status SVG card for invalid or missing sutra.json instead of broken image', async () => {
    const { db } = createMockD1();
    const gh = createInstrumentedGitHub();
    const env = { DB: db } as Env;
    const app = createApp({ createGitHub: () => gh.client });

    const invalidRes = await app.fetch(
      new Request('http://localhost/card/bikeindex/bikebook.svg'),
      env,
    );
    expect(invalidRes.status).toBe(200);
    expect(invalidRes.headers.get('Content-Type')).toBe('image/svg+xml; charset=utf-8');
    expect(invalidRes.headers.get('X-Sutra-Card-Status')).toBe('invalid_sutra_schema');
    expect(invalidRes.headers.get('Cache-Control')).toContain('max-age=300');
    const body = await invalidRes.text();
    expect(body).toContain('SUTRA · UNAVAILABLE');
    expect(body).toContain('bikeindex/bikebook');
  });
});
