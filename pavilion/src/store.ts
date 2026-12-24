import type { SutraLimits, SutraScope, ValidatedSutraEntry } from './sutra-schema';

export interface SutraSummary {
  fullName: string;
  displayName: string;
  owner: string;
  repo: string;
  ownerAvatarUrl: string;
  htmlUrl: string;
  description: string;
  language: string;
  license: string;
  topics: string[];
  stars: number;
  forks: number;
  defaultBranch: string;
  sutraPath: string;
  commitSha: string;
  repoPushedAt: string;
  sutraVersion: number;
  scope: SutraScope;
  limits: SutraLimits;
  contractCount: number;
  abstractCount: number;
  concreteCount: number;
  sliceCount: number;
  totalSliceLines: number;
  firstAxiom: string;
  rawBytes: number;
  rawSha256: string;
  source: string;
  discoveredAt: number;
  fetchedAt: number;
  updatedAt: number;
}

export interface SutraDetail extends SutraSummary {
  entries: ValidatedSutraEntry[];
}

export interface PavilionStats {
  totalSutras: number;
  totalContracts: number;
  totalAbstract: number;
  totalSlices: number;
  lastDiscoveryAt: number | null;
}

export interface DiscoveryRunRecord {
  id: number;
  trigger: string;
  startedAt: number;
  finishedAt: number | null;
  candidatesFound: number;
  ingestedCount: number;
  skippedCount: number;
  errorCount: number;
  status: string;
  notes: string;
}

export type SortMode = 'stars' | 'updated' | 'contracts' | 'recent';

interface SutraRow {
  full_name: string;
  display_name: string;
  owner: string;
  repo: string;
  owner_avatar_url: string;
  html_url: string;
  description: string;
  language: string;
  license: string;
  topics_json: string;
  stars: number;
  forks: number;
  default_branch: string;
  sutra_path: string;
  commit_sha: string;
  repo_pushed_at: string;
  sutra_version: number;
  scope_json: string;
  limits_json: string;
  contract_count: number;
  abstract_count: number;
  concrete_count: number;
  slice_count: number;
  total_slice_lines: number;
  first_axiom: string;
  raw_bytes: number;
  raw_sha256: string;
  source: string;
  discovered_at: number;
  fetched_at: number;
  updated_at: number;
}

interface EntryRow {
  ord: number;
  entry_id: string;
  rank: string;
  text: string;
  slices_json: string;
  slice_count: number;
  slice_lines: number;
}

function safeJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToSummary(row: SutraRow): SutraSummary {
  return {
    fullName: row.full_name,
    displayName: row.display_name,
    owner: row.owner,
    repo: row.repo,
    ownerAvatarUrl: row.owner_avatar_url,
    htmlUrl: row.html_url,
    description: row.description,
    language: row.language,
    license: row.license,
    topics: safeJson<string[]>(row.topics_json, []),
    stars: row.stars,
    forks: row.forks,
    defaultBranch: row.default_branch,
    sutraPath: row.sutra_path,
    commitSha: row.commit_sha,
    repoPushedAt: row.repo_pushed_at,
    sutraVersion: row.sutra_version,
    scope: safeJson<SutraScope>(row.scope_json, { include: [], exclude: [] }),
    limits: safeJson<SutraLimits>(row.limits_json, {}),
    contractCount: row.contract_count,
    abstractCount: row.abstract_count,
    concreteCount: row.concrete_count,
    sliceCount: row.slice_count,
    totalSliceLines: row.total_slice_lines,
    firstAxiom: row.first_axiom,
    rawBytes: row.raw_bytes,
    rawSha256: row.raw_sha256,
    source: row.source,
    discoveredAt: row.discovered_at,
    fetchedAt: row.fetched_at,
    updatedAt: row.updated_at,
  };
}

export async function getSutraSummary(db: D1Database, fullName: string): Promise<SutraSummary | null> {
  const row = await db
    .prepare('SELECT * FROM sutras WHERE full_name = ?')
    .bind(fullName.toLowerCase())
    .first<SutraRow>();
  return row ? rowToSummary(row) : null;
}

export async function getSutraDetail(db: D1Database, fullName: string): Promise<SutraDetail | null> {
  const summary = await getSutraSummary(db, fullName);
  if (!summary) return null;

  const { results } = await db
    .prepare(
      'SELECT ord, entry_id, rank, text, slices_json, slice_count, slice_lines FROM sutra_entries WHERE full_name = ? ORDER BY ord ASC',
    )
    .bind(summary.fullName)
    .all<EntryRow>();

  const entries: ValidatedSutraEntry[] = (results ?? []).map((row) => ({
    order: row.ord,
    id: row.entry_id,
    rank: row.rank,
    text: row.text,
    slices: safeJson<string[]>(row.slices_json, []),
    sliceCount: row.slice_count,
    sliceLines: row.slice_lines,
  }));

  return { ...summary, entries };
}

export async function getSutraExportRows(
  db: D1Database,
  fullName: string,
): Promise<Array<{ order: number; id: string; sliceCount: number; text: string }> | null> {
  const exists = await db
    .prepare('SELECT full_name FROM sutras WHERE full_name = ?')
    .bind(fullName.toLowerCase())
    .first<{ full_name: string }>();
  if (!exists) return null;

  const { results } = await db
    .prepare('SELECT ord, entry_id, slice_count, text FROM sutra_entries WHERE full_name = ? ORDER BY ord ASC')
    .bind(exists.full_name)
    .all<{ ord: number; entry_id: string; slice_count: number; text: string }>();

  return (results ?? []).map((row) => ({
    order: row.ord,
    id: row.entry_id,
    sliceCount: row.slice_count,
    text: row.text,
  }));
}

export async function listSutras(
  db: D1Database,
  opts: { q?: string; lang?: string; sort?: SortMode; limit?: number; offset?: number },
): Promise<{ items: SutraSummary[]; total: number; languages: string[]; stats: PavilionStats }> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  const q = opts.q?.trim().toLowerCase() ?? '';
  if (q) {
    const like = `%${q}%`;
    conditions.push(
      '(LOWER(display_name) LIKE ? OR LOWER(description) LIKE ? OR LOWER(first_axiom) LIKE ? OR LOWER(topics_json) LIKE ? OR LOWER(language) LIKE ?)',
    );
    params.push(like, like, like, like, like);
  }

  const lang = opts.lang?.trim() ?? '';
  if (lang && lang !== 'all') {
    conditions.push('LOWER(language) = LOWER(?)');
    params.push(lang);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderBy = {
    stars: 'stars DESC, updated_at DESC',
    updated: 'updated_at DESC, stars DESC',
    contracts: 'contract_count DESC, stars DESC',
    recent: 'discovered_at DESC, stars DESC',
  }[opts.sort ?? 'stars'];

  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);

  const [listRes, countRes, langRes, statsRes, discRes] = await Promise.all([
    db
      .prepare(`SELECT * FROM sutras ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
      .bind(...params, limit, offset)
      .all<SutraRow>(),
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM sutras ${where}`)
      .bind(...params)
      .first<{ cnt: number }>(),
    db
      .prepare("SELECT DISTINCT language FROM sutras WHERE language != '' ORDER BY language ASC")
      .all<{ language: string }>(),
    db
      .prepare(
        'SELECT COUNT(*) AS total_sutras, COALESCE(SUM(contract_count), 0) AS total_contracts, COALESCE(SUM(abstract_count), 0) AS total_abstract, COALESCE(SUM(slice_count), 0) AS total_slices FROM sutras',
      )
      .first<{
        total_sutras: number;
        total_contracts: number;
        total_abstract: number;
        total_slices: number;
      }>(),
    db
      .prepare("SELECT finished_at FROM discovery_runs WHERE status = 'ok' ORDER BY id DESC LIMIT 1")
      .first<{ finished_at: number | null }>(),
  ]);

  return {
    items: (listRes.results ?? []).map(rowToSummary),
    total: Number(countRes?.cnt ?? 0),
    languages: (langRes.results ?? []).map((r) => r.language),
    stats: {
      totalSutras: Number(statsRes?.total_sutras ?? 0),
      totalContracts: Number(statsRes?.total_contracts ?? 0),
      totalAbstract: Number(statsRes?.total_abstract ?? 0),
      totalSlices: Number(statsRes?.total_slices ?? 0),
      lastDiscoveryAt: discRes?.finished_at ?? null,
    },
  };
}

export async function upsertSutra(
  db: D1Database,
  record: SutraSummary,
  entries: ValidatedSutraEntry[],
): Promise<void> {
  const upsertHead = db
    .prepare(
      `INSERT INTO sutras (
        full_name, display_name, owner, repo, owner_avatar_url, html_url,
        description, language, license, topics_json, stars, forks,
        default_branch, sutra_path, commit_sha, repo_pushed_at,
        sutra_version, scope_json, limits_json,
        contract_count, abstract_count, concrete_count, slice_count, total_slice_lines,
        first_axiom, raw_bytes, raw_sha256, source, discovered_at, fetched_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?
      )
      ON CONFLICT(full_name) DO UPDATE SET
        display_name = excluded.display_name,
        owner = excluded.owner,
        repo = excluded.repo,
        owner_avatar_url = excluded.owner_avatar_url,
        html_url = excluded.html_url,
        description = excluded.description,
        language = excluded.language,
        license = excluded.license,
        topics_json = excluded.topics_json,
        stars = excluded.stars,
        forks = excluded.forks,
        default_branch = excluded.default_branch,
        sutra_path = excluded.sutra_path,
        commit_sha = excluded.commit_sha,
        repo_pushed_at = excluded.repo_pushed_at,
        sutra_version = excluded.sutra_version,
        scope_json = excluded.scope_json,
        limits_json = excluded.limits_json,
        contract_count = excluded.contract_count,
        abstract_count = excluded.abstract_count,
        concrete_count = excluded.concrete_count,
        slice_count = excluded.slice_count,
        total_slice_lines = excluded.total_slice_lines,
        first_axiom = excluded.first_axiom,
        raw_bytes = excluded.raw_bytes,
        raw_sha256 = excluded.raw_sha256,
        fetched_at = excluded.fetched_at,
        updated_at = excluded.updated_at`,
    )
    .bind(
      record.fullName,
      record.displayName,
      record.owner,
      record.repo,
      record.ownerAvatarUrl,
      record.htmlUrl,
      record.description,
      record.language,
      record.license,
      JSON.stringify(record.topics),
      record.stars,
      record.forks,
      record.defaultBranch,
      record.sutraPath,
      record.commitSha,
      record.repoPushedAt,
      record.sutraVersion,
      JSON.stringify(record.scope),
      JSON.stringify(record.limits),
      record.contractCount,
      record.abstractCount,
      record.concreteCount,
      record.sliceCount,
      record.totalSliceLines,
      record.firstAxiom,
      record.rawBytes,
      record.rawSha256,
      record.source,
      record.discoveredAt,
      record.fetchedAt,
      record.updatedAt,
    );

  const clearEntries = db
    .prepare('DELETE FROM sutra_entries WHERE full_name = ?')
    .bind(record.fullName);

  await db.batch([upsertHead, clearEntries]);

  const insertSql =
    'INSERT INTO sutra_entries (full_name, ord, entry_id, rank, text, slices_json, slice_count, slice_lines) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';
  const CHUNK_SIZE = 25;
  for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
    const chunk = entries.slice(i, i + CHUNK_SIZE);
    await db.batch(
      chunk.map((entry) =>
        db
          .prepare(insertSql)
          .bind(
            record.fullName,
            entry.order,
            entry.id,
            entry.rank,
            entry.text,
            JSON.stringify(entry.slices),
            entry.sliceCount,
            entry.sliceLines,
          ),
      ),
    );
  }
}

export async function listStaleSutras(
  db: D1Database,
  olderThanSec: number,
  limit: number,
): Promise<Array<{ owner: string; repo: string; fullName: string; sutraPath: string }>> {
  const { results } = await db
    .prepare(
      'SELECT owner, repo, full_name, sutra_path FROM sutras WHERE fetched_at < ? ORDER BY fetched_at ASC LIMIT ?',
    )
    .bind(olderThanSec, limit)
    .all<{ owner: string; repo: string; full_name: string; sutra_path: string }>();

  return (results ?? []).map((r) => ({
    owner: r.owner,
    repo: r.repo,
    fullName: r.full_name,
    sutraPath: r.sutra_path,
  }));
}

export async function createDiscoveryRun(db: D1Database, trigger: string, startedAt: number): Promise<number> {
  const res = await db
    .prepare('INSERT INTO discovery_runs (trigger, started_at, status) VALUES (?, ?, ?)')
    .bind(trigger, startedAt, 'running')
    .run();
  return Number(res.meta.last_row_id ?? 0);
}

export async function finishDiscoveryRun(
  db: D1Database,
  runId: number,
  stats: {
    finishedAt: number;
    candidatesFound: number;
    ingestedCount: number;
    skippedCount: number;
    errorCount: number;
    status: 'ok' | 'error';
    notes: string;
  },
): Promise<void> {
  await db
    .prepare(
      `UPDATE discovery_runs
       SET finished_at = ?, candidates_found = ?, ingested_count = ?, skipped_count = ?, error_count = ?, status = ?, notes = ?
       WHERE id = ?`,
    )
    .bind(
      stats.finishedAt,
      stats.candidatesFound,
      stats.ingestedCount,
      stats.skippedCount,
      stats.errorCount,
      stats.status,
      stats.notes,
      runId,
    )
    .run();
}

export async function listDiscoveryRuns(db: D1Database, limit = 10): Promise<DiscoveryRunRecord[]> {
  const { results } = await db
    .prepare('SELECT * FROM discovery_runs ORDER BY id DESC LIMIT ?')
    .bind(limit)
    .all<{
      id: number;
      trigger: string;
      started_at: number;
      finished_at: number | null;
      candidates_found: number;
      ingested_count: number;
      skipped_count: number;
      error_count: number;
      status: string;
      notes: string;
    }>();

  return (results ?? []).map((r) => ({
    id: r.id,
    trigger: r.trigger,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    candidatesFound: r.candidates_found,
    ingestedCount: r.ingested_count,
    skippedCount: r.skipped_count,
    errorCount: r.error_count,
    status: r.status,
    notes: r.notes,
  }));
}
