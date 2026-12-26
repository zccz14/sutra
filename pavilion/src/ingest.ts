import type { GitHubClient } from './github';
import { HttpError } from './http';
import {
  createDiscoveryRun,
  finishDiscoveryRun,
  getSutraDetail,
  getSutraSummary,
  listDiscoveryRuns,
  listStaleSutras,
  upsertSutra,
  type SutraDetail,
  type SutraSummary,
} from './store';
import { sha256Hex, validateSutraJson } from './sutra-schema';

const REFRESH_COOLDOWN_SEC = 15;
const STALE_AFTER_SEC = 6 * 60 * 60;
const MANUAL_DISCOVERY_COOLDOWN_SEC = 5 * 60;

export interface IngestOutcome {
  status: 'ingested' | 'updated' | 'unchanged';
  sutra: SutraDetail;
}

export async function ingestRepository(
  db: D1Database,
  github: GitHubClient,
  opts: {
    owner: string;
    repo: string;
    sutraPath?: string;
    source: 'manual' | 'discovery' | 'card';
    bypassCooldown?: boolean;
  },
): Promise<IngestOutcome> {
  const now = Math.floor(Date.now() / 1000);
  const fullName = `${opts.owner}/${opts.repo}`.toLowerCase();
  const sutraPath = opts.sutraPath || 'sutra.json';

  const existing = await getSutraSummary(db, fullName);
  if (
    existing &&
    !opts.bypassCooldown &&
    opts.source === 'manual' &&
    now - existing.fetchedAt < REFRESH_COOLDOWN_SEC
  ) {
    const detail = await getSutraDetail(db, fullName);
    if (detail) {
      return { status: 'unchanged', sutra: detail };
    }
  }

  const meta = await github.fetchRepoMeta(opts.owner, opts.repo);
  const commitSha = await github.fetchBranchHeadSha(meta.owner, meta.repo, meta.defaultBranch);
  const ref = commitSha || meta.defaultBranch;
  const rawText = await github.fetchRawFile(meta.owner, meta.repo, ref, sutraPath);

  const validation = validateSutraJson(rawText);
  if (!validation.ok) {
    throw new HttpError(
      422,
      'invalid_sutra_schema',
      `"${meta.displayName}/${sutraPath}" is not a valid Sutra v1 store: ${validation.reason}`,
    );
  }

  const rawSha256 = await sha256Hex(rawText);
  const rawBytes = new TextEncoder().encode(rawText).byteLength;
  const changed = !existing || existing.rawSha256 !== rawSha256 || existing.commitSha !== commitSha;

  const partial = Boolean(meta.partialMeta);
  const summary: SutraSummary = {
    fullName: meta.fullName,
    displayName: partial && existing ? existing.displayName : meta.displayName,
    owner: partial && existing ? existing.owner : meta.owner,
    repo: partial && existing ? existing.repo : meta.repo,
    ownerAvatarUrl: partial && existing?.ownerAvatarUrl ? existing.ownerAvatarUrl : meta.ownerAvatarUrl,
    htmlUrl: partial && existing ? existing.htmlUrl : meta.htmlUrl,
    description: partial && existing ? existing.description : meta.description,
    language: partial && existing ? existing.language : meta.language,
    license: partial && existing ? existing.license : meta.license,
    topics: partial && existing ? existing.topics : meta.topics,
    stars: partial && existing ? existing.stars : meta.stars,
    forks: partial && existing ? existing.forks : meta.forks,
    defaultBranch: partial && existing ? existing.defaultBranch : meta.defaultBranch,
    sutraPath,
    commitSha: commitSha || (partial && existing ? existing.commitSha : ""),
    repoPushedAt: partial && existing ? existing.repoPushedAt : meta.pushedAt,
    sutraVersion: validation.data.version,
    scope: validation.data.scope,
    limits: validation.data.limits,
    contractCount: validation.data.stats.contractCount,
    abstractCount: validation.data.stats.abstractCount,
    concreteCount: validation.data.stats.concreteCount,
    sliceCount: validation.data.stats.sliceCount,
    totalSliceLines: validation.data.stats.totalSliceLines,
    firstAxiom: validation.data.firstAxiom,
    rawBytes,
    rawSha256,
    source: existing?.source ?? opts.source,
    discoveredAt: existing?.discoveredAt ?? now,
    fetchedAt: now,
    updatedAt: changed ? now : existing.updatedAt,
  };

  await upsertSutra(db, summary, validation.data.entries);

  const status: IngestOutcome['status'] = !existing ? 'ingested' : changed ? 'updated' : 'unchanged';
  return {
    status,
    sutra: {
      ...summary,
      entries: validation.data.entries,
    },
  };
}

export interface DiscoveryOutcome {
  runId: number;
  candidatesFound: number;
  ingestedCount: number;
  skippedCount: number;
  errorCount: number;
  notes: string;
}

export async function runDiscoveryCycle(
  db: D1Database,
  github: GitHubClient,
  opts: {
    trigger: 'cron' | 'manual';
    maxCandidates?: number;
    maxRefreshes?: number;
  },
): Promise<DiscoveryOutcome> {
  const now = Math.floor(Date.now() / 1000);

  if (opts.trigger === 'manual') {
    const recent = await listDiscoveryRuns(db, 1);
    const last = recent[0];
    if (last && now - last.startedAt < MANUAL_DISCOVERY_COOLDOWN_SEC) {
      throw new HttpError(
        429,
        'discovery_cooldown',
        `Discovery ran recently. Please wait ${MANUAL_DISCOVERY_COOLDOWN_SEC - (now - last.startedAt)}s before triggering again.`,
      );
    }
  }

  const runId = await createDiscoveryRun(db, opts.trigger, now);
  const maxCandidates = opts.maxCandidates ?? 10;
  const maxRefreshes = opts.maxRefreshes ?? 5;

  let candidatesFound = 0;
  let ingestedCount = 0;
  let skippedCount = 0;
  let errorCount = 0;
  const notes: string[] = [];

  try {
    const { candidates, notes: discNotes } = await github.discoverCandidates();
    notes.push(...discNotes);

    if (!candidates.some((c) => c.fullName === 'zccz14/sutra')) {
      candidates.unshift({
        owner: 'zccz14',
        repo: 'sutra',
        fullName: 'zccz14/sutra',
        sutraPath: 'sutra.json',
      });
    }

    candidatesFound = candidates.length;

    const processed = new Set<string>();
    let attemptedNew = 0;

    for (const candidate of candidates) {
      if (attemptedNew >= maxCandidates) break;
      const existing = await getSutraSummary(db, candidate.fullName);
      if (existing && now - existing.fetchedAt < STALE_AFTER_SEC) {
        skippedCount++;
        continue;
      }
      attemptedNew++;
      processed.add(candidate.fullName);
      try {
        await ingestRepository(db, github, {
          owner: candidate.owner,
          repo: candidate.repo,
          sutraPath: candidate.sutraPath,
          source: 'discovery',
          bypassCooldown: true,
        });
        ingestedCount++;
      } catch (err) {
        if (err instanceof HttpError && (err.status === 404 || err.status === 422 || err.status === 403)) {
          skippedCount++;
        } else if (err instanceof HttpError && err.status === 429) {
          notes.push('stopped:rate_limited');
          errorCount++;
          break;
        } else {
          errorCount++;
        }
      }
    }

    const stale = await listStaleSutras(db, now - STALE_AFTER_SEC, maxRefreshes);
    for (const item of stale) {
      if (processed.has(item.fullName)) continue;
      try {
        await ingestRepository(db, github, {
          owner: item.owner,
          repo: item.repo,
          sutraPath: item.sutraPath,
          source: 'discovery',
          bypassCooldown: true,
        });
        ingestedCount++;
      } catch (err) {
        if (err instanceof HttpError && err.status === 429) {
          notes.push('refresh:rate_limited');
          errorCount++;
          break;
        }
        errorCount++;
      }
    }

    const joinedNotes = notes.join(', ');
    await finishDiscoveryRun(db, runId, {
      finishedAt: Math.floor(Date.now() / 1000),
      candidatesFound,
      ingestedCount,
      skippedCount,
      errorCount,
      status: 'ok',
      notes: joinedNotes,
    });

    return { runId, candidatesFound, ingestedCount, skippedCount, errorCount, notes: joinedNotes };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected discovery failure';
    await finishDiscoveryRun(db, runId, {
      finishedAt: Math.floor(Date.now() / 1000),
      candidatesFound,
      ingestedCount,
      skippedCount,
      errorCount: errorCount + 1,
      status: 'error',
      notes: [...notes, msg].join(', '),
    });
    throw err;
  }
}
