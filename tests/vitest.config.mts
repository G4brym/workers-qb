import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.toml' },
      miniflare: {
        // The PostgreSQL tests are skipped without a database to connect to
        bindings: { PG_URL: process.env.PG_URL ?? '' },
      },
    }),
  ],
  test: {
    setupFiles: ['./setup.ts'],
    typecheck: {
      enabled: true,
    },
    // pg-cloudflare leaves a read pending when the client disconnects
    onUnhandledError: (error) => error.message !== 'This socket has been closed.',
  },
})
