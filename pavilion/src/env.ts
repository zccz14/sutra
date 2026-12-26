export const SERVICE_NAME = 'sutra-pavilion';
export const SERVICE_VERSION = '0.1.0';
export const DEFAULT_PUBLIC_ORIGIN = 'https://sutra.ntnl.io';
export const DEFAULT_NORM_BASE_URL = 'https://norm.ntnl.io';
export const DEFAULT_NORM_MODEL = 'gpt-5.6-luna';
export const DEFAULT_TRANSLATE_DAILY_CHAR_LIMIT = 300_000;

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  PUBLIC_ORIGIN?: string;
  GITHUB_TOKEN?: string;
  NORM_API_KEY?: string;
  NORM_BASE_URL?: string;
  NORM_MODEL?: string;
  TRANSLATE_DAILY_CHAR_LIMIT?: string;
  ATTEST_COMMIT?: string;
  ATTEST_SOURCE_SHA256?: string;
  ATTEST_ASSETS_SHA256?: string;
  ATTEST_BUILT_AT?: string;
  ATTEST_RUN_URL?: string;
}
