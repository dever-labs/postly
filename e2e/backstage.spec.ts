import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import path from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { reloadApp } from './helpers'
import { ensureMocklyServer, type MocklyHttpMock, type MocklyServer } from '../src/main/services/__tests__/helpers/mockly-driver'

const MAIN = path.join(__dirname, '..', 'out', 'main', 'index.js')
const electronPath = require('electron') as unknown as string

const jwt = (payload: object) => `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.x`
const ACCESS_TOKEN = jwt({ sub: 'user:default/jane' })
const REFRESH_TOKEN = 'refresh-secret'
const API = `orders-api-${Date.now()}`

const SPEC = `
openapi: 3.0.0
info: { title: Orders, version: '1' }
servers: [{ url: https://orders.test }]
paths:
  /orders:
    get: { summary: List orders, responses: { '200': { description: ok } } }
`

/** Backstage's OAuth endpoints, and a catalog that only answers requests carrying the access token. */
function backstageMocks(base: string): MocklyHttpMock[] {
  const json = (body: unknown, status = 200) => ({ status, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const auth = { type: 'bearer' as const, token: ACCESS_TOKEN }
  const entities = '/api/catalog/entities'
  return [
    {
      id: 'metadata',
      request: { method: 'GET', path: '/.well-known/oauth-authorization-server' },
      response: json({
        issuer: base,
        authorization_endpoint: `${base}/api/auth/v1/authorize`,
        token_endpoint: `${base}/api/auth/v1/token`,
        revocation_endpoint: `${base}/api/auth/v1/revoke`,
        code_challenge_methods_supported: ['S256'],
      }),
    },
    { id: 'token', request: { method: 'POST', path: '/api/auth/v1/token' }, response: json({ access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN, token_type: 'Bearer', expires_in: 3600 }) },
    { id: 'revoke', request: { method: 'POST', path: '/api/auth/v1/revoke' }, response: { status: 200 } },
    {
      id: 'apis',
      request: { method: 'GET', path: entities, query: { filter: 'kind=API' }, auth },
      response: json([{ metadata: { name: API, namespace: 'default' }, spec: { type: 'openapi', definition: SPEC } }]),
    },
    { id: 'components', request: { method: 'GET', path: entities, query: { filter: 'kind=Component' }, auth }, response: json([]) },
    { id: 'denied', request: { method: 'GET', path: entities }, response: json({ error: 'unauthorized' }, 401) },
  ]
}

type Stubbed = typeof globalThis & { authorizeUrls: string[]; dialogs: string[]; dialogResponse: number }

/** Stands in for the system browser (approves at once, like a signed-in user) and for native dialogs. */
const stubDesktop = (app: ElectronApplication) => app.evaluate(({ shell, dialog }) => {
  const g = globalThis as Stubbed
  g.authorizeUrls = []
  g.dialogs = []
  g.dialogResponse = 0
  shell.openExternal = async (raw: string) => {
    g.authorizeUrls.push(raw)
    const url = new URL(raw)
    const callback = new URL(url.searchParams.get('redirect_uri') ?? '')
    callback.searchParams.set('code', 'the-code')
    callback.searchParams.set('state', url.searchParams.get('state') ?? '')
    await fetch(callback)
  }
  dialog.showMessageBox = (async (...args: unknown[]) => {
    g.dialogs.push((args.at(-1) as { message: string }).message)
    return { response: g.dialogResponse, checkboxChecked: false }
  }) as typeof dialog.showMessageBox
})

const dialogs = (app: ElectronApplication) => app.evaluate(() => (globalThis as Stubbed).dialogs)
const authorizeUrls = (app: ElectronApplication) => app.evaluate(() => (globalThis as Stubbed).authorizeUrls)
const deepLink = (base: string, name = API) => `postly://open?backstage=${encodeURIComponent(base)}&entity=${encodeURIComponent(`api:default/${name}`)}`

/** What the OS does for a postly:// link on Windows and Linux: starts Postly again with the link. */
async function launchWithLink(app: ElectronApplication, link: string): Promise<number | null> {
  const userData = await app.evaluate(() => process.env['POSTLY_USER_DATA_DIR'] ?? '')
  // Playwright starts the first instance without the sandbox too
  const second = spawn(electronPath, ['--no-sandbox', MAIN, link], { env: { ...process.env, PLAYWRIGHT: '1', POSTLY_USER_DATA_DIR: userData }, stdio: 'ignore' })
  const timer = setTimeout(() => second.kill('SIGKILL'), 15_000)
  try {
    return await new Promise((resolve, reject) => { second.once('exit', resolve); second.once('error', reject) })
  } finally {
    clearTimeout(timer)
  }
}

const backstageSources = async (window: Page) => {
  const { data } = await window.evaluate(() => window.api.integrations.list()) as { data: Array<Record<string, unknown>> }
  return data.filter((row) => row.type === 'backstage')
}

// One story in order: each test continues with the source the previous one left.
test.describe.serial('Backstage source', () => {
  let backstage: MocklyServer
  let base = ''
  const formOf = async (mockId: string) => (await backstage.getCalls(mockId)).calls.map((call) => new URLSearchParams(call.body ?? ''))

  test.beforeAll(async ({ window, electronApp }) => {
    backstage = await ensureMocklyServer()
    base = `http://127.0.0.1:${new URL(backstage.httpBase).port}`
    for (const mock of backstageMocks(base)) await backstage.addMock(mock)
    await stubDesktop(electronApp)
    await window.evaluate(() => window.api.proxy.set({ mode: 'none', url: '', username: '', password: '', bypass: '' }))
    await window.getByTestId('tab-apis').click()
  })

  test.afterAll(async ({ window }) => {
    for (const source of await backstageSources(window)) await window.evaluate((id) => window.api.integrations.delete({ id }), source.id as string)
    await window.evaluate(() => window.api.proxy.set({ mode: 'system', url: '', username: '', password: '', bypass: '' }))
    await backstage?.stop()
  })

  async function connectThroughSetupPage(window: Page) {
    await window.getByText('Connect a source').click()
    await window.getByText('Backstage software catalog').click()
    await window.getByLabel('Base URL').fill(base)
    await window.getByRole('button', { name: 'OAuth', exact: true }).click()
    await window.getByRole('button', { name: 'Connect', exact: true }).click()
  }

  test('a failed sign-in shows the error and leaves no source behind', async ({ window }) => {
    await backstage.patchMock('metadata', { status: 404 })
    await connectThroughSetupPage(window)
    await expect(window.getByText(/does not advertise an OAuth authorization server/)).toBeVisible()
    await expect.poll(() => backstageSources(window)).toEqual([])
    await backstage.patchMock('metadata', { status: 200 })
    await window.getByRole('button', { name: 'Back', exact: true }).click()
  })

  test('says so when sign-in works but the catalog cannot be read', async ({ window, electronApp }) => {
    await backstage.patchMock('apis', { status: 500 })
    await connectThroughSetupPage(window)
    await expect(window.getByText('Connected as jane')).toBeVisible()
    await expect(window.getByText(/Catalog sync failed: .*500/)).toBeVisible()

    // start over for the tests below
    await backstage.patchMock('apis', { status: 200 })
    const [source] = await backstageSources(window)
    await window.evaluate((id) => window.api.integrations.delete({ id }), source.id as string)
    await reloadApp(window)
    await backstage.clearAllCalls()
    await electronApp.evaluate(() => { (globalThis as Stubbed).authorizeUrls = [] })
  })

  test('signs in with OAuth and imports the catalog', async ({ window, electronApp }) => {
    await connectThroughSetupPage(window)
    await expect(window.getByText('Connected as jane')).toBeVisible()
    await expect(window.getByText(API, { exact: true }).first()).toBeVisible()

    // the code is exchanged with the verifier that matches the challenge the browser was sent with
    const [authorize] = (await authorizeUrls(electronApp)).map((url) => new URL(url).searchParams)
    const [exchange] = await formOf('token')
    expect(exchange.get('code')).toBe('the-code')
    expect(createHash('sha256').update(exchange.get('code_verifier') ?? '').digest('base64url')).toBe(authorize.get('code_challenge'))

    const sources = await backstageSources(window)
    expect(sources).toHaveLength(1)
    expect(sources[0].status).toBe('connected')
    expect(JSON.stringify(sources)).not.toContain(REFRESH_TOKEN)
    expect(JSON.stringify(sources)).not.toContain(ACCESS_TOKEN)
  })

  test('a postly:// link is handed to the running app and opens the collection', async ({ window, electronApp }) => {
    expect(await launchWithLink(electronApp, deepLink(base))).toBe(0)
    await expect(window.getByTestId('collection-name-input')).toHaveValue(API)
    expect(await dialogs(electronApp)).toEqual([])
    expect(electronApp.windows()).toHaveLength(1)
  })

  test('a link to an unknown Backstage asks first, and adds nothing when cancelled', async ({ window, electronApp }) => {
    await electronApp.evaluate(() => { (globalThis as Stubbed).dialogResponse = 1 })
    await launchWithLink(electronApp, deepLink('https://unknown.example.test'))
    await expect.poll(() => dialogs(electronApp)).toEqual(['Add https://unknown.example.test to Postly?'])
    expect(await backstageSources(window)).toHaveLength(1)
  })

  test('changing the URL signs out of the old server first', async ({ window }) => {
    const [source] = await backstageSources(window)
    const exchanges = (await formOf('token')).length
    await window.getByRole('button', { name: `Edit ${String(source.name)}` }).click()
    await window.getByLabel('Base URL').fill('http://127.0.0.1:9')
    await window.getByRole('button', { name: 'Save', exact: true }).click()

    await expect.poll(async () => (await formOf('revoke')).map((form) => form.get('token'))).toEqual([REFRESH_TOKEN])
    await expect.poll(async () => (await backstageSources(window))[0]).toMatchObject({ base_url: 'http://127.0.0.1:9', status: 'disconnected', has_token: false })
    expect(await formOf('token')).toHaveLength(exchanges)
  })

  test('signing out revokes the session', async ({ window }) => {
    const [source] = await backstageSources(window)
    await window.getByRole('button', { name: `Edit ${String(source.name)}` }).click()
    await window.getByLabel('Base URL').fill(base)
    await window.getByRole('button', { name: 'Save & Reconnect' }).click()
    await expect(window.getByText('Connected as')).toBeVisible()

    await window.getByRole('button', { name: 'Sign out' }).click()
    await expect(window.getByText('Connected as')).toHaveCount(0)
    await expect.poll(async () => (await formOf('revoke')).length).toBe(2)
    expect((await backstageSources(window))[0]).toMatchObject({ status: 'disconnected', has_token: false })
  })
})
