import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers: Record<string, (event: unknown, args: unknown) => Promise<unknown> | unknown> = {}

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (event: unknown, args: unknown) => Promise<unknown> | unknown) => {
      handlers[channel] = handler
    }),
  },
}))

vi.mock('../database', () => ({
  queryOne: vi.fn(),
  queryAll: vi.fn(),
}))

vi.mock('../services/http-executor', () => ({
  executeRequest: vi.fn(),
}))

vi.mock('../services/file-access', () => ({
  collectLocalFilePaths: vi.fn(() => []),
  confirmLocalFileReads: vi.fn(async () => true),
}))

vi.mock('../services/extract-apply', () => ({
  applyExtraction: vi.fn(),
  guardedRegex: vi.fn(),
}))

vi.mock('../services/history', () => ({
  recordHistory: vi.fn(),
}))

vi.mock('../services/oauth', () => ({
  getValidTokenForConfig: vi.fn(),
  authorizeInline: vi.fn(),
}))

import { queryOne, queryAll } from '../database'
import { executeRequest } from '../services/http-executor'
import { registerHttpHandlers } from './http'

const mockQueryOne = vi.mocked(queryOne)
const mockQueryAll = vi.mocked(queryAll)
const mockExecuteRequest = vi.mocked(executeRequest)

function makeRequest(requestId: string) {
  return {
    requestId,
    method: 'GET',
    url: `https://api.example.test/${requestId}`,
    headers: {},
    bodyType: 'none',
    authType: 'none',
    authConfig: {},
  }
}

function makeSender(id: number) {
  return {
    id,
    isDestroyed: () => false,
    send: vi.fn(),
  }
}

describe('http IPC integration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockQueryOne.mockReturnValue(null)
    mockQueryAll.mockReturnValue([])
    registerHttpHandlers()
  })

  it('cancels only the targeted slow request and lets the other finish', async () => {
    const sender = makeSender(42)
    let releaseSecond: (() => void) | undefined

    mockExecuteRequest.mockImplementation(async (request, options) => {
      const requestId = (request as { requestId?: string }).requestId
      if (requestId === 'req-1') {
        await new Promise<void>((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })
      }
      await new Promise<void>((resolve) => {
        releaseSecond = () => resolve()
      })
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        body: requestId ?? '',
        duration: 25,
        size: 4,
      }
    })

    const first = Promise.resolve(handlers['postly:http:execute']({ sender }, makeRequest('req-1'))) as Promise<{ error?: string }>
    const second = Promise.resolve(handlers['postly:http:execute']({ sender }, makeRequest('req-2'))) as Promise<{ data?: { body: string } }>

    await vi.waitFor(() => expect(mockExecuteRequest).toHaveBeenCalledTimes(2))
    await Promise.resolve(handlers['postly:http:cancel']({ sender }, { requestId: 'req-1' }))

    const firstResult = await first
    expect(firstResult.error).toContain('aborted')

    releaseSecond?.()
    const secondResult = await second
    expect(secondResult.data?.body).toBe('req-2')
  })

  describe('GraphQL variables', () => {
    const graphql = (variables: string) => ({ ...makeRequest('gql'), bodyType: 'raw-json', body: '{}', graphql: { query: '{ me(name: "{{NAME}}") }', variables } })
    const env = (values: Record<string, string>) => {
      mockQueryOne.mockImplementation((sql: string) => (sql.includes('FROM environments') ? { id: 'e', name: 'Dev' } : null))
      mockQueryAll.mockImplementation((sql: string) => (sql.includes('env_vars') ? Object.entries(values).map(([key, value]) => ({ key, value })) : []))
    }

    it('are filled in before they are checked, and values are escaped in the query', async () => {
      env({ ID: '7', NAME: 'a"b' })
      mockExecuteRequest.mockResolvedValue({ status: 200, statusText: 'OK', headers: {}, body: '{}', duration: 1, size: 2 })
      await handlers['postly:http:execute']({ sender: makeSender(1) }, graphql('{"id": {{ID}}}'))
      expect(JSON.parse(mockExecuteRequest.mock.calls[0][0].body as string)).toEqual({ query: '{ me(name: "a"b") }', variables: { id: 7 } })
    })

    it('stop the request when they are not valid', async () => {
      env({})
      const result = await handlers['postly:http:execute']({ sender: makeSender(1) }, graphql('{"id": 1,}')) as { error?: string }
      expect(result.error).toMatch(/GraphQL variables are not valid JSON/)
      expect(mockExecuteRequest).not.toHaveBeenCalled()
    })
  })
  it('fills in path parameters encoded, with variables, and reports those without a value', async () => {
    mockQueryOne.mockImplementation((sql: string) => (sql.includes('FROM environments') ? { id: 'e', name: 'Dev' } : null))
    mockQueryAll.mockImplementation((sql: string) => (sql.includes('env_vars') ? [{ key: 'USER', value: 'a/b' }, { key: 'base', value: 'https://h' }] : []))
    mockExecuteRequest.mockResolvedValue({ status: 200, statusText: 'OK', headers: {}, body: '', duration: 1, size: 0 })
    const result = await handlers['postly:http:execute']({ sender: makeSender(1) }, {
      ...makeRequest('path'), url: '{{base}}/users/:id/:part', pathParams: { id: '{{USER}}', part: '' },
    }) as { data: { logs: { level: string; message: string }[] } }
    expect(mockExecuteRequest.mock.calls[0][0].url).toBe('https://h/users/a%2Fb/:part')
    expect(result.data.logs).toContainEqual(expect.objectContaining({ level: 'warn', message: 'Path parameters without a value were sent as written: :part' }))
  })
})
