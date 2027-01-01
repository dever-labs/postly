import { defineConfig } from '@playwright/test'

// Runs against the app electron-builder puts in dist/ (see e2e-packaged/app.spec.ts).
export default defineConfig({
  testDir: './e2e-packaged',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  workers: 1,
})
