import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers = vi.hoisted(() => ({} as Record<string, () => unknown>))
vi.mock('electron', () => ({
  app: { setAsDefaultProtocolClient: vi.fn() },
  dialog: { showMessageBox: vi.fn() },
  ipcMain: { handle: vi.fn((ch: string, fn: () => unknown) => { handlers[ch] = fn }) },
}))
vi.mock('axios', () => ({ default: { get: vi.fn() } }))
vi.mock('../database', () => ({ queryAll: vi.fn(), queryOne: vi.fn() }))
vi.mock('../ipc/integrations', () => ({ createIntegration: vi.fn(), connectIntegration: vi.fn() }))
vi.mock('../services/backstage-entity', () => ({ findEntityCollection: vi.fn() }))
vi.mock('../services/backstage-session', () => ({ withBackstageAccessToken: vi.fn() }))

import { dialog } from 'electron'
import axios from 'axios'
import https from 'https'
import { queryAll, queryOne } from '../database'
import { createIntegration, connectIntegration } from '../ipc/integrations'
import { findEntityCollection } from '../services/backstage-entity'
import { withBackstageAccessToken } from '../services/backstage-session'
import { handleDeepLink, queueDeepLink, registerDeepLinkHandlers } from '../deep-links'

const send = vi.fn()
const win = { isDestroyed: () => false, isMinimized: () => false, restore: vi.fn(), show: vi.fn(), focus: vi.fn(), webContents: { send } }
const LINK = 'postly://open?backstage=https%3A%2F%2Fhub.dever.dk&entity=api%3Amockly%2Fmockly-management-api'
const SOURCE = { id: 's1', base_url: 'https://hub.dever.dk/', client_id: 'oauth', token: 't', status: 'connected', ssl_verification: 'enabled' }

beforeEach(() => {
  vi.clearAllMocks()
  registerDeepLinkHandlers(() => win as never)
  vi.mocked(dialog.showMessageBox).mockResolvedValue({ response: 0, checkboxChecked: false })
})

describe('handleDeepLink', () => {
  it('refuses invalid links without touching sources', async () => {
    await handleDeepLink('postly://open?backstage=file:///etc/passwd&entity=api:default/x')
    expect(dialog.showMessageBox).toHaveBeenCalledWith(win, expect.objectContaining({ message: 'This Postly link is not valid' }))
    expect(queryAll).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('opens the collection of an existing source', async () => {
    vi.mocked(queryAll).mockReturnValue([SOURCE])
    vi.mocked(findEntityCollection).mockResolvedValueOnce('col-1')
    await handleDeepLink(LINK)
    expect(win.focus).toHaveBeenCalled()
    expect(findEntityCollection).toHaveBeenCalledWith('s1', { kind: 'api', namespace: 'mockly', name: 'mockly-management-api' }, expect.any(Function))
    expect(send).toHaveBeenCalledWith('postly:deep-link:open', { collectionId: 'col-1' })
    expect(createIntegration).not.toHaveBeenCalled()
    expect(dialog.showMessageBox).not.toHaveBeenCalled()
  })

  it('re-syncs once when the entity is not in the last sync', async () => {
    vi.mocked(queryAll).mockReturnValue([SOURCE])
    vi.mocked(findEntityCollection).mockResolvedValueOnce(null).mockResolvedValueOnce('col-2')
    vi.mocked(connectIntegration).mockResolvedValueOnce({ data: {} })
    await handleDeepLink(LINK)
    expect(connectIntegration).toHaveBeenCalledWith({ id: 's1' })
    expect(send).toHaveBeenLastCalledWith('postly:deep-link:open', { collectionId: 'col-2' })
  })

  it('asks before adding an unknown Backstage, and does nothing when cancelled', async () => {
    vi.mocked(queryAll).mockReturnValue([])
    vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({ response: 1, checkboxChecked: false })
    await handleDeepLink(LINK)
    expect(dialog.showMessageBox).toHaveBeenCalledWith(win, expect.objectContaining({ title: 'Add Backstage source?' }))
    expect(createIntegration).not.toHaveBeenCalled()
    expect(connectIntegration).not.toHaveBeenCalled()
  })

  it('adds an OAuth source, signs in and opens the collection when confirmed', async () => {
    vi.mocked(queryAll).mockReturnValueOnce([]).mockReturnValue([{ ...SOURCE, id: 'new' }])
    vi.mocked(createIntegration).mockResolvedValueOnce({ data: { id: 'new' } })
    vi.mocked(connectIntegration).mockResolvedValueOnce({ data: {} })
    vi.mocked(findEntityCollection).mockResolvedValueOnce('col-3')
    await handleDeepLink(LINK)
    expect(createIntegration).toHaveBeenCalledWith({ type: 'backstage', name: 'hub.dever.dk', baseUrl: 'https://hub.dever.dk', clientId: 'oauth' })
    expect(connectIntegration).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenLastCalledWith('postly:deep-link:open', { collectionId: 'col-3' })
  })

  it('reports when the entity cannot be found', async () => {
    vi.mocked(queryAll).mockReturnValue([SOURCE])
    vi.mocked(findEntityCollection).mockResolvedValue(null)
    vi.mocked(connectIntegration).mockResolvedValueOnce({ data: {} })
    await handleDeepLink(LINK)
    expect(dialog.showMessageBox).toHaveBeenCalledWith(win, expect.objectContaining({ message: 'api:mockly/mockly-management-api was not found' }))
  })
})

describe('handleDeepLink when something fails', () => {
  const problem = (message: string, detail: string) =>
    expect(dialog.showMessageBox).toHaveBeenLastCalledWith(win, expect.objectContaining({ type: 'warning', message, detail: expect.stringContaining(detail) }))

  it('stops when the source cannot be added', async () => {
    vi.mocked(queryAll).mockReturnValue([])
    vi.mocked(createIntegration).mockResolvedValueOnce({ error: 'disk full' })
    await handleDeepLink(LINK)
    problem('Could not add the Backstage source', 'disk full')
    expect(connectIntegration).not.toHaveBeenCalled()
  })

  it('reports a failed sign-in for a new source, and still shows the source', async () => {
    vi.mocked(queryAll).mockReturnValue([])
    vi.mocked(createIntegration).mockResolvedValueOnce({ data: { id: 'new' } })
    vi.mocked(connectIntegration).mockResolvedValueOnce({ error: 'Sign-in timed out' })
    await handleDeepLink(LINK)
    problem('Could not connect to https://hub.dever.dk', 'Sign-in timed out')
    expect(send).toHaveBeenLastCalledWith('postly:deep-link:open', {})
    expect(findEntityCollection).not.toHaveBeenCalled()
  })

  it('signs in to a disconnected source first, and stops if that fails', async () => {
    vi.mocked(queryAll).mockReturnValue([{ ...SOURCE, status: 'disconnected' }])
    vi.mocked(connectIntegration).mockResolvedValueOnce({ error: 'denied' })
    await handleDeepLink(LINK)
    problem('Could not connect to https://hub.dever.dk', 'denied')
    expect(findEntityCollection).not.toHaveBeenCalled()
  })

  it('signs in again and retries when the session expired', async () => {
    vi.mocked(queryAll).mockReturnValue([SOURCE])
    vi.mocked(findEntityCollection).mockRejectedValueOnce(new Error('session expired')).mockResolvedValueOnce('col-4')
    vi.mocked(connectIntegration).mockResolvedValueOnce({ data: {} })
    await handleDeepLink(LINK)
    expect(connectIntegration).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenLastCalledWith('postly:deep-link:open', { collectionId: 'col-4' })
    expect(dialog.showMessageBox).not.toHaveBeenCalled()
  })

  it('reports the lookup error when signing in again does not help', async () => {
    vi.mocked(queryAll).mockReturnValue([SOURCE])
    vi.mocked(findEntityCollection).mockRejectedValueOnce(new Error('expired')).mockRejectedValueOnce(new Error('catalog down'))
    vi.mocked(connectIntegration).mockResolvedValueOnce({ data: {} })
    await handleDeepLink(LINK)
    problem('Could not look up api:mockly/mockly-management-api', 'catalog down')
  })

  it('does not open a sign-in for sources that do not use OAuth', async () => {
    vi.mocked(queryAll).mockReturnValue([{ ...SOURCE, client_id: 'token' }])
    vi.mocked(findEntityCollection).mockRejectedValueOnce(new Error('forbidden'))
    await handleDeepLink(LINK)
    expect(connectIntegration).not.toHaveBeenCalled()
    problem('Could not look up api:mockly/mockly-management-api', 'forbidden')
  })
})

describe('catalog lookup', () => {
  /** Runs a link and returns what the entity fetcher resolved to. */
  async function lookup(source: typeof SOURCE) {
    let result: unknown
    vi.mocked(queryAll).mockReturnValue([source])
    vi.mocked(queryOne).mockReturnValue(source)
    vi.mocked(findEntityCollection).mockImplementationOnce(async (_id, ref, fetchEntity) => { result = await fetchEntity(ref); return 'col-1' })
    await handleDeepLink(LINK)
    return result
  }
  const request = () => vi.mocked(axios.get).mock.calls[0]

  it('uses a fresh OAuth token and only contacts the source itself', async () => {
    vi.mocked(withBackstageAccessToken).mockImplementationOnce((_id, fn) => fn('fresh'))
    vi.mocked(axios.get).mockResolvedValueOnce({ status: 200, data: { kind: 'API' } })
    expect(await lookup(SOURCE)).toEqual({ kind: 'API' })
    expect(request()[0]).toBe('https://hub.dever.dk/api/catalog/entities/by-name/api/mockly/mockly-management-api')
    expect(request()[1]).toMatchObject({ headers: { Authorization: 'Bearer fresh' }, httpsAgent: undefined })
  })

  it('treats 404 as not found, and other statuses as errors', async () => {
    vi.mocked(axios.get).mockResolvedValueOnce({ status: 404, data: 'x' })
    expect(await lookup({ ...SOURCE, client_id: 'token' })).toBeNull()
    const { validateStatus } = request()[1] as { validateStatus: (status: number) => boolean }
    expect([200, 404, 401, 500].map(validateStatus)).toEqual([true, true, false, false])
  })

  it('sends no Authorization header without a token, and honours Skip SSL verification', async () => {
    vi.mocked(axios.get).mockResolvedValueOnce({ status: 200, data: {} })
    await lookup({ ...SOURCE, client_id: 'guest', token: '', ssl_verification: 'disabled' })
    const config = request()[1] as { headers: Record<string, string>; httpsAgent: https.Agent }
    expect(config.headers).not.toHaveProperty('Authorization')
    expect(config.httpsAgent.options.rejectUnauthorized).toBe(false)
  })
})

describe('postly:deep-link:ready', () => {
  it('holds links until the renderer is ready, then handles them in order', async () => {
    vi.mocked(queryAll).mockReturnValue([SOURCE])
    vi.mocked(findEntityCollection).mockResolvedValueOnce('first').mockResolvedValueOnce('second')
    queueDeepLink(undefined)
    queueDeepLink(LINK)
    queueDeepLink(LINK)
    await new Promise((resolve) => setImmediate(resolve))
    expect(send).not.toHaveBeenCalled()

    handlers['postly:deep-link:ready']()
    await vi.waitFor(() => expect(send.mock.calls.map(([, payload]) => payload)).toEqual([{ collectionId: 'first' }, { collectionId: 'second' }]))
  })

  it('is registered for the renderer', () => {
    expect(handlers['postly:deep-link:ready']()).toEqual({ data: true })
  })
})
