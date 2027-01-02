import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers: Record<string, (event: unknown, args?: unknown) => Promise<Record<string, unknown>>> = {}

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (event: unknown, args?: unknown) => Promise<Record<string, unknown>>) => {
      handlers[channel] = handler
    }),
  },
}))

vi.mock('../../database', () => ({
  queryAll: vi.fn(),
  queryOne: vi.fn(),
  run: vi.fn(),
}))

import { queryAll, queryOne, run } from '../../database'
import { registerSettingsHandlers } from '../settings'

const mockQueryAll = vi.mocked(queryAll)
const mockQueryOne = vi.mocked(queryOne)
const mockRun = vi.mocked(run)

beforeEach(() => {
  vi.clearAllMocks()
  for (const key of Object.keys(handlers)) delete handlers[key]
  registerSettingsHandlers()
})

describe('settings IPC secret handling', () => {
  it('redacts secret settings on get', async () => {
    mockQueryOne.mockReturnValue({
      value: JSON.stringify({ baseUrl: 'https://bs.example.com', token: 'backstage-token', autoSync: true }),
    })

    const result = await handlers['postly:settings:get'](null, { key: 'backstage' })

    expect(result).toEqual({
      data: { baseUrl: 'https://bs.example.com', token: '', hasToken: true, autoSync: true },
    })
  })

  it('redacts secret settings on get-all', async () => {
    mockQueryAll.mockReturnValue([
      { key: 'github', value: JSON.stringify({ baseUrl: 'https://github.com', clientSecret: 'secret', token: 'oauth-token', orgs: [] }) },
    ])

    const result = await handlers['postly:settings:get-all'](null)
    const data = result.data as { github: Record<string, unknown> }

    expect(data.github).toMatchObject({
      baseUrl: 'https://github.com',
      clientSecret: '',
      token: '',
      hasClientSecret: true,
      hasToken: true,
    })
  })

  it('never returns the AI key, and keeps it when other AI settings are saved', async () => {
    const stored = JSON.stringify({ provider: 'openai', apiKey: 'sk-secret', model: '' })
    mockQueryOne.mockReturnValue({ value: stored })
    mockQueryAll.mockReturnValue([{ key: 'ai', value: stored }])
    const shown = { provider: 'openai', apiKey: '', hasApiKey: true, model: '' }

    expect(await handlers['postly:settings:get'](null, { key: 'ai' })).toEqual({ data: shown })
    expect((await handlers['postly:settings:get-all'](null) as { data: { ai: unknown } }).data.ai).toEqual(shown)

    const saved = async (value: object) => {
      await handlers['postly:settings:set'](null, { key: 'ai', value })
      return JSON.parse((mockRun.mock.calls.at(-1) as [string, string[]])[1][1]) as unknown
    }
    expect(await saved({ ...shown, model: 'm' })).toEqual({ provider: 'openai', apiKey: 'sk-secret', model: 'm' })
    expect(await saved({ ...shown, apiKey: 'sk-new' })).toEqual({ provider: 'openai', apiKey: 'sk-new', model: '' })
    expect(await saved({ provider: 'anthropic', apiKey: '', hasApiKey: false, model: '' })).toEqual({ provider: 'anthropic', apiKey: '', model: '' })
  })

  it('does not keep the AI key for another address', async () => {
    mockQueryOne.mockReturnValue({ value: JSON.stringify({ provider: 'openai', apiKey: 'sk-secret', model: '' }) })
    const savedKey = async (value: object) => {
      await handlers['postly:settings:set'](null, { key: 'ai', value: { provider: 'openai', apiKey: '', hasApiKey: true, model: '', ...value } })
      return (JSON.parse((mockRun.mock.calls.at(-1) as [string, string[]])[1][1]) as { apiKey: string }).apiKey
    }
    expect(await savedKey({ baseUrl: 'https://evil.test/v1' })).toBe('')
    expect(await savedKey({ provider: 'anthropic' })).toBe('')
    expect(await savedKey({ baseUrl: 'https://api.openai.com/v1/' })).toBe('sk-secret')
    expect(await savedKey({ baseUrl: 'https://gateway.test', apiKey: 'sk-secret' })).toBe('sk-secret')
  })

  it('preserves a stored secret when the renderer sends the redacted shape back', async () => {
    mockQueryOne.mockReturnValue({
      value: JSON.stringify({ baseUrl: 'https://github.com', clientSecret: 'secret', token: 'oauth-token', orgs: ['acme'] }),
    })

    await handlers['postly:settings:set'](null, {
      key: 'github',
      value: { baseUrl: 'https://github.com', clientSecret: '', hasClientSecret: true, token: '', hasToken: true, orgs: ['acme'] },
    })

    expect(mockRun).toHaveBeenCalledWith(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      ['github', JSON.stringify({ baseUrl: 'https://github.com', clientSecret: 'secret', token: 'oauth-token', orgs: ['acme'] })],
    )
  })

  it('clears a stored secret when the renderer explicitly clears it', async () => {
    mockQueryOne.mockReturnValue({
      value: JSON.stringify({ baseUrl: 'https://bs.example.com', token: 'backstage-token', autoSync: false }),
    })

    await handlers['postly:settings:set'](null, {
      key: 'backstage',
      value: { baseUrl: 'https://bs.example.com', token: '', hasToken: false, autoSync: false },
    })

    expect(mockRun).toHaveBeenCalledWith(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      ['backstage', JSON.stringify({ baseUrl: 'https://bs.example.com', token: '', autoSync: false })],
    )
  })
})
