import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from '@playwright/test'
import { test, expect } from './fixtures'

const main = path.join(__dirname, '..', 'out', 'main', 'index.js')

test('the window opens with the size and position it was closed with', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'postly-window-state-'))
  const launch = async () => {
    const app = await electron.launch({
      args: process.env.CI ? ['--no-sandbox', main] : [main],
      env: { ...process.env, ELECTRON_RENDERER_URL: `file://${path.join(__dirname, '..', 'out', 'renderer', 'index.html')}`, PLAYWRIGHT: '1', POSTLY_USER_DATA_DIR: userData },
    })
    await (await app.firstWindow()).waitForSelector('[data-testid="app-root"]', { timeout: 20_000 })
    return app
  }
  const wanted = { x: 40, y: 30, width: 1010, height: 655 }
  try {
    let app = await launch()
    await app.evaluate(({ BrowserWindow }, bounds) => { BrowserWindow.getAllWindows()[0].setBounds(bounds) }, wanted)
    await app.close()
    app = await launch()
    const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNormalBounds())
    await app.close()
    expect(bounds).toEqual(wanted)
  } finally { fs.rmSync(userData, { recursive: true, force: true }) }
})
