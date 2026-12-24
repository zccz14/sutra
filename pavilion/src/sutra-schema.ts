export const SUTRA_STORE_VERSION = 1;

export interface SutraScope {
  include: string[];
  exclude: string[];
}

export interface SutraLimits {
  max_slice_lines?: number;
  max_entry_lines?: number;
}

export interface SutraEntry {
  id: string;
  rank: string;
  text: string;
  slices: string[];
}

export interface ValidatedSutraEntry extends SutraEntry {
  order: number;
  sliceCount: number;
  sliceLines: number;
}

export interface ValidatedSutra {
  version: 1;
  scope: SutraScope;
  limits: SutraLimits;
  entries: ValidatedSutraEntry[];
  stats: {
    contractCount: number;
    abstractCount: number;
    concreteCount: number;
    sliceCount: number;
    totalSliceLines: number;
  };
  firstAxiom: string;
}

export type ValidationResult =
  | { ok: true; data: ValidatedSutra }
  | { ok: false; reason: string };

const ID_RE = /^[a-z0-9-]+$/;
const RANK_RE = /^[0-9a-z]+$/;

export function compareAscii(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** Matches Rust `s.lines().count().max(1)`. */
export function countLines(s: string): number {
  if (s.length === 0) return 1;
  const trimmed = s.endsWith('\r\n')
    ? s.slice(0, -2)
    : s.endsWith('\n')
      ? s.slice(0, -1)
      : s;
  if (trimmed.length === 0) return 1;
  let lines = 1;
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed.charCodeAt(i) === 10) lines++;
  }
  return lines;
}

export function summarizeContract(text: string): string {
  const firstLine =
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? '';
  if (firstLine.length <= 240) return firstLine;
  return `${firstLine.slice(0, 237)}...`;
}

export function validateSutraJson(rawText: string): ValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      ok: false,
      reason: `File is not valid JSON: ${err instanceof Error ? err.message : 'parse error'}`,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'Root value must be a JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.version !== SUTRA_STORE_VERSION) {
    return {
      ok: false,
      reason: `Unsupported or missing Sutra schema version (expected version: ${SUTRA_STORE_VERSION}).`,
    };
  }

  if (!obj.scope || typeof obj.scope !== 'object' || Array.isArray(obj.scope)) {
    return { ok: false, reason: 'Missing or invalid "scope" object.' };
  }
  const scopeObj = obj.scope as Record<string, unknown>;
  if (!Array.isArray(scopeObj.include)) {
    return { ok: false, reason: '"scope.include" must be an array of glob strings.' };
  }
  const include: string[] = [];
  for (const pat of scopeObj.include) {
    if (typeof pat !== 'string' || pat.trim().length === 0) {
      return { ok: false, reason: 'Every item in "scope.include" must be a non-empty string.' };
    }
    include.push(pat);
  }

  const exclude: string[] = [];
  if (scopeObj.exclude !== undefined) {
    if (!Array.isArray(scopeObj.exclude)) {
      return { ok: false, reason: '"scope.exclude" must be an array of strings.' };
    }
    for (const pat of scopeObj.exclude) {
      if (typeof pat !== 'string') {
        return { ok: false, reason: 'Every item in "scope.exclude" must be a string.' };
      }
      exclude.push(pat);
    }
  }

  const limits: SutraLimits = {};
  if (obj.limits !== undefined) {
    if (!obj.limits || typeof obj.limits !== 'object' || Array.isArray(obj.limits)) {
      return { ok: false, reason: '"limits" must be an object when present.' };
    }
    const limObj = obj.limits as Record<string, unknown>;
    if (limObj.max_slice_lines !== undefined && limObj.max_slice_lines !== null) {
      if (
        typeof limObj.max_slice_lines !== 'number' ||
        !Number.isInteger(limObj.max_slice_lines) ||
        limObj.max_slice_lines < 1
      ) {
        return { ok: false, reason: '"limits.max_slice_lines" must be an integer >= 1.' };
      }
      limits.max_slice_lines = limObj.max_slice_lines;
    }
    if (limObj.max_entry_lines !== undefined && limObj.max_entry_lines !== null) {
      if (
        typeof limObj.max_entry_lines !== 'number' ||
        !Number.isInteger(limObj.max_entry_lines) ||
        limObj.max_entry_lines < 1
      ) {
        return { ok: false, reason: '"limits.max_entry_lines" must be an integer >= 1.' };
      }
      limits.max_entry_lines = limObj.max_entry_lines;
    }
  }

  if (!Array.isArray(obj.entries)) {
    return { ok: false, reason: 'Missing or invalid "entries" array.' };
  }
  if (obj.entries.length === 0) {
    return { ok: false, reason: 'sutra.json has a valid v1 header but contains 0 contracts yet.' };
  }

  const seenIds = new Set<string>();
  const seenRanks = new Set<string>();
  let prevId: string | null = null;
  const rawEntries: SutraEntry[] = [];

  for (let i = 0; i < obj.entries.length; i++) {
    const item = obj.entries[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, reason: `entries[${i}] must be an object.` };
    }
    const e = item as Record<string, unknown>;

    if (typeof e.id !== 'string' || e.id.length < 1 || e.id.length > 32 || !ID_RE.test(e.id)) {
      return {
        ok: false,
        reason: `entries[${i}].id must be 1..32 lowercase ASCII alphanumeric/hyphen chars.`,
      };
    }
    if (seenIds.has(e.id)) {
      return { ok: false, reason: `Duplicate contract id "${e.id}".` };
    }
    if (prevId !== null && compareAscii(prevId, e.id) >= 0) {
      return {
        ok: false,
        reason: `Entries must be stored sorted ascending by id ("${prevId}" >= "${e.id}").`,
      };
    }
    seenIds.add(e.id);
    prevId = e.id;

    if (
      typeof e.rank !== 'string' ||
      e.rank.length === 0 ||
      !RANK_RE.test(e.rank) ||
      e.rank.endsWith('0')
    ) {
      return {
        ok: false,
        reason: `entries[${i}].rank "${String(e.rank)}" is invalid (must match [0-9a-z]+ and not end with '0').`,
      };
    }
    if (seenRanks.has(e.rank)) {
      return { ok: false, reason: `Duplicate contract rank "${e.rank}".` };
    }
    seenRanks.add(e.rank);

    if (typeof e.text !== 'string' || e.text.trim().length === 0) {
      return { ok: false, reason: `Contract "${e.id}" text cannot be empty.` };
    }

    const slices: string[] = [];
    if (e.slices !== undefined) {
      if (!Array.isArray(e.slices)) {
        return { ok: false, reason: `Contract "${e.id}" slices must be an array.` };
      }
      for (let sIdx = 0; sIdx < e.slices.length; sIdx++) {
        const s = e.slices[sIdx];
        if (typeof s !== 'string' || s.length === 0) {
          return { ok: false, reason: `Contract "${e.id}" slice #${sIdx} must be a non-empty string.` };
        }
        slices.push(s);
      }
    }

    rawEntries.push({ id: e.id, rank: e.rank, text: e.text, slices });
  }

  rawEntries.sort((a, b) => compareAscii(a.rank, b.rank));

  let abstractCount = 0;
  let concreteCount = 0;
  let sliceCount = 0;
  let totalSliceLines = 0;

  const entries: ValidatedSutraEntry[] = rawEntries.map((entry, idx) => {
    const entrySliceLines = entry.slices.reduce((acc, s) => acc + countLines(s), 0);
    if (entry.slices.length === 0) {
      abstractCount++;
    } else {
      concreteCount++;
      sliceCount += entry.slices.length;
      totalSliceLines += entrySliceLines;
    }
    return {
      ...entry,
      order: idx + 1,
      sliceCount: entry.slices.length,
      sliceLines: entrySliceLines,
    };
  });

  return {
    ok: true,
    data: {
      version: 1,
      scope: { include, exclude },
      limits,
      entries,
      stats: {
        contractCount: entries.length,
        abstractCount,
        concreteCount,
        sliceCount,
        totalSliceLines,
      },
      firstAxiom: summarizeContract(entries[0]?.text ?? ''),
    },
  };
}

export function formatSutraExport(
  rows: ReadonlyArray<{ order: number; id: string; sliceCount: number; text: string }>,
): string {
  return rows
    .map((row) => {
      const tag = row.sliceCount === 0 ? 'abstract' : `${row.sliceCount} slices`;
      return `${row.order}. [${row.id} | ${tag}] ${row.text}`;
    })
    .join('\n');
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
