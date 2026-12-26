import { bindings, defineConfig, triggers } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'sutra-pavilion',
    entrypoint: './src/index.ts',
    compatibilityDate: '2026-10-25',
    compatibilityFlags: ['nodejs_compat'],

    observability: {
      logs: {
        enabled: true,
        invocationLogs: false,
      },
    },

    assets: {
      runWorkerFirst: ['/api/*', '/card/*', '/.well-known/*'],
      notFoundHandling: 'single-page-application',
    },

    domains: ['sutra.ntnl.io'],

    triggers: [triggers.scheduled({ schedule: '0 */6 * * *' })],

    env: {
      DB: bindings.d1({
        id: '77c15f06-78df-45a0-bfa2-9381c17dbf09',
        name: 'sutra-pavilion',
      }),
      ASSETS: bindings.assets(),

      PUBLIC_ORIGIN: bindings.text('https://sutra.ntnl.io'),
      NORM_BASE_URL: bindings.text('https://norm.ntnl.io'),
      NORM_MODEL: bindings.text('gpt-5.6-luna'),

      // Reproducible build attestation injected at CI release time.
      ATTEST_COMMIT: bindings.text(process.env.ATTEST_COMMIT?.trim() || ''),
      ATTEST_SOURCE_SHA256: bindings.text(process.env.ATTEST_SOURCE_SHA256?.trim() || ''),
      ATTEST_ASSETS_SHA256: bindings.text(process.env.ATTEST_ASSETS_SHA256?.trim() || ''),
      ATTEST_BUILT_AT: bindings.text(process.env.ATTEST_BUILT_AT?.trim() || ''),
      ATTEST_RUN_URL: bindings.text(process.env.ATTEST_RUN_URL?.trim() || ''),
    },
  },
});
