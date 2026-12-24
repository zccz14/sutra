import { HttpError } from './http';

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9_.-]{1,100}$/;
const PATH_RE = /^[A-Za-z0-9_./-]+$/;
const USER_AGENT = 'Sutra-Pavilion/0.1 (+https://sutra.ntnl.io)';
const MAX_SUTRA_BYTES = 8 * 1024 * 1024;

export interface ParsedRepoTarget {
  owner: string;
  repo: string;
  fullName: string;
  sutraPath: string;
}

export interface GitHubRepoMeta {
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
  pushedAt: string;
  partialMeta?: boolean;
}

export interface DiscoveryCandidate {
  owner: string;
  repo: string;
  fullName: string;
  sutraPath: string;
}

export interface GitHubClient {
  fetchRepoMeta(owner: string, repo: string): Promise<GitHubRepoMeta>;
  fetchBranchHeadSha(owner: string, repo: string, branch: string): Promise<string>;
  fetchRawFile(owner: string, repo: string, ref: string, path: string): Promise<string>;
  discoverCandidates(): Promise<{ candidates: DiscoveryCandidate[]; notes: string[] }>;
}

export function sanitizeSutraPath(rawPath?: string): string {
  const cleaned = (rawPath ?? 'sutra.json').trim().replace(/^\/+/, '');
  if (!cleaned) return 'sutra.json';
  if (cleaned.includes('..') || !PATH_RE.test(cleaned) || !cleaned.endsWith('.json')) {
    throw new HttpError(400, 'invalid_sutra_path', 'Sutra path must be a relative .json path without "..".');
  }
  return cleaned;
}

export function parseRepoInput(raw: string, explicitPath?: string): ParsedRepoTarget {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new HttpError(400, 'invalid_repo', 'Please enter a GitHub repository such as "zccz14/sutra".');
  }

  let owner = '';
  let repo = '';
  let extractedPath: string | undefined;

  if (/^https?:\/\//i.test(trimmed) || /^github\.com\//i.test(trimmed)) {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    let url: URL;
    try {
      url = new URL(withProto);
    } catch {
      throw new HttpError(400, 'invalid_repo', 'Invalid GitHub repository URL.');
    }
    const host = url.hostname.toLowerCase();
    if (host !== 'github.com' && host !== 'www.github.com') {
      throw new HttpError(400, 'invalid_repo', 'Only public github.com repositories are supported.');
    }
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 2) {
      throw new HttpError(400, 'invalid_repo', 'GitHub URL must include both owner and repository name.');
    }
    owner = parts[0];
    repo = parts[1].replace(/\.git$/i, '');
    if (parts.length >= 5 && (parts[2] === 'blob' || parts[2] === 'raw')) {
      const candidatePath = parts.slice(4).join('/');
      if (candidatePath.endsWith('.json')) {
        extractedPath = candidatePath;
      }
    }
  } else {
    const clean = trimmed.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
    const parts = clean.split('/');
    if (parts.length !== 2) {
      throw new HttpError(
        400,
        'invalid_repo',
        'Repository must be in "owner/repo" format or a GitHub repository URL.',
      );
    }
    owner = parts[0];
    repo = parts[1];
  }

  if (!OWNER_RE.test(owner) || !REPO_RE.test(repo) || repo === '.' || repo === '..') {
    throw new HttpError(400, 'invalid_repo', `Invalid GitHub repository identifier "${owner}/${repo}".`);
  }

  const sutraPath = sanitizeSutraPath(explicitPath ?? extractedPath ?? 'sutra.json');
  return {
    owner,
    repo,
    fullName: `${owner}/${repo}`.toLowerCase(),
    sutraPath,
  };
}

function githubHeaders(token?: string, accept = 'application/vnd.github+json'): HeadersInit {
  const headers: Record<string, string> = {
    Accept: accept,
    'User-Agent': USER_AGENT,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token?.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

async function readBoundedText(res: Response, path: string): Promise<string> {
  const contentLength = res.headers.get('content-length');
  if (contentLength && Number(contentLength) > MAX_SUTRA_BYTES) {
    throw new HttpError(413, 'sutra_too_large', `"${path}" exceeds the 8 MiB snapshot size limit.`);
  }
  const text = await res.text();
  if (text.length > MAX_SUTRA_BYTES) {
    throw new HttpError(413, 'sutra_too_large', `"${path}" exceeds the 8 MiB snapshot size limit.`);
  }
  return text;
}

export function createGitHubClient(token?: string, fetchImpl: typeof fetch = fetch): GitHubClient {
  return {
    async fetchRepoMeta(owner: string, repo: string): Promise<GitHubRepoMeta> {
      const res = await fetchImpl(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
        { headers: githubHeaders(token) },
      );

      if (res.status === 404) {
        throw new HttpError(
          404,
          'repo_not_found',
          `Public GitHub repository "${owner}/${repo}" was not found (private repositories are not supported).`,
        );
      }
      // Graceful degradation on shared egress IP rate limit: fall back to raw.githubusercontent.com/HEAD
      if (res.status === 403 || res.status === 429) {
        const displayName = `${owner}/${repo}`;
        return {
          fullName: displayName.toLowerCase(),
          displayName,
          owner,
          repo,
          ownerAvatarUrl: `https://github.com/${encodeURIComponent(owner)}.png?size=64`,
          htmlUrl: `https://github.com/${displayName}`,
          description: '',
          language: '',
          license: '',
          topics: [],
          stars: 0,
          forks: 0,
          defaultBranch: 'HEAD',
          pushedAt: '',
          partialMeta: true,
        };
      }
      if (!res.ok) {
        throw new HttpError(
          502,
          'github_api_error',
          `GitHub API returned HTTP ${res.status} for "${owner}/${repo}".`,
        );
      }

      const data = (await res.json()) as {
        full_name: string;
        name: string;
        private: boolean;
        html_url: string;
        description: string | null;
        language: string | null;
        license: { spdx_id?: string | null; name?: string | null } | null;
        topics?: string[];
        stargazers_count?: number;
        forks_count?: number;
        default_branch?: string;
        pushed_at?: string | null;
        owner?: { login?: string; avatar_url?: string };
      };

      if (data.private) {
        throw new HttpError(403, 'private_repo_unsupported', 'Only public GitHub repositories are indexed.');
      }

      const displayName = data.full_name || `${owner}/${repo}`;
      const spdx = data.license?.spdx_id && data.license.spdx_id !== 'NOASSERTION' ? data.license.spdx_id : '';
      return {
        fullName: displayName.toLowerCase(),
        displayName,
        owner: data.owner?.login || owner,
        repo: data.name || repo,
        ownerAvatarUrl: data.owner?.avatar_url || '',
        htmlUrl: data.html_url || `https://github.com/${displayName}`,
        description: (data.description ?? '').trim(),
        language: (data.language ?? '').trim(),
        license: spdx || data.license?.name || '',
        topics: Array.isArray(data.topics) ? data.topics.filter((t): t is string => typeof t === 'string') : [],
        stars: Number(data.stargazers_count ?? 0) || 0,
        forks: Number(data.forks_count ?? 0) || 0,
        defaultBranch: data.default_branch || 'main',
        pushedAt: data.pushed_at || '',
      };
    },

    async fetchBranchHeadSha(owner: string, repo: string, branch: string): Promise<string> {
      if (!branch || branch === 'HEAD') return '';
      try {
        const res = await fetchImpl(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(branch)}`,
          { headers: githubHeaders(token, 'application/vnd.github.sha') },
        );
        if (!res.ok) return '';
        const sha = (await res.text()).trim();
        return /^[0-9a-f]{40}$/i.test(sha) ? sha : '';
      } catch {
        return '';
      }
    },

    async fetchRawFile(owner: string, repo: string, ref: string, path: string): Promise<string> {
      const encodedPath = path
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');

      // Try raw.githubusercontent.com first (no API rate limit)
      const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}/${encodedPath}`;
      try {
        const rawRes = await fetchImpl(rawUrl, {
          headers: { 'User-Agent': USER_AGENT },
        });
        if (rawRes.ok) {
          return await readBoundedText(rawRes, path);
        }
        if (rawRes.status === 404 && !token?.trim()) {
          throw new HttpError(
            404,
            'sutra_file_not_found',
            `No "${path}" found on branch/ref "${ref}" of "${owner}/${repo}".`,
          );
        }
      } catch (err) {
        if (err instanceof HttpError) throw err;
        // Network error on raw.githubusercontent.com -> fall through to GitHub Contents API
      }

      // Fallback: GitHub Contents API raw mode
      const qs = ref && ref !== 'HEAD' ? `?ref=${encodeURIComponent(ref)}` : '';
      const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}${qs}`;
      const apiRes = await fetchImpl(apiUrl, {
        headers: githubHeaders(token, 'application/vnd.github.raw+json'),
      });
      if (apiRes.status === 404) {
        throw new HttpError(
          404,
          'sutra_file_not_found',
          `No "${path}" found on branch/ref "${ref}" of "${owner}/${repo}".`,
        );
      }
      if (!apiRes.ok) {
        throw new HttpError(
          502,
          'raw_fetch_failed',
          `Failed to download "${path}" from "${owner}/${repo}" (HTTP ${apiRes.status}).`,
        );
      }
      return await readBoundedText(apiRes, path);
    },

    async discoverCandidates(): Promise<{ candidates: DiscoveryCandidate[]; notes: string[] }> {
      const seen = new Map<string, DiscoveryCandidate>();
      const notes: string[] = [];

      const addCandidate = (owner: string, repo: string, sutraPath = 'sutra.json') => {
        const key = `${owner}/${repo}`.toLowerCase();
        const existing = seen.get(key);
        if (!existing || (existing.sutraPath !== 'sutra.json' && sutraPath === 'sutra.json')) {
          seen.set(key, { owner, repo, fullName: key, sutraPath });
        }
      };

      if (token?.trim()) {
        try {
          const codeRes = await fetchImpl(
            'https://api.github.com/search/code?q=filename:sutra.json&per_page=50',
            { headers: githubHeaders(token) },
          );
          if (codeRes.ok) {
            const payload = (await codeRes.json()) as {
              items?: Array<{
                path?: string;
                repository?: { full_name?: string; private?: boolean };
              }>;
            };
            let matched = 0;
            for (const item of payload.items ?? []) {
              if (item.repository?.private) continue;
              const p = item.path ?? '';
              if (p !== 'sutra.json' && !p.endsWith('/sutra.json')) continue;
              const [o, r] = (item.repository?.full_name ?? '').split('/');
              if (o && r) {
                addCandidate(o, r, p);
                matched++;
              }
            }
            notes.push(`code_search:${matched}`);
          } else {
            notes.push(`code_search:http_${codeRes.status}`);
          }
        } catch {
          notes.push('code_search:error');
        }
      } else {
        notes.push('code_search:disabled_no_token');
      }

      const repoQueries = [
        'q=%22sutra.json%22+in:readme&sort=updated&per_page=15',
        'q=%22sutra+check%22+in:readme&sort=updated&per_page=10',
        'q=topic:sutra&sort=updated&per_page=10',
      ];
      for (const qs of repoQueries) {
        try {
          const repoRes = await fetchImpl(`https://api.github.com/search/repositories?${qs}`, {
            headers: githubHeaders(token),
          });
          if (repoRes.ok) {
            const payload = (await repoRes.json()) as {
              items?: Array<{ full_name?: string; private?: boolean }>;
            };
            for (const item of payload.items ?? []) {
              if (item.private) continue;
              const [o, r] = (item.full_name ?? '').split('/');
              if (o && r) addCandidate(o, r, 'sutra.json');
            }
          } else if (repoRes.status === 403 || repoRes.status === 429) {
            notes.push('repo_search:rate_limited');
            break;
          }
        } catch {
          notes.push('repo_search:error');
        }
      }

      const candidates = Array.from(seen.values()).sort((a, b) => {
        const aRoot = a.sutraPath === 'sutra.json' ? 0 : 1;
        const bRoot = b.sutraPath === 'sutra.json' ? 0 : 1;
        return aRoot - bRoot;
      });

      return { candidates, notes };
    },
  };
}
