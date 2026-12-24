export const SERVICE_NAME = 'sutra-pavilion';
export const SERVICE_VERSION = '0.1.0';
export const DEFAULT_PUBLIC_ORIGIN = 'https://sutra.ntnl.io';

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  PUBLIC_ORIGIN?: string;
  GITHUB_TOKEN?: string;
  ATTEST_COMMIT?: string;
  ATTEST_SOURCE_SHA256?: string;
  ATTEST_ASSETS_SHA256?: string;
  ATTEST_BUILT_AT?: string;
  ATTEST_RUN_URL?: string;
}
