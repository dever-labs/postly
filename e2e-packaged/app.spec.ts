// Starts the packaged app. The other E2E tests run unpackaged, so they cannot notice problems with
// fuses, the asar archive, the CSP on file:// or files missing from the package.
// Needs `npm run build && npx electron-builder --dir` first.
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { chromium, expect, test, type Browser, type Page } from '@playwright/test'

const DIST = path.join(__dirname, '..', 'dist')

function packagedBinary(): string {
  // e.g. linux-unpacked, win-arm64-unpacked, mac-arm64; x64 has no suffix
  const arch = process.arch === 'x64' ? '' : `-${process.arch}`
  const dir = { win32: `win${arch}-unpacked`, darwin: `mac${arch}` }[process.platform as string] ?? `linux${arch}-unpacked`
  if (!fs.existsSync(path.join(DIST, dir))) throw new Error('No packaged app for this machine in dist/. Run `npx electron-builder --dir` first.')
  const binary = { win32: 'Postly.exe', darwin: 'Postly.app/Contents/MacOS/Postly' }[process.platform as string] ?? 'postly'
  return path.join(DIST, dir, binary)
}

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'postly-packaged-'))
const env = { ...process.env, POSTLY_USER_DATA_DIR: userData }
const flags = process.platform === 'linux' ? ['--no-sandbox'] : []

interface App { child: ChildProcess; browser: Browser; page: Page; problems: string[] }
let app: App | undefined

// The fuses block Node's inspector, so Playwright's Electron launcher cannot attach. Chromium's
// debugging port still works; Postly picks a free one and writes it to DevToolsActivePort.
async function start(): Promise<App> {
  const portFile = path.join(userData, 'DevToolsActivePort')
  fs.rmSync(portFile, { force: true })
  const child = spawn(packagedBinary(), [...flags, '--remote-debugging-port=0'], { env, stdio: 'ignore' })
  await expect.poll(() => fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').includes('\n'), { timeout: 30_000 }).toBe(true)
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${fs.readFileSync(portFile, 'utf8').split('\n')[0]}`)
  await expect.poll(() => browser.contexts()[0].pages().length, { timeout: 15_000 }).toBeGreaterThan(0)
  const page = browser.contexts()[0].pages()[0]
  const problems: string[] = []
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()) })
  page.on('pageerror', (error) => problems.push(error.message))
  app = { child, browser, page, problems }
  await expect(page.getByTestId('app-root')).toBeVisible({ timeout: 20_000 })
  return app
}

async function stop(): Promise<void> {
  if (!app) return
  const { child, browser } = app
  app = undefined
  const exited = child.exitCode !== null ? Promise.resolve() : new Promise((resolve) => child.once('exit', resolve))
  await browser.close().catch(() => {})
  child.kill()
  await exited
}

test.describe.serial('Packaged app', () => {
  let server: http.Server
  let url = ''

  test.beforeAll(async () => {
    server = http.createServer((_req, res) => {
      res.setHeader('Content-Type', 'application/json')
      res.end('{"answer":42}')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  })

  test.afterAll(async () => {
    await stop()
    server.close()
    fs.rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  test('opens its window, sends a request and shows the response', async () => {
    const { page, problems } = await start()
    await page.evaluate(async (requestUrl) => {
      await window.api.proxy.set({ mode: 'none', url: '', username: '', password: '', bypass: '' })
      const collection = await window.api.collections.create({ name: 'Packaged' }) as { data: { id: string } }
      const request = await window.api.requests.create({ folderId: collection.data.id, name: 'Smoke request' }) as { data: { id: string } }
      await window.api.requests.update({ id: request.data.id, url: requestUrl })
    }, url)
    await page.reload()
    await page.getByText('Packaged', { exact: true }).first().click()
    await page.getByText('Smoke request', { exact: true }).first().click()
    await page.getByTestId('url-input').press('Enter')
    await expect(page.getByTestId('response-status')).toContainText('200')
    // the response editor and its worker are loaded from inside the asar archive
    await expect(page.locator('.monaco-editor').first()).toContainText('42')
    expect(problems).toEqual([])
  })

  test('has a menu on macOS only, where copy and paste need it', async () => {
    const roles = await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map((i) => i.role?.toLowerCase()) ?? null)
    expect(roles).toEqual(process.platform === 'darwin' ? ['appmenu', 'editmenu', 'windowmenu'] : null)
  })

  test('exits a second launch with a postly:// link and keeps the first window', async () => {
    test.skip(process.platform === 'darwin', 'macOS delivers links as an event, not as a second launch')
    const second = spawn(packagedBinary(), [...flags, 'postly://not-a-valid-link'], { env, stdio: 'ignore' })
    expect(await new Promise((resolve) => second.once('exit', resolve))).toBe(0)
    await expect(app!.page.getByTestId('app-root')).toBeVisible()
  })

  // stop() kills the app, abruptly on Windows. This soon after the very first start, that used to lose
  // the key of the encrypted database there. On macOS it covers access to the app's own keychain entry.
  test('still has the data after being killed and started again', async () => {
    await stop()
    const { page, problems } = await start()
    await expect(page.getByText('Packaged', { exact: true }).first()).toBeVisible()
    expect(problems).toEqual([])
  })
})
