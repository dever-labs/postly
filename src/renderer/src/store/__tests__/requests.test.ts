import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'

const mockHttpExecute = vi.fn()
const mockHttpCancel = vi.fn()
let streamListeners: Array<(m: unknown) => void> = []
const mockOnStream = vi.fn((cb: (m: unknown) => void) => {
  streamListeners.push(cb)
  return () => {
    streamListeners = streamListeners.filter((listener) => listener !== cb)
  }
})
const mockDraftsGet = vi.fn()
const mockDraftsUpsert = vi.fn()
const mockDraftsDelete = vi.fn()
const mockHistoryList = vi.fn()
const mockRequestsGet = vi.fn()
const mockRequestsUpdate = vi.fn()

vi.stubGlobal('window', {
  api: {
    http: { execute: mockHttpExecute, cancel: mockHttpCancel, onStream: mockOnStream },
    history: { list: mockHistoryList },
    drafts: { request: { get: mockDraftsGet, upsert: mockDraftsUpsert, delete: mockDraftsDelete } },
    requests: { get: mockRequestsGet, update: mockRequestsUpdate },
  },
})

vi.mock('../collections', () => ({
  useCollectionsStore: {
    getState: () => ({ syncRequest: vi.fn(), folders: [], collections: [], markDirty: vi.fn(), requests: [] }),
  },
}))

const askToConfirm = vi.fn()
vi.mock('../ui', () => ({ useUIStore: { getState: () => ({ askToConfirm }) } }))

import { useEnvironmentsStore } from '../environments'
import { clearKeptResponses, useRequestsStore } from '../requests'
import type { Request } from '@/types'

function emitStream(message: object, requestId = 'req-1'): void {
  for (const listener of [...streamListeners]) listener({ requestId, ...message })
}

function makeRequest(overrides: Partial<Request> = {}): Request {
  return {
    id: 'req-1',
    name: 'Test Request',
    method: 'GET',
    url: 'https://example.com',
    headers: [],
    params: [],
    bodyType: 'none',
    bodyContent: '',
    authType: 'none',
    authConfig: {},
    protocol: 'http',
    protocolConfig: {},
    sslVerification: 'inherit',
    isDirty: false,
    folderId: 'folder-1',
    sortOrder: 0,
    ...overrides,
  }
}

function makeResponse() {
  return { status: 200, statusText: 'OK', headers: {}, body: '{}', duration: 50, size: 2 }
}

beforeEach(() => {
  clearKeptResponses()
  vi.clearAllMocks()
  vi.useRealTimers()
  streamListeners = []
  mockDraftsGet.mockResolvedValue({ data: null })
  mockDraftsUpsert.mockResolvedValue({})
  mockDraftsDelete.mockResolvedValue({})
  mockHistoryList.mockResolvedValue({ data: [] })
  mockRequestsGet.mockResolvedValue({ data: null })
  mockRequestsUpdate.mockResolvedValue({ error: null })
  useRequestsStore.setState({
    activeRequestId: 'req-1',
    editingRequest: null,
    savedRequest: null,
    response: null,
    isLoading: false,
  })
})

describe('useRequestsStore — sendRequest', () => {
  it('sets isLoading=true while the request is in flight', async () => {
    let resolveExecute!: (v: unknown) => void
    mockHttpExecute.mockReturnValue(new Promise((resolve) => { resolveExecute = resolve }))

    useRequestsStore.setState({ editingRequest: makeRequest() })

    const sendPromise = useRequestsStore.getState().sendRequest()
    expect(useRequestsStore.getState().isLoading).toBe(true)

    resolveExecute({ data: makeResponse() })
    await sendPromise
    expect(useRequestsStore.getState().isLoading).toBe(false)
  })

  describe('useRequestsStore — draft cleanup', () => {
    it('does not re-save a stale draft after saveRequest clears it', async () => {
      const request = makeRequest({ isDirty: true, url: 'https://example.com/dirty' })
      mockRequestsGet.mockResolvedValue({ data: null })
      useRequestsStore.setState({
        activeRequestId: request.id,
        editingRequest: request,
        savedRequest: makeRequest(),
      })

      useRequestsStore.getState().updateField('url', 'https://example.com/dirty-2')
      await useRequestsStore.getState().saveRequest()
      useRequestsStore.getState().setActiveRequest(makeRequest({ id: 'req-2' }))

      expect(mockDraftsDelete).toHaveBeenCalledWith({ requestId: request.id })
      expect(mockDraftsUpsert).not.toHaveBeenCalled()
    })

    it('does not re-save a stale draft after discardDraft clears it', async () => {
      const request = makeRequest({ isDirty: true, url: 'https://example.com/dirty' })
      mockRequestsGet.mockResolvedValue({
        data: {
          id: request.id,
          folder_id: request.folderId,
          name: request.name,
          protocol: request.protocol,
          method: request.method,
          url: 'https://example.com/saved',
          params: '[]',
          headers: '[]',
          body_type: request.bodyType,
          body_content: request.bodyContent,
          auth_type: request.authType,
          auth_config: '{}',
          protocol_config: '{}',
          ssl_verification: request.sslVerification,
          network_settings: null,
          description: null,
          scm_path: null,
          scm_sha: null,
          sort_order: request.sortOrder,
        },
      })
      useRequestsStore.setState({
        activeRequestId: request.id,
        editingRequest: request,
        savedRequest: makeRequest({ url: 'https://example.com/saved' }),
      })

      useRequestsStore.getState().updateField('url', 'https://example.com/dirty-2')
      await useRequestsStore.getState().discardDraft()
      useRequestsStore.getState().setActiveRequest(makeRequest({ id: 'req-2' }))

      expect(mockDraftsDelete).toHaveBeenCalledWith({ requestId: request.id })
      expect(mockDraftsUpsert).not.toHaveBeenCalled()
    })
  })

  it('clears isLoading and sets response on success', async () => {
    mockHttpExecute.mockResolvedValue({ data: makeResponse() })
    useRequestsStore.setState({ editingRequest: makeRequest() })

    await useRequestsStore.getState().sendRequest()

    const { isLoading, response } = useRequestsStore.getState()
    expect(isLoading).toBe(false)
    expect(response?.status).toBe(200)
  })

  it('clears isLoading and sets error response when execute returns an error', async () => {
    mockHttpExecute.mockResolvedValue({ error: 'Connection refused' })
    useRequestsStore.setState({ editingRequest: makeRequest() })

    await useRequestsStore.getState().sendRequest()

    const { isLoading, response } = useRequestsStore.getState()
    expect(isLoading).toBe(false)
    expect(response?.statusText).toBe('Connection refused')
  })

  it('blocks a second sendRequest call while one is already in flight', async () => {
    let resolveFirst!: (v: unknown) => void
    mockHttpExecute.mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve }))

    useRequestsStore.setState({ editingRequest: makeRequest() })

    const firstSend = useRequestsStore.getState().sendRequest()
    await useRequestsStore.getState().sendRequest()
    expect(mockHttpExecute).toHaveBeenCalledTimes(1)

    resolveFirst({ data: makeResponse() })
    await firstSend
  })

  it('does nothing when no editingRequest is set', async () => {
    await useRequestsStore.getState().sendRequest()
    expect(mockHttpExecute).not.toHaveBeenCalled()
  })

  it('clears response on start', async () => {
    mockHttpExecute.mockResolvedValue({ data: makeResponse() })
    useRequestsStore.setState({ editingRequest: makeRequest(), response: makeResponse() })

    let resolveExecute!: (v: unknown) => void
    mockHttpExecute.mockReturnValue(new Promise((resolve) => { resolveExecute = resolve }))

    const sendPromise = useRequestsStore.getState().sendRequest()
    expect(useRequestsStore.getState().response).toBeNull()

    resolveExecute({ data: makeResponse() })
    await sendPromise
  })
})

describe('useRequestsStore — switching requests', () => {
  const a = makeRequest({ id: 'a' })
  const b = makeRequest({ id: 'b' })
  const state = () => useRequestsStore.getState()
  const body = (text: string) => ({ data: { ...makeResponse(), body: text } })

  /** Every send stays open until its request id is finished here. */
  function holdSends() {
    const finish: Record<string, (v: unknown) => void> = {}
    mockHttpExecute.mockImplementation((req: { requestId: string }) => new Promise((resolve) => { finish[req.requestId] = resolve }))
    return finish
  }

  it('keeps a late response with the request that was sent', async () => {
    const finish = holdSends()
    state().setActiveRequest(a)
    const sending = state().sendRequest()

    state().setActiveRequest(b)
    expect(state().isLoading).toBe(false)
    finish.a(body('from a'))
    await sending
    expect(state().response).toBeNull()

    state().setActiveRequest(a)
    expect(state().response?.body).toBe('from a')
    expect(state().response?.receivedAt).toBeTypeOf('number')
  })

  it('shows the spinner again when returning to a request that is still running', () => {
    holdSends()
    state().setActiveRequest(a)
    void state().sendRequest()
    state().setActiveRequest(b)
    state().setActiveRequest(a)
    expect(state().isLoading).toBe(true)
  })

  it('runs two requests at once and cancels only the open one', async () => {
    const finish = holdSends()
    state().setActiveRequest(a)
    const first = state().sendRequest()
    state().setActiveRequest(b)
    const second = state().sendRequest()
    expect(mockHttpExecute).toHaveBeenCalledTimes(2)

    state().cancelRequest()
    expect(mockHttpCancel).toHaveBeenCalledTimes(1)
    expect(mockHttpCancel).toHaveBeenCalledWith({ requestId: 'b' })

    finish.b(body('from b'))
    finish.a(body('from a'))
    await Promise.all([first, second])
    expect(state().response?.body).toBe('from b')
  })

  it('collects stream events for a request in the background without mixing streams', async () => {
    const finish = holdSends()
    const start = { type: 'start', kind: 'sse', status: 200, statusText: 'OK', headers: {} }
    state().setActiveRequest(a)
    const first = state().sendRequest()
    state().setActiveRequest(b)
    const second = state().sendRequest()
    for (const id of ['a', 'b']) {
      emitStream(start, id)
      emitStream({ type: 'events', events: [{ index: 1, data: `event for ${id}`, at: 0 }] }, id)
    }
    expect(state().stream?.events.map((e) => e.data)).toEqual(['event for b'])
    state().setActiveRequest(a)
    expect(state().stream?.events.map((e) => e.data)).toEqual(['event for a'])
    expect(state().responseTab).toBe('stream')
    finish.a(body(''))
    finish.b(body(''))
    await Promise.all([first, second])
  })

  it('remembers the selected tab of each request', async () => {
    mockHttpExecute.mockResolvedValue(body('x'))
    state().setActiveRequest(a)
    await state().sendRequest()
    state().setResponseTab('console')
    state().setActiveRequest(b)
    await state().sendRequest()
    state().setResponseTab('raw')
    state().setActiveRequest(a)
    expect(state().responseTab).toBe('console')
  })

  it('drops the oldest responses when many are kept', async () => {
    mockHttpExecute.mockResolvedValue(body('x'))
    for (let i = 0; i <= 50; i++) {
      state().setActiveRequest(makeRequest({ id: `r${i}` }))
      await state().sendRequest()
    }
    state().setActiveRequest(makeRequest({ id: 'r0' }))
    expect(state().response).toBeNull()
    state().setActiveRequest(makeRequest({ id: 'r1' }))
    expect(state().response).not.toBeNull()
  })

  it('drops older responses when they use too much memory', async () => {
    mockHttpExecute.mockResolvedValue(body('x'.repeat(30 * 1024 * 1024)))
    for (const request of [a, b]) {
      state().setActiveRequest(request)
      await state().sendRequest()
    }
    expect(state().response).not.toBeNull()
    state().setActiveRequest(a)
    expect(state().response).toBeNull()
  })
})

describe('useRequestsStore — cancelRequest', () => {
  it('does nothing when the open request is not running', () => {
    useRequestsStore.getState().cancelRequest()
    expect(mockHttpCancel).not.toHaveBeenCalled()
  })
})

describe('useRequestsStore — history (scratch) requests', () => {
  const entry = {
    id: 'h1', createdAt: 1, protocol: 'http', method: 'POST', url: 'https://api.test/x', status: 201,
    statusText: 'Created', duration: 12, size: 4,
    request: { method: 'POST', url: 'https://api.test/x', headers: { 'X-A': '1' }, params: { q: 'z' }, body: '{}', bodyType: 'json' },
    responseHeaders: { 'content-type': 'application/json' }, responseBody: '{"ok":1}', bodyTruncated: false,
  } as unknown as Parameters<ReturnType<typeof useRequestsStore.getState>['openHistoryEntry']>[0]

  beforeEach(() => {
    mockDraftsUpsert.mockClear()
    mockRequestsUpdate.mockClear()
  })

  it('opens an entry with its request and stored response', () => {
    useRequestsStore.getState().openHistoryEntry(entry)
    const s = useRequestsStore.getState()
    expect(s.activeRequestId).toBe('scratch:h1')
    expect(s.editingRequest?.url).toBe('https://api.test/x')
    expect(s.editingRequest?.headers).toMatchObject([{ key: 'X-A', value: '1', enabled: true }])
    expect(s.response?.status).toBe(201)
  })

  it('never persists drafts or saves, and does not become dirty', async () => {
    useRequestsStore.getState().openHistoryEntry(entry)
    useRequestsStore.getState().updateField('url', 'https://api.test/y')
    await useRequestsStore.getState().saveRequest()
    await new Promise((r) => setTimeout(r, 2100))
    const s = useRequestsStore.getState()
    expect(s.editingRequest?.url).toBe('https://api.test/y')
    expect(s.editingRequest?.isDirty).toBe(false)
    expect(mockDraftsUpsert).not.toHaveBeenCalled()
    expect(mockRequestsUpdate).not.toHaveBeenCalled()
  })
})

describe('useRequestsStore — streaming responses', () => {
  beforeEach(() => {
    useRequestsStore.setState({ editingRequest: makeRequest(), isLoading: false, response: null, stream: null })
  })

  it('shows events live, then keeps them when the response completes', async () => {
    let finish: (v: unknown) => void = () => {}
    mockHttpExecute.mockReturnValue(new Promise((r) => { finish = r }))
    const sending = useRequestsStore.getState().sendRequest()

    emitStream({ type: 'start', kind: 'sse', status: 200, statusText: 'OK', headers: {} })
    emitStream({ type: 'events', events: [{ index: 1, id: '1', data: 'a', at: 0 }, { index: 2, id: '2', data: 'b', at: 5 }] })
    let state = useRequestsStore.getState()
    expect(state.isLoading).toBe(true)
    expect(state.response?.status).toBe(200)
    expect(state.stream).toMatchObject({ kind: 'sse', active: true })
    expect(state.stream?.events.map((e) => e.data)).toEqual(['a', 'b'])

    finish({ data: { ...makeResponse(), body: 'id: 1\n' } })
    await sending
    state = useRequestsStore.getState()
    expect(state.isLoading).toBe(false)
    expect(state.stream?.active).toBe(false)
    expect(state.stream?.events).toHaveLength(2)
  })

  it('keeps only the latest 5000 events and counts the dropped ones', async () => {
    let finish: (v: unknown) => void = () => {}
    mockHttpExecute.mockReturnValue(new Promise((r) => { finish = r }))
    const sending = useRequestsStore.getState().sendRequest()
    emitStream({ type: 'start', kind: 'ndjson', status: 200, statusText: 'OK', headers: {} })
    const batch = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ index: from + i, data: String(from + i), at: 0 }))
    emitStream({ type: 'events', events: batch(1, 4000) })
    emitStream({ type: 'events', events: batch(4001, 2000) })
    const { stream } = useRequestsStore.getState()
    expect(stream?.events).toHaveLength(5000)
    expect(stream?.dropped).toBe(1000)
    expect(stream?.events[0].index).toBe(1001)
    finish({ data: makeResponse() })
    await sending
  })

  it('resumes with Last-Event-ID and appends to the earlier events', async () => {
    useRequestsStore.setState({
      stream: { kind: 'sse', dropped: 0, active: false, events: [{ index: 1, id: '7', data: 'x', at: 0 }] },
    })
    let finish: (v: unknown) => void = () => {}
    mockHttpExecute.mockReturnValue(new Promise((r) => { finish = r }))
    useRequestsStore.getState().resumeStream()
    expect((mockHttpExecute.mock.calls[0][0] as { headers: Record<string, string> }).headers['Last-Event-ID']).toBe('7')
    emitStream({ type: 'start', kind: 'sse', status: 200, statusText: 'OK', headers: {} })
    emitStream({ type: 'events', events: [{ index: 1, id: '8', data: 'y', at: 0 }] })
    expect(useRequestsStore.getState().stream?.events.map((e) => [e.index, e.data])).toEqual([[1, 'x'], [2, 'y']])
    finish({ data: makeResponse() })
    await vi.waitFor(() => expect(useRequestsStore.getState().isLoading).toBe(false))
  })

  it('does nothing when no event carries an id', () => {
    useRequestsStore.setState({ stream: { kind: 'sse', dropped: 0, active: false, events: [{ index: 1, data: 'x', at: 0 }] } })
    useRequestsStore.getState().resumeStream()
    expect(mockHttpExecute).not.toHaveBeenCalled()
  })

  it('ignores stale stream listeners from an earlier completed send', async () => {
    vi.useFakeTimers()
    mockHttpExecute.mockResolvedValueOnce({ data: makeResponse() })
    useRequestsStore.setState({ editingRequest: makeRequest() })

    await useRequestsStore.getState().sendRequest()
    expect(streamListeners).toHaveLength(1)

    let finish: (value: unknown) => void = () => {}
    mockHttpExecute.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    const sending = useRequestsStore.getState().sendRequest()

    emitStream({ type: 'start', kind: 'sse', status: 200, statusText: 'OK', headers: {} })
    emitStream({ type: 'events', events: [{ index: 1, id: '1', data: 'fresh', at: 0 }] })

    expect(useRequestsStore.getState().stream?.events.map((event) => event.data)).toEqual(['fresh'])

    finish({ data: makeResponse() })
    await sending
    vi.runOnlyPendingTimers()
  })
})

describe('protected environments', () => {
  const open = (overrides: Partial<Request>, isProtected = true) => {
    mockHttpExecute.mockResolvedValue({ data: makeResponse() })
    useEnvironmentsStore.setState({ activeEnv: { id: 'e', name: 'Prod', isActive: true, color: null, isProtected } })
    useRequestsStore.setState({ activeRequestId: 'req-1', editingRequest: makeRequest(overrides), isLoading: false })
  }
  afterEach(() => useEnvironmentsStore.setState({ activeEnv: null }))

  it.each([
    ['DELETE', { method: 'DELETE' }, true],
    ['GET', { method: 'GET' }, false],
    ['a GraphQL query', { protocol: 'graphql', method: 'POST', bodyContent: 'query { mutations }' }, false],
    ['a GraphQL mutation', { protocol: 'graphql', method: 'POST', bodyContent: '# note\nmutation M { a }' }, true],
  ] as [string, Partial<Request>, boolean][])('%s', async (_, overrides, asks) => {
    open(overrides)
    await useRequestsStore.getState().sendRequest()
    expect(askToConfirm).toHaveBeenCalledTimes(asks ? 1 : 0)
    expect(mockHttpExecute).toHaveBeenCalledTimes(asks ? 0 : 1)
  })

  it('sends after confirming, but not when another request was opened meanwhile', async () => {
    open({ method: 'DELETE' })
    await useRequestsStore.getState().sendRequest()
    const { onConfirm } = askToConfirm.mock.calls[0][0] as { onConfirm: () => void }
    useRequestsStore.setState({ activeRequestId: 'other' })
    onConfirm()
    expect(mockHttpExecute).not.toHaveBeenCalled()
    useRequestsStore.setState({ activeRequestId: 'req-1' })
    onConfirm()
    expect(mockHttpExecute).toHaveBeenCalledTimes(1)
  })

  it('does not ask in other environments', async () => {
    open({ method: 'DELETE' }, false)
    await useRequestsStore.getState().sendRequest()
    expect(mockHttpExecute).toHaveBeenCalledTimes(1)
  })
})

describe('updateFields', () => {
  it('undoes URL and params together, and is clean again when the same query is typed back', () => {
    const saved = makeRequest({ url: 'https://h/a?x=1' })
    mockDraftsGet.mockResolvedValue({ data: null })
    useRequestsStore.getState().setActiveRequest(saved)
    const rows = (value: string) => [{ id: 'r', key: 'x', value, enabled: true }]
    useRequestsStore.getState().updateFields({ url: 'https://h/a', params: rows('2') })
    expect(useRequestsStore.getState().editingRequest?.isDirty).toBe(true)
    useRequestsStore.getState().updateFields({ url: 'https://h/a', params: rows('1') })
    expect(useRequestsStore.getState().editingRequest?.isDirty).toBe(false)
    useRequestsStore.getState().undoRequest()
    expect(useRequestsStore.getState().editingRequest).toMatchObject({ url: 'https://h/a?x=1', params: [], isDirty: false })
  })
})
