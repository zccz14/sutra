import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import type { GitHubClient, GitHubRepoMeta } from '../src/github';
import { HttpError } from '../src/http';
import { createApp } from '../src/index';

function createMockD1(): D1Database {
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

  return {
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
}

const REAL_SUTRA_JSON = readFileSync(resolve(process.cwd(), '../sutra.json'), 'utf8');

function createFakeGitHub(): GitHubClient {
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
        stars: 42,
        forks: 3,
        defaultBranch: 'main',
        pushedAt: '2026-12-24T12:00:00Z',
      },
      sha: '6aa499c000000000000000000000000000000001',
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
        description: 'Bike models database',
        language: 'JSON',
        license: 'MIT',
        topics: [],
        stars: 100,
        forks: 20,
        defaultBranch: 'main',
        pushedAt: '2026-12-01T00:00:00Z',
      },
      sha: '1111111111111111111111111111111111111111',
      file: JSON.stringify({ brand: 'Kona', model: 'Sutra', year: 2025 }),
    },
  };

  return {
    async fetchRepoMeta(owner, repo) {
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
      return {
        candidates: [
          { owner: 'bikeindex', repo: 'bikebook', fullName: 'bikeindex/bikebook', sutraPath: 'sutra.json' },
          { owner: 'zccz14', repo: 'sutra', fullName: 'zccz14/sutra', sutraPath: 'sutra.json' },
        ],
        notes: ['mock:2'],
      };
    },
  };
}

describe('Sutra Pavilion API', () => {
  it('ingests valid sutra repos, rejects noise files, serves reader detail and sutra export', async () => {
    const db = createMockD1();
    const env = { DB: db, PUBLIC_ORIGIN: 'https://sutra.ntnl.io' } as Env;
    const app = createApp({ createGitHub: () => createFakeGitHub() });

    const health = await app.fetch(new Request('http://localhost/api/health'), env);
    expect(health.status).toBe(200);
    expect((await health.json() as { service: string }).service).toBe('sutra-pavilion');

    // Noise file must be rejected with 422
    const badRes = await app.fetch(
      new Request('http://localhost/api/sutras/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repo: 'bikeindex/bikebook' }),
      }),
      env,
    );
    expect(badRes.status).toBe(422);

    // Valid Sutra repo must ingest cleanly
    const okRes = await app.fetch(
      new Request('http://localhost/api/sutras/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repo: 'https://github.com/zccz14/sutra' }),
      }),
      env,
    );
    expect(okRes.status).toBe(201);
    const ingested = (await okRes.json()) as { status: string; sutra: { displayName: string; entries: unknown[] } };
    expect(ingested.status).toBe('ingested');
    expect(ingested.sutra.displayName).toBe('zccz14/sutra');
    expect(ingested.sutra.entries.length).toBeGreaterThan(5);

    // List endpoint returns indexed sutra and aggregated stats
    const listRes = await app.fetch(new Request('http://localhost/api/sutras?q=sutra'), env);
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as { total: number; items: Array<{ fullName: string }>; stats: { totalSutras: number } };
    expect(list.total).toBe(1);
    expect(list.items[0].fullName).toBe('zccz14/sutra');
    expect(list.stats.totalSutras).toBe(1);

    // Reader detail endpoint returns ordered entries
    const detailRes = await app.fetch(new Request('http://localhost/api/sutras/zccz14/sutra'), env);
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as { entries: Array<{ order: number; rank: string }> };
    expect(detail.entries[0].order).toBe(1);
    expect(detail.entries[0].rank < detail.entries[1].rank).toBe(true);

    // Export endpoint produces plain text matching `sutra export`
    const exportRes = await app.fetch(new Request('http://localhost/api/sutras/zccz14/sutra/export'), env);
    expect(exportRes.status).toBe(200);
    const exportText = await exportRes.text();
    expect(exportText).toContain('1. [');
    expect(exportText).toContain('abstract]');
  });

  it('runs discovery cycle, skips noise files, and records run history', async () => {
    const db = createMockD1();
    const env = { DB: db } as Env;
    const app = createApp({ createGitHub: () => createFakeGitHub() });

    const runRes = await app.fetch(new Request('http://localhost/api/discovery/run', { method: 'POST' }), env);
    expect(runRes.status).toBe(200);
    const outcome = (await runRes.json()) as { ingestedCount: number; skippedCount: number };
    expect(outcome.ingestedCount).toBe(1);
    expect(outcome.skippedCount).toBe(1);

    const statusRes = await app.fetch(new Request('http://localhost/api/discovery/status'), env);
    expect(statusRes.status).toBe(200);
    const status = (await statusRes.json()) as { runs: Array<{ status: string; ingestedCount: number }> };
    expect(status.runs[0].status).toBe('ok');
    expect(status.runs[0].ingestedCount).toBe(1);
  });
});
