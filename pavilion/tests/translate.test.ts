import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import type { GitHubClient, GitHubRepoMeta } from '../src/github';
import { HttpError } from '../src/http';
import { createApp } from '../src/index';
import {
  createNormTranslator,
  detectTextLang,
  type SupportedLang,
  type TranslationItem,
  type TranslationProvider,
} from '../src/translate';

function createMockD1(): D1Database {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(readFileSync(resolve(process.cwd(), 'migrations/0001_init.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(process.cwd(), 'migrations/0002_translations.sql'), 'utf8'));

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
  const meta: GitHubRepoMeta = {
    fullName: 'zccz14/sutra',
    displayName: 'zccz14/sutra',
    owner: 'zccz14',
    repo: 'sutra',
    ownerAvatarUrl: '',
    htmlUrl: 'https://github.com/zccz14/sutra',
    description: 'Total-order contract list.',
    language: 'Rust',
    license: 'MIT',
    topics: ['sutra'],
    stars: 42,
    forks: 3,
    defaultBranch: 'main',
    pushedAt: '2026-12-26T00:00:00Z',
  };

  return {
    async fetchRepoMeta(owner, repo) {
      if (`${owner}/${repo}`.toLowerCase() !== 'zccz14/sutra') {
        throw new HttpError(404, 'repo_not_found', 'Not found');
      }
      return meta;
    },
    async fetchBranchHeadSha() {
      return 'bcc5e0bfabce6884d6cc8882ff941ca323249ccd';
    },
    async fetchRawFile() {
      return REAL_SUTRA_JSON;
    },
    async discoverCandidates() {
      return { candidates: [], notes: [] };
    },
  };
}

function createFakeTranslator() {
  let batchCalls = 0;
  let itemsTranslated = 0;

  const provider: TranslationProvider = {
    model: 'gpt-5.6-luna',
    async translateBatch(
      items: TranslationItem[],
      sourceLang: SupportedLang,
      targetLang: SupportedLang,
    ) {
      batchCalls++;
      itemsTranslated += items.length;
      const out: Record<string, string> = {};
      for (const item of items) {
        out[item.key] = `[${sourceLang}->${targetLang}] ${item.text.slice(0, 40)}`;
      }
      return out;
    },
  };

  return {
    provider,
    getBatchCalls: () => batchCalls,
    getItemsTranslated: () => itemsTranslated,
  };
}

describe('Language detection & Norm translator client', () => {
  it('detects Chinese technical contracts mixed with ASCII identifiers vs English contracts', () => {
    expect(
      detectTextLang(
        '规范与代码天生会漂移：Markdown 文档写完三轮迭代就无人维护，Sutra 用 sutra.json 绑定 100% 源码切片。',
      ),
    ).toBe('zh');
    expect(
      detectTextLang(
        'Specs and code drift apart within days. Every slice in sutra.json must match strictly once.',
      ),
    ).toBe('en');
    expect(detectTextLang('Sutra Pavilion (藏经阁) renders public sutra.json snapshots.')).toBe('en');
  });

  it('calls Norm /v1/chat/completions with stream: true and assembles SSE deltas cleanly (openai-oauth compatible)', async () => {
    let seenAuth = '';
    let seenUrl = '';
    let seenBody: Record<string, unknown> = {};
    const mockFetch: typeof fetch = async (input, init) => {
      seenUrl = String(input);
      seenAuth = String((init?.headers as Record<string, string>)?.Authorization ?? '');
      seenBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      const sse = [
        `data: ${JSON.stringify({ choices: [{ delta: { content: '```json\n{"translations":{"a1":"Translated ' } }] })}`,
        '',
        `data: ${JSON.stringify({ choices: [{ delta: { content: 'contract."}}\n```' } }] })}`,
        '',
        'data: [DONE]',
        '',
      ].join('\n');
      return new Response(sse, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      });
    };

    const translator = createNormTranslator({
      apiKey: 'sk-norm-test-123',
      baseUrl: 'https://norm.ntnl.io/',
      model: 'gpt-5.6-luna',
      fetchImpl: mockFetch,
    });
    const out = await translator.translateBatch([{ key: 'a1', text: '中文契约' }], 'zh', 'en');
    expect(seenUrl).toBe('https://norm.ntnl.io/v1/chat/completions');
    expect(seenAuth).toBe('Bearer sk-norm-test-123');
    expect(seenBody.stream).toBe(true);
    expect(seenBody.temperature).toBeUndefined();
    expect(seenBody.response_format).toBeUndefined();
    expect(out.a1).toBe('Translated contract.');
  });

  it('also accepts non-stream JSON responses as a fallback', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"translations":{"b1":"Fallback JSON works."}}' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const translator = createNormTranslator({
      apiKey: 'sk-norm-test-123',
      fetchImpl: mockFetch,
    });
    const out = await translator.translateBatch([{ key: 'b1', text: '测试' }], 'zh', 'en');
    expect(out.b1).toBe('Fallback JSON works.');
  });
});

describe('Pavilion card lang=auto & Norm permanent translation caching', () => {
  it('defaults card to native sutra language (auto) with zero LLM calls, and translates opening axiom on explicit ?lang=en with permanent D1 cache', async () => {
    const db = createMockD1();
    const tr = createFakeTranslator();
    const env = { DB: db, PUBLIC_ORIGIN: 'https://sutra.ntnl.io' } as Env;
    const app = createApp({
      createGitHub: () => createFakeGitHub(),
      createTranslator: () => tr.provider,
    });

    // Default (lang=auto) on Chinese sutra.json -> Chinese card shell, 0 translation calls
    const autoRes = await app.fetch(new Request('http://localhost/card/zccz14/sutra.svg'), env);
    expect(autoRes.status).toBe(200);
    expect(autoRes.headers.get('X-Sutra-Card-Lang')).toBe('zh');
    expect(autoRes.headers.get('X-Sutra-Card-Translated')).toBe('none');
    expect(tr.getBatchCalls()).toBe(0);
    const autoSvg = await autoRes.text();
    expect(autoSvg).toContain('卷首公理');
    expect(autoSvg).toContain('藏经阁 · SUTRA');

    // Explicit ?lang=en -> translates opening axiom via Norm once, marks zh→en honestly
    const enRes1 = await app.fetch(
      new Request('http://localhost/card/zccz14/sutra.svg?lang=en'),
      env,
    );
    expect(enRes1.status).toBe(200);
    expect(enRes1.headers.get('X-Sutra-Card-Lang')).toBe('en');
    expect(enRes1.headers.get('X-Sutra-Card-Translated')).toBe('zh->en');
    expect(tr.getBatchCalls()).toBe(1);
    expect(tr.getItemsTranslated()).toBe(1);
    const enSvg = await enRes1.text();
    expect(enSvg).toContain('OPENING AXIOM');
    expect(enSvg).toContain('zh→en');
    expect(enSvg).toContain('[zh-&gt;en]');

    // Second ?lang=en request (e.g. dark theme) -> hits permanent D1 translation cache, ZERO new Norm calls
    const enRes2 = await app.fetch(
      new Request('http://localhost/card/zccz14/sutra.svg?theme=dark&lang=en'),
      env,
    );
    expect(enRes2.status).toBe(200);
    expect(enRes2.headers.get('X-Sutra-Card-Translated')).toBe('zh->en');
    expect(tr.getBatchCalls()).toBe(1);
  });

  it('translates full sutra on demand, reuses cached entries on repeat, and enforces daily quota / missing key errors', async () => {
    const db = createMockD1();
    const tr = createFakeTranslator();
    const env = { DB: db, PUBLIC_ORIGIN: 'https://sutra.ntnl.io' } as Env;
    const app = createApp({
      createGitHub: () => createFakeGitHub(),
      createTranslator: () => tr.provider,
    });

    // Ingest zccz14/sutra
    const ing = await app.fetch(
      new Request('http://localhost/api/sutras/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repo: 'zccz14/sutra' }),
      }),
      env,
    );
    expect(ing.status).toBe(201);

    // Read-only cached translations before translating -> 0 cached
    const before = await app.fetch(
      new Request('http://localhost/api/sutras/zccz14/sutra/translations?lang=en'),
      env,
    );
    expect(before.status).toBe(200);
    const beforeBody = (await before.json()) as {
      sourceLang: string;
      cachedCount: number;
      totalEntries: number;
      translationEnabled: boolean;
    };
    expect(beforeBody.sourceLang).toBe('zh');
    expect(beforeBody.cachedCount).toBe(0);
    expect(beforeBody.totalEntries).toBeGreaterThan(10);
    expect(beforeBody.translationEnabled).toBe(true);

    // Trigger full translation -> translates all entries in batches & caches permanently
    const run1 = await app.fetch(
      new Request('http://localhost/api/sutras/zccz14/sutra/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: 'en' }),
      }),
      env,
    );
    expect(run1.status).toBe(200);
    const run1Body = (await run1.json()) as {
      translatedCount: number;
      cachedCount: number;
      translations: Record<string, { text: string }>;
    };
    expect(run1Body.translatedCount).toBe(beforeBody.totalEntries);
    const callsAfterRun1 = tr.getBatchCalls();
    expect(callsAfterRun1).toBeGreaterThanOrEqual(2);

    // Second POST -> 100% cache hit, ZERO Norm calls!
    const run2 = await app.fetch(
      new Request('http://localhost/api/sutras/zccz14/sutra/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: 'en' }),
      }),
      env,
    );
    expect(run2.status).toBe(200);
    const run2Body = (await run2.json()) as { translatedCount: number; cachedCount: number };
    expect(run2Body.translatedCount).toBe(0);
    expect(run2Body.cachedCount).toBe(beforeBody.totalEntries);
    expect(tr.getBatchCalls()).toBe(callsAfterRun1);

    // When NORM_API_KEY is not configured -> returns 503 on translate, while card gracefully falls back
    const appNoKey = createApp({
      createGitHub: () => createFakeGitHub(),
      createTranslator: () => null,
    });
    const db2 = createMockD1();
    const envNoKey = { DB: db2, PUBLIC_ORIGIN: 'https://sutra.ntnl.io' } as Env;
    await appNoKey.fetch(
      new Request('http://localhost/api/sutras/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repo: 'zccz14/sutra' }),
      }),
      envNoKey,
    );
    const noKeyTrans = await appNoKey.fetch(
      new Request('http://localhost/api/sutras/zccz14/sutra/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: 'en' }),
      }),
      envNoKey,
    );
    expect(noKeyTrans.status).toBe(503);

    const noKeyCard = await appNoKey.fetch(
      new Request('http://localhost/card/zccz14/sutra.svg?lang=en'),
      envNoKey,
    );
    expect(noKeyCard.status).toBe(200);
    expect(noKeyCard.headers.get('X-Sutra-Card-Translated')).toBe('none');

    // Daily quota enforcement
    const envTightQuota = { DB: db2, TRANSLATE_DAILY_CHAR_LIMIT: '10' } as Env;
    const appQuota = createApp({
      createGitHub: () => createFakeGitHub(),
      createTranslator: () => tr.provider,
    });
    const quotaRes = await appQuota.fetch(
      new Request('http://localhost/api/sutras/zccz14/sutra/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: 'en' }),
      }),
      envTightQuota,
    );
    expect(quotaRes.status).toBe(429);
  });
});
