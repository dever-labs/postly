import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from '@playwright/test'
import { test, expect } from './fixtures'

test('a new app offers ways to start, and New request needs no collection first', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'postly-first-run-'))
  const main = path.join(__dirname, '..', 'out', 'main', 'index.js')
  const app = await electron.launch({
    args: process.env.CI ? ['--no-sandbox', main] : [main],
    env: { ...process.env, ELECTRON_RENDERER_URL: `file://${path.join(__dirname, '..', 'out', 'renderer', 'index.html')}`, PLAYWRIGHT: '1', POSTLY_USER_DATA_DIR: userData },
  })
  try {
    const window = await app.firstWindow()
    const start = window.getByTestId('no-request')
    await expect(start.getByRole('heading', { name: 'Start with your first request' })).toBeVisible({ timeout: 20_000 })
    await expect(window.getByRole('button', { name: 'Add collection to Local' })).toBeVisible()

    await start.getByRole('button', { name: /Paste cURL/ }).click()
    await expect(window.getByRole('dialog')).toBeVisible()
    await window.keyboard.press('Escape')
    await expect(window.getByRole('dialog')).toHaveCount(0)

    await start.getByRole('button', { name: /New request/ }).click()
    await expect(window.getByTestId('url-input')).toBeVisible()
    await expect(window.getByRole('treeitem', { name: /My requests/ }).first()).toBeVisible()
    await expect(window.getByRole('treeitem', { name: /New Request/ })).toBeVisible()

    // After a restart nothing is open, and there is something to choose from
    await window.reload()
    await expect(start).toContainText('Select a request in the sidebar')
    await window.keyboard.press('Control+n')
    await expect(window.getByRole('treeitem', { name: /New Request/ })).toHaveCount(2)
    await expect(window.getByRole('treeitem', { name: /My requests/ })).toHaveCount(1)
  } finally {
    await app.close()
    fs.rmSync(userData, { recursive: true, force: true })
  }
})
