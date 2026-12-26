import { DEFAULT_NORM_BASE_URL, DEFAULT_NORM_MODEL, DEFAULT_TRANSLATE_DAILY_CHAR_LIMIT } from './env';
import { HttpError } from './http';
import { sha256Hex } from './sutra-schema';

export type SupportedLang = 'en' | 'zh';

export interface TranslationItem {
  key: string;
  text: string;
}

export interface TranslationProvider {
  readonly model: string;
  translateBatch(
    items: TranslationItem[],
    sourceLang: SupportedLang,
    targetLang: SupportedLang,
  ): Promise<Record<string, string>>;
}

export interface CachedTranslation {
  text: string;
  sourceLang: SupportedLang;
  model: string;
  createdAt: number;
}

export interface SingleTranslationOutcome {
  text: string;
  sourceLang: SupportedLang;
  translated: boolean;
  cached: boolean;
  model: string;
}

export interface EntryTranslationRecord {
  text: string;
  sourceLang: SupportedLang;
  model: string;
  cached: boolean;
}

export interface BatchTranslationOutcome {
  sourceLang: SupportedLang;
  targetLang: SupportedLang;
  model: string;
  translatedCount: number;
  cachedCount: number;
  skippedCount: number;
  translations: Record<string, EntryTranslationRecord>;
}

/**
 * Pure, zero-cost heuristic language detector for technical contracts.
 * Handles Chinese technical prose mixed with ASCII identifiers (e.g. `sutra.json`, `CI`, `CLI`).
 */
export function detectTextLang(text: string): SupportedLang {
  let cjk = 0;
  let latin = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0xf900 && code <= 0xfaff)
    ) {
      cjk++;
    } else if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
      latin++;
    }
  }
  if (cjk >= 4 && cjk * 4 >= latin) {
    return 'zh';
  }
  return 'en';
}

export function detectSutraLang(entries: ReadonlyArray<{ text: string }>): SupportedLang {
  const sample = entries
    .slice(0, 5)
    .map((e) => e.text)
    .join('\n');
  return detectTextLang(sample);
}

export function parseDailyCharLimit(raw?: string): number {
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed);
  return DEFAULT_TRANSLATE_DAILY_CHAR_LIMIT;
}

function utcDayKey(nowSec: number): string {
  return new Date(nowSec * 1000).toISOString().slice(0, 10);
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  if (candidate.startsWith('{') && candidate.endsWith('}')) {
    return candidate;
  }
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

/**
 * Parse OpenAI Chat Completions response in either SSE (`text/event-stream`) or plain JSON format.
 * Norm upstreams such as `openai-oauth` require `stream: true`, so we always stream and assemble deltas.
 */
export async function readChatCompletionContent(res: Response): Promise<string> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const bodyText = await res.text();

  const looksLikeSse =
    contentType.includes('text/event-stream') ||
    bodyText.trimStart().startsWith('data:') ||
    bodyText.includes('\ndata:');

  if (looksLikeSse) {
    let assembled = '';
    for (const rawLine of bodyText.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const chunk = JSON.parse(payload) as {
          choices?: Array<{
            delta?: { content?: string | null };
            message?: { content?: string | null };
          }>;
        };
        const delta = chunk.choices?.[0]?.delta?.content;
        if (typeof delta === 'string') {
          assembled += delta;
        } else {
          const msg = chunk.choices?.[0]?.message?.content;
          if (typeof msg === 'string') assembled += msg;
        }
      } catch {
        // Ignore non-JSON heartbeat/comment SSE frames.
      }
    }
    return assembled;
  }

  let data: { choices?: Array<{ message?: { content?: string | null } }> };
  try {
    data = JSON.parse(bodyText) as { choices?: Array<{ message?: { content?: string | null } }> };
  } catch {
    throw new HttpError(502, 'norm_invalid_json', 'Norm response was neither valid SSE nor JSON.');
  }
  return data.choices?.[0]?.message?.content ?? '';
}

export function createNormTranslator(opts: {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  fetchImpl?: typeof fetch;
}): TranslationProvider {
  const apiKey = opts.apiKey.trim();
  const baseUrl = (opts.baseUrl?.trim() || DEFAULT_NORM_BASE_URL).replace(/\/+$/, '');
  const model = opts.model?.trim() || DEFAULT_NORM_MODEL;
  const fetchImpl = opts.fetchImpl ?? fetch;

  return {
    model,
    async translateBatch(
      items: TranslationItem[],
      sourceLang: SupportedLang,
      targetLang: SupportedLang,
    ): Promise<Record<string, string>> {
      if (items.length === 0) return {};

      const srcLabel = sourceLang === 'zh' ? 'Simplified Chinese' : 'English';
      const dstLabel = targetLang === 'zh' ? 'Simplified Chinese' : 'English';

      const payloadMap: Record<string, string> = {};
      for (const item of items) {
        payloadMap[item.key] = item.text;
      }

      const systemPrompt = [
        `You are a precise software engineering contract translator for Sutra Pavilion (藏经阁).`,
        `Translate every value in the input JSON object from ${srcLabel} to ${dstLabel}.`,
        `Rules:`,
        `1. Preserve all code identifiers, file paths, CLI commands, flags, backticked literals, and domain terms verbatim (e.g. sutra.json, sutra check, rank, slices, --rev, D1, SHA-256).`,
        `2. Use plain, direct, concise technical prose. Never add explanations, commentary, or rhetorical flourishes.`,
        `3. Keep the exact same keys. Return ONLY a valid JSON object of shape {"translations": {"<key>": "<translated text>"}}. Do not wrap in prose.`,
      ].join('\n');

      // Always pass stream: true so all Norm upstream protocols (including stream-only openai-oauth) succeed.
      const res = await fetchImpl(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
        },
        body: JSON.stringify({
          model,
          stream: true,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: JSON.stringify(payloadMap) },
          ],
        }),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new HttpError(
          502,
          'norm_translation_failed',
          `Norm translation request failed (HTTP ${res.status})${errBody ? `: ${errBody.slice(0, 180)}` : ''}.`,
        );
      }

      const rawContent = await readChatCompletionContent(res);
      if (typeof rawContent !== 'string' || !rawContent.trim()) {
        throw new HttpError(502, 'norm_empty_response', 'Norm returned an empty translation response.');
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(extractJsonObject(rawContent));
      } catch {
        throw new HttpError(502, 'norm_invalid_json', 'Norm translation response was not valid JSON.');
      }

      const obj = parsed as Record<string, unknown>;
      const bag =
        obj.translations && typeof obj.translations === 'object' && !Array.isArray(obj.translations)
          ? (obj.translations as Record<string, unknown>)
          : obj;

      const out: Record<string, string> = {};
      for (const item of items) {
        const val = bag[item.key];
        if (typeof val === 'string' && val.trim().length > 0) {
          out[item.key] = val.trim();
        }
      }
      return out;
    },
  };
}

async function fetchCachedByHashes(
  db: D1Database,
  hashes: string[],
  targetLang: SupportedLang,
): Promise<Map<string, CachedTranslation>> {
  const result = new Map<string, CachedTranslation>();
  if (hashes.length === 0) return result;

  const unique = Array.from(new Set(hashes));
  const CHUNK = 40;
  for (let i = 0; i < unique.length; i += CHUNK) {
    const slice = unique.slice(i, i + CHUNK);
    const placeholders = slice.map(() => '?').join(',');
    const { results } = await db
      .prepare(
        `SELECT text_sha256, source_lang, translated_text, model, created_at
         FROM sutra_translations
         WHERE target_lang = ? AND text_sha256 IN (${placeholders})`,
      )
      .bind(targetLang, ...slice)
      .all<{
        text_sha256: string;
        source_lang: string;
        translated_text: string;
        model: string;
        created_at: number;
      }>();

    for (const row of results ?? []) {
      result.set(row.text_sha256, {
        text: row.translated_text,
        sourceLang: row.source_lang === 'zh' ? 'zh' : 'en',
        model: row.model,
        createdAt: row.created_at,
      });
    }
  }
  return result;
}

async function saveTranslations(
  db: D1Database,
  rows: Array<{
    textSha256: string;
    targetLang: SupportedLang;
    sourceLang: SupportedLang;
    translatedText: string;
    model: string;
    createdAt: number;
  }>,
): Promise<void> {
  if (rows.length === 0) return;
  const sql = `INSERT INTO sutra_translations (text_sha256, target_lang, source_lang, translated_text, model, created_at)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(text_sha256, target_lang) DO UPDATE SET
                 translated_text = excluded.translated_text,
                 model = excluded.model,
                 created_at = excluded.created_at`;
  const CHUNK = 25;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const batch = rows.slice(i, i + CHUNK);
    await db.batch(
      batch.map((r) =>
        db
          .prepare(sql)
          .bind(r.textSha256, r.targetLang, r.sourceLang, r.translatedText, r.model, r.createdAt),
      ),
    );
  }
}

async function getDailyCharsUsed(db: D1Database, day: string): Promise<number> {
  const row = await db
    .prepare('SELECT chars_translated FROM translation_usage_daily WHERE day_utc = ?')
    .bind(day)
    .first<{ chars_translated: number }>();
  return Number(row?.chars_translated ?? 0);
}

async function recordDailyUsage(
  db: D1Database,
  day: string,
  chars: number,
  entries: number,
  nowSec: number,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO translation_usage_daily (day_utc, chars_translated, entries_translated, requests_count, updated_at)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT(day_utc) DO UPDATE SET
         chars_translated = chars_translated + excluded.chars_translated,
         entries_translated = entries_translated + excluded.entries_translated,
         requests_count = requests_count + 1,
         updated_at = excluded.updated_at`,
    )
    .bind(day, chars, entries, nowSec)
    .run();
}

export async function translateSingleText(
  db: D1Database,
  translator: TranslationProvider | null,
  text: string,
  targetLang: SupportedLang,
  opts: { dailyCharLimit?: number; nowSec?: number } = {},
): Promise<SingleTranslationOutcome> {
  const sourceLang = detectTextLang(text);
  if (sourceLang === targetLang || !text.trim()) {
    return { text, sourceLang, translated: false, cached: true, model: '' };
  }

  const hash = await sha256Hex(text);
  const cachedMap = await fetchCachedByHashes(db, [hash], targetLang);
  const hit = cachedMap.get(hash);
  if (hit) {
    return {
      text: hit.text,
      sourceLang: hit.sourceLang,
      translated: true,
      cached: true,
      model: hit.model,
    };
  }

  if (!translator) {
    return { text, sourceLang, translated: false, cached: false, model: '' };
  }

  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const day = utcDayKey(nowSec);
  const limit = opts.dailyCharLimit ?? DEFAULT_TRANSLATE_DAILY_CHAR_LIMIT;
  const used = await getDailyCharsUsed(db, day);
  if (used + text.length > limit) {
    return { text, sourceLang, translated: false, cached: false, model: '' };
  }

  try {
    const out = await translator.translateBatch([{ key: 'k0', text }], sourceLang, targetLang);
    const translatedText = out.k0;
    if (!translatedText) {
      return { text, sourceLang, translated: false, cached: false, model: '' };
    }

    await saveTranslations(db, [
      {
        textSha256: hash,
        targetLang,
        sourceLang,
        translatedText,
        model: translator.model,
        createdAt: nowSec,
      },
    ]);
    await recordDailyUsage(db, day, text.length, 1, nowSec);

    return {
      text: translatedText,
      sourceLang,
      translated: true,
      cached: false,
      model: translator.model,
    };
  } catch {
    // Graceful fallback: never break a README card SVG on translation failure.
    return { text, sourceLang, translated: false, cached: false, model: '' };
  }
}

export async function getCachedSutraTranslations(
  db: D1Database,
  entries: ReadonlyArray<{ id: string; text: string }>,
  targetLang: SupportedLang,
): Promise<{
  sourceLang: SupportedLang;
  targetLang: SupportedLang;
  totalEntries: number;
  cachedCount: number;
  translations: Record<string, EntryTranslationRecord>;
}> {
  const sourceLang = detectSutraLang(entries);
  const hashes = await Promise.all(entries.map((e) => sha256Hex(e.text)));
  const cachedMap = await fetchCachedByHashes(db, hashes, targetLang);

  const translations: Record<string, EntryTranslationRecord> = {};
  let cachedCount = 0;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const entrySource = detectTextLang(entry.text);
    if (entrySource === targetLang) {
      translations[entry.id] = {
        text: entry.text,
        sourceLang: entrySource,
        model: 'original',
        cached: true,
      };
      cachedCount++;
      continue;
    }
    const hit = cachedMap.get(hashes[i]);
    if (hit) {
      translations[entry.id] = {
        text: hit.text,
        sourceLang: hit.sourceLang,
        model: hit.model,
        cached: true,
      };
      cachedCount++;
    }
  }

  return {
    sourceLang,
    targetLang,
    totalEntries: entries.length,
    cachedCount,
    translations,
  };
}

export async function translateSutraEntries(
  db: D1Database,
  translator: TranslationProvider | null,
  entries: ReadonlyArray<{ id: string; text: string }>,
  targetLang: SupportedLang,
  opts: { dailyCharLimit?: number; nowSec?: number } = {},
): Promise<BatchTranslationOutcome> {
  const sourceLang = detectSutraLang(entries);
  const hashes = await Promise.all(entries.map((e) => sha256Hex(e.text)));
  const cachedMap = await fetchCachedByHashes(db, hashes, targetLang);

  const translations: Record<string, EntryTranslationRecord> = {};
  const missing: Array<{ id: string; text: string; hash: string; entrySource: SupportedLang }> = [];
  let cachedCount = 0;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const entrySource = detectTextLang(entry.text);
    if (entrySource === targetLang) {
      translations[entry.id] = {
        text: entry.text,
        sourceLang: entrySource,
        model: 'original',
        cached: true,
      };
      cachedCount++;
      continue;
    }
    const hit = cachedMap.get(hashes[i]);
    if (hit) {
      translations[entry.id] = {
        text: hit.text,
        sourceLang: hit.sourceLang,
        model: hit.model,
        cached: true,
      };
      cachedCount++;
    } else {
      missing.push({ id: entry.id, text: entry.text, hash: hashes[i], entrySource });
    }
  }

  if (missing.length === 0) {
    return {
      sourceLang,
      targetLang,
      model: translator?.model || '',
      translatedCount: 0,
      cachedCount,
      skippedCount: 0,
      translations,
    };
  }

  if (!translator) {
    throw new HttpError(
      503,
      'translation_not_configured',
      'Translation via Norm is not configured on this Pavilion instance yet (missing NORM_API_KEY).',
    );
  }

  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const day = utcDayKey(nowSec);
  const limit = opts.dailyCharLimit ?? DEFAULT_TRANSLATE_DAILY_CHAR_LIMIT;
  const used = await getDailyCharsUsed(db, day);
  const neededChars = missing.reduce((acc, m) => acc + m.text.length, 0);

  if (used + neededChars > limit) {
    throw new HttpError(
      429,
      'translation_daily_quota_exceeded',
      'Daily global translation quota reached. Cached translations remain available; please retry tomorrow UTC.',
    );
  }

  // Group into batches of up to 15 items / 10,000 chars for fast, reliable JSON outputs
  const batches: Array<typeof missing> = [];
  let cur: typeof missing = [];
  let curChars = 0;
  for (const item of missing) {
    if (cur.length >= 15 || (cur.length > 0 && curChars + item.text.length > 10_000)) {
      batches.push(cur);
      cur = [];
      curChars = 0;
    }
    cur.push(item);
    curChars += item.text.length;
  }
  if (cur.length > 0) batches.push(cur);

  let translatedCount = 0;
  let translatedChars = 0;
  const toSave: Array<{
    textSha256: string;
    targetLang: SupportedLang;
    sourceLang: SupportedLang;
    translatedText: string;
    model: string;
    createdAt: number;
  }> = [];

  for (const batch of batches) {
    const batchSource = batch[0]?.entrySource ?? sourceLang;
    const translatedMap = await translator.translateBatch(
      batch.map((b) => ({ key: b.id, text: b.text })),
      batchSource,
      targetLang,
    );

    for (const item of batch) {
      const translatedText = translatedMap[item.id];
      if (translatedText) {
        translations[item.id] = {
          text: translatedText,
          sourceLang: item.entrySource,
          model: translator.model,
          cached: false,
        };
        toSave.push({
          textSha256: item.hash,
          targetLang,
          sourceLang: item.entrySource,
          translatedText,
          model: translator.model,
          createdAt: nowSec,
        });
        translatedCount++;
        translatedChars += item.text.length;
      }
    }
  }

  if (toSave.length > 0) {
    await saveTranslations(db, toSave);
    await recordDailyUsage(db, day, translatedChars, toSave.length, nowSec);
  }

  return {
    sourceLang,
    targetLang,
    model: translator.model,
    translatedCount,
    cachedCount,
    skippedCount: missing.length - translatedCount,
    translations,
  };
}
