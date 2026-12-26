export interface SutraScope {
  include: string[];
  exclude: string[];
}

export interface SutraLimits {
  max_slice_lines?: number;
  max_entry_lines?: number;
}

export interface SutraEntry {
  order: number;
  id: string;
  rank: string;
  text: string;
  slices: string[];
  sliceCount: number;
  sliceLines: number;
}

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
  entries: SutraEntry[];
}

export interface PavilionStats {
  totalSutras: number;
  totalContracts: number;
  totalAbstract: number;
  totalSlices: number;
  lastDiscoveryAt: number | null;
}

export interface SutraListResponse {
  items: SutraSummary[];
  total: number;
  languages: string[];
  stats: PavilionStats;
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

export interface DiscoveryStatusResponse {
  codeSearchEnabled: boolean;
  runs: DiscoveryRunRecord[];
}

export interface IngestResponse {
  status: 'ingested' | 'updated' | 'unchanged';
  sutra: SutraDetail;
}

export type SortMode = 'stars' | 'updated' | 'contracts' | 'recent';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const errObj = data as { error?: string; message?: string } | null;
    throw new ApiError(
      res.status,
      errObj?.error || 'request_failed',
      errObj?.message || `HTTP ${res.status}`,
    );
  }
  return data as T;
}

export function fetchSutras(params: { q?: string; lang?: string; sort?: SortMode }): Promise<SutraListResponse> {
  const usp = new URLSearchParams();
  if (params.q?.trim()) usp.set('q', params.q.trim());
  if (params.lang && params.lang !== 'all') usp.set('lang', params.lang);
  if (params.sort) usp.set('sort', params.sort);
  const qs = usp.toString();
  return requestJson<SutraListResponse>(`/api/sutras${qs ? `?${qs}` : ''}`);
}

export function fetchSutraDetail(owner: string, repo: string): Promise<SutraDetail> {
  return requestJson<SutraDetail>(
    `/api/sutras/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
  );
}

export function ingestRepo(payload: { repo: string; path?: string }): Promise<IngestResponse> {
  return requestJson<IngestResponse>('/api/sutras/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function refreshRepo(owner: string, repo: string): Promise<IngestResponse> {
  return requestJson<IngestResponse>(
    `/api/sutras/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/refresh`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    },
  );
}

export function fetchDiscoveryStatus(): Promise<DiscoveryStatusResponse> {
  return requestJson<DiscoveryStatusResponse>('/api/discovery/status');
}

export function triggerDiscovery(): Promise<{
  runId: number;
  candidatesFound: number;
  ingestedCount: number;
  skippedCount: number;
  errorCount: number;
  notes: string;
}> {
  return requestJson('/api/discovery/run', { method: 'POST' });
}

export function formatClientExport(entries: SutraEntry[]): string {
  return entries
    .map((e) => {
      const tag = e.sliceCount === 0 ? 'abstract' : `${e.sliceCount} slices`;
      return `${e.order}. [${e.id} | ${tag}] ${e.text}`;
    })
    .join('\n');
}

const RECENT_KEY = 'sutra-pavilion.recent.v1';

export interface RecentSutra {
  owner: string;
  repo: string;
  displayName: string;
  contractCount: number;
}

export function readRecentSutras(): RecentSutra[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function recordRecentSutra(item: RecentSutra): RecentSutra[] {
  const existing = readRecentSutras().filter(
    (x) => x.displayName.toLowerCase() !== item.displayName.toLowerCase(),
  );
  const next = [item, ...existing].slice(0, 8);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export type SutraLang = 'en' | 'zh';

export interface EntryTranslationRecord {
  text: string;
  sourceLang: SutraLang;
  model: string;
  cached: boolean;
}

export interface CachedTranslationsResponse {
  sourceLang: SutraLang;
  targetLang: SutraLang;
  totalEntries: number;
  cachedCount: number;
  translationEnabled: boolean;
  translations: Record<string, EntryTranslationRecord>;
}

export interface TranslateSutraResponse {
  sourceLang: SutraLang;
  targetLang: SutraLang;
  model: string;
  translatedCount: number;
  cachedCount: number;
  skippedCount: number;
  translations: Record<string, EntryTranslationRecord>;
}

export function detectClientSutraLang(entries: ReadonlyArray<{ text: string }>): SutraLang {
  const sample = entries
    .slice(0, 5)
    .map((e) => e.text)
    .join('\n');
  let cjk = 0;
  let latin = 0;
  for (const ch of sample) {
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
  return cjk >= 4 && cjk * 4 >= latin ? 'zh' : 'en';
}

export function fetchSutraTranslations(
  owner: string,
  repo: string,
  lang: SutraLang,
): Promise<CachedTranslationsResponse> {
  return requestJson<CachedTranslationsResponse>(
    `/api/sutras/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/translations?lang=${lang}`,
  );
}

export function translateSutra(
  owner: string,
  repo: string,
  lang: SutraLang,
): Promise<TranslateSutraResponse> {
  return requestJson<TranslateSutraResponse>(
    `/api/sutras/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/translate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang }),
    },
  );
}
