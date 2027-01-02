import { create } from 'zustand'
import type { HistoryEntryDetail, HttpRequest, HttpResponse, Request, KeyValuePair } from '../types'
import { serializeRequest } from '@/lib/normalizers'
import { flushPendingEdits } from '@/lib/pendingEdits'
import { normalizeNetworkSettings } from '@/lib/networkSettings'
import { useCollectionsStore } from './collections'
import { useEnvironmentsStore } from './environments'
import { useUIStore } from './ui'
import { useHistoryStore } from './history'
import { useVariablesStore } from './variables'
import { EXTRACT_RULES_KEY, parseRules } from '../../../shared/extract'
import { graphqlBody, type GraphqlRequest } from '../../../shared/graphql'
import { canonicalUrl, parsePathParams, pathParamNames, PATH_PARAMS_KEY } from '../../../shared/request-url'
import { toHeaderValues, toQueryParams, type HeaderValues, type QueryParams } from '../../../shared/http-fields'
import { MAX_STREAM_EVENTS, type StreamEvent, type StreamKind } from '../../../shared/stream'

export interface StreamState {
  kind: StreamKind
  events: StreamEvent[]
  /** Older events discarded to keep memory bounded. */
  dropped: number
  active: boolean
}

type StreamMessage =
  & { requestId?: string }
  & ({ type: 'start'; kind: StreamKind; status: number; statusText: string; headers: Record<string, string> }
    | { type: 'events'; events: StreamEvent[] })

let pendingResume: { lastEventId: string; previous: StreamState } | null = null

/** What the response pane shows for one request. */
interface ResponseState {
  response: HttpResponse | null
  isLoading: boolean
  stream: StreamState | null
  responseTab: string
}

// The last response of each request, kept until the app closes. The store mirrors the entry of the open request.
const responses = new Map<string, ResponseState>()
/** The latest send of each request, so a listener of an earlier one cannot add to it. */
const latestSend = new Map<string, symbol>()
const MAX_KEPT_RESPONSES = 50
const MAX_KEPT_CHARS = 50 * 1024 * 1024
let lastTab = 'pretty'

const emptyResponse = (): ResponseState => ({ response: null, isLoading: false, stream: null, responseTab: lastTab })

const sizeOf = (r: ResponseState): number =>
  (r.response?.body.length ?? 0) + (r.stream?.events.reduce((n, e) => n + e.data.length, 0) ?? 0)

/** Drops the oldest responses above the limits. The open request and requests still loading are always kept. */
function trimResponses(activeId: string | null): void {
  let count = responses.size
  let total = 0
  for (const r of responses.values()) total += sizeOf(r)
  for (const [id, r] of responses) {
    if (count <= MAX_KEPT_RESPONSES && total <= MAX_KEPT_CHARS) return
    if (id === activeId || r.isLoading) continue
    responses.delete(id)
    latestSend.delete(id)
    count--
    total -= sizeOf(r)
  }
}

export function clearKeptResponses(): void {
  responses.clear()
  latestSend.clear()
  lastTab = 'pretty'
}

const endStream = (stream: StreamState | null): StreamState | null => (stream ? { ...stream, active: false } : null)

function appendEvents(stream: StreamState, incoming: StreamEvent[]): StreamState {
  const next = incoming.map((e, i) => ({ ...e, index: stream.dropped + stream.events.length + i + 1 }))
  let events = stream.events.concat(next)
  let dropped = stream.dropped
  if (events.length > MAX_STREAM_EVENTS) {
    dropped += events.length - MAX_STREAM_EVENTS
    events = events.slice(events.length - MAX_STREAM_EVENTS)
  }
  return { ...stream, events, dropped }
}

/** Extract rules write variables in the main process; bring the renderer's copies up to date. */
async function refreshExtractedVariables(extracted: NonNullable<HttpResponse['extracted']>): Promise<void> {
  const jobs: Promise<void>[] = []
  if (extracted.some((e) => e.scope === 'environment')) jobs.push(useEnvironmentsStore.getState().load())
  if (extracted.some((e) => e.scope === 'collection')) jobs.push(useVariablesStore.getState().load())
  await Promise.all(jobs)
}

interface RequestsState {
  activeRequestId: string | null
  editingRequest: Request | null
  savedRequest: Request | null
  response: HttpResponse | null
  isLoading: boolean
  /** Live Server-Sent Events / NDJSON data for the current response, if it is a stream. */
  stream: StreamState | null
  /** Selected tab in the response pane. */
  responseTab: string
  setResponseTab: (tab: string) => void
  /** JSON path that filters the response, per request. Kept while the app is open. */
  responseFilters: Record<string, string>
  setResponseFilter: (filter: string) => void
  /** Re-sends the request with Last-Event-ID so the server can continue after the last received event. */
  resumeStream: () => void
  setActiveRequest: (request: Request) => void
  openHistoryEntry: (entry: HistoryEntryDetail) => void
  clearActiveRequest: () => void
  updateField: (field: keyof Request, value: unknown) => void
  /** Changes fields that belong together in one step, also for undo. */
  updateFields: (patch: Partial<Request>) => void
  undoRequest: () => void
  /** Sends the open request. In a protected environment, requests that change something ask first. */
  sendRequest: (options?: { confirmed?: boolean }) => Promise<void>
  cancelRequest: () => void
  saveRequest: () => Promise<void>
  discardDraft: () => Promise<void>
  clearDirty: (requestId: string) => void
}

const DIRTY_FIELDS = new Set<keyof Request>([
  'name', 'method', 'url', 'params', 'headers',
  'bodyType', 'bodyContent', 'authType', 'authConfig', 'description',
  'sslVerification', 'networkSettings', 'protocol', 'protocolConfig',
])

const MAX_UNDO_STEPS = 50

/** Requests reopened from history are not stored anywhere: no drafts, dirty tracking or saving. */
export const SCRATCH_PREFIX = 'scratch:'
export const isScratchId = (id: string | null | undefined): boolean => !!id && id.startsWith(SCRATCH_PREFIX)

const toPairs = (fields: HeaderValues | QueryParams | undefined): KeyValuePair[] =>
  (Array.isArray(fields) ? fields : Object.entries(fields ?? {})).flatMap(([key, value]) =>
    [value].flat().map((v) => ({ id: crypto.randomUUID(), key, value: v, enabled: true })))

let draftSaveTimer: ReturnType<typeof setTimeout> | null = null
let pendingDraftRequest: Request | null = null

function upsertDraftNow(request: Request): void {
  const s = serializeRequest(request)
  window.api.drafts.request.upsert({
    requestId: request.id,
    method: s.method as string | undefined,
    url: s.url as string | undefined,
    params: typeof s.params === 'string' ? s.params : JSON.stringify(s.params),
    headers: typeof s.headers === 'string' ? s.headers : JSON.stringify(s.headers),
    bodyType: s.bodyType as string | undefined,
    bodyContent: s.bodyContent as string | undefined,
    authType: s.authType as string | undefined,
    authConfig: typeof s.authConfig === 'string' ? s.authConfig : JSON.stringify(s.authConfig),
    sslVerification: s.sslVerification as string | undefined,
    networkSettings: JSON.stringify(request.networkSettings ?? {}),
    protocol: s.protocol as string | undefined,
    protocolConfig: typeof s.protocolConfig === 'string' ? s.protocolConfig : JSON.stringify(s.protocolConfig),
  })
}

function scheduleDraftSave(request: Request): void {
  if (draftSaveTimer) clearTimeout(draftSaveTimer)
  pendingDraftRequest = request
  draftSaveTimer = setTimeout(() => {
    draftSaveTimer = null
    if (pendingDraftRequest) { upsertDraftNow(pendingDraftRequest); pendingDraftRequest = null }
  }, 500)
}

/** Stores unsaved edits now instead of after the usual delay. */
export function flushPendingDraftSave(): void {
  if (draftSaveTimer) { clearTimeout(draftSaveTimer); draftSaveTimer = null }
  if (pendingDraftRequest) { upsertDraftNow(pendingDraftRequest); pendingDraftRequest = null }
}


// Undo stack lives outside the store so it does not trigger re-renders
const undoStack: Request[] = []
let lastUndoField: keyof Request | null = null
let undoPushTimer: ReturnType<typeof setTimeout> | null = null

function pushUndo(snapshot: Request): void {
  if (undoStack.length >= MAX_UNDO_STEPS) undoStack.shift()
  undoStack.push(JSON.parse(JSON.stringify(snapshot)) as Request)
}

function clearUndo(): void {
  undoStack.length = 0
  lastUndoField = null
  if (undoPushTimer) { clearTimeout(undoPushTimer); undoPushTimer = null }
}

function getRootCollectionId(folderId: string, folders: Array<{ id: string; parentId?: string }>): string | null {
  let current = folders.find((folder) => folder.id === folderId)
  while (current?.parentId) {
    current = folders.find((folder) => folder.id === current?.parentId)
  }
  return current?.id ?? null
}

function isEqualToSaved(a: Request, b: Request): boolean {
  // The same URL can be stored with its query in the URL or as rows
  if (canonicalUrl(a.url, a.params) !== canonicalUrl(b.url, b.params)) return false
  for (const field of DIRTY_FIELDS) {
    if (field === 'url' || field === 'params') continue
    const av = a[field]
    const bv = b[field]
    if (JSON.stringify(av) !== JSON.stringify(bv)) return false
  }
  return true
}
/** GraphQL always uses POST, so there only mutations count. */
function changesSomething({ protocol, method, bodyContent }: Request): boolean {
  return protocol === 'graphql' ? /(^|[\s}])mutation\b/.test(bodyContent) : ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
}

export const useRequestsStore = create<RequestsState>((set, get) => {
  /** Updates the response state of one request, and what is on screen only if that request is open. */
  const updateResponse = (requestId: string, patch: Partial<ResponseState>): void => {
    const next = { ...(responses.get(requestId) ?? emptyResponse()), ...patch }
    responses.delete(requestId)
    responses.set(requestId, next)
    if (get().activeRequestId === requestId) set(patch)
  }

  return {
  activeRequestId: null,
  editingRequest: null,
  savedRequest: null,
  response: null,
  isLoading: false,
  stream: null,
  responseTab: 'pretty',
  responseFilters: {},

  setResponseFilter: (filter) => set((s) => (s.activeRequestId ? { responseFilters: { ...s.responseFilters, [s.activeRequestId]: filter } } : s)),

  setResponseTab: (tab: string) => {
    if (tab !== 'stream') lastTab = tab
    const { activeRequestId } = get()
    if (activeRequestId && responses.has(activeRequestId)) updateResponse(activeRequestId, { responseTab: tab })
    else set({ responseTab: tab })
  },

  setActiveRequest: (request: Request) => {
    flushPendingEdits()
    // Flush any pending draft save for the outgoing request before switching
    flushPendingDraftSave()
    clearUndo()
    const saved: Request = JSON.parse(JSON.stringify(request)) as Request
    const base: Request = JSON.parse(JSON.stringify(request)) as Request
    // Set state immediately so the UI responds without waiting for IPC
    set({ activeRequestId: request.id, editingRequest: base, savedRequest: saved, ...(responses.get(request.id) ?? emptyResponse()) })
    // Load any persisted draft in the background; discard result if user already moved on
    void window.api.drafts.request.get({ requestId: request.id })
      .then((result) => {
        const { data } = result as { data: Record<string, unknown> | null }
        if (!data || get().activeRequestId !== request.id) return
        const draft: Request = JSON.parse(JSON.stringify(base)) as Request
        if (data.method != null) draft.method = data.method as Request['method']
        if (data.url != null) draft.url = data.url as string
        if (data.params != null) draft.params = typeof data.params === 'string' ? JSON.parse(data.params as string) : data.params as Request['params']
        if (data.headers != null) draft.headers = typeof data.headers === 'string' ? JSON.parse(data.headers as string) : data.headers as Request['headers']
        if (data.body_type != null) draft.bodyType = data.body_type as Request['bodyType']
        if (data.body_content != null) draft.bodyContent = data.body_content as string
        if (data.auth_type != null) draft.authType = data.auth_type as Request['authType']
        if (data.auth_config != null) draft.authConfig = typeof data.auth_config === 'string' ? JSON.parse(data.auth_config as string) : data.auth_config as Record<string, string>
        if (data.ssl_verification != null) draft.sslVerification = data.ssl_verification as Request['sslVerification']
        if (data.network_settings != null) draft.networkSettings = normalizeNetworkSettings(data.network_settings)
        if (data.protocol != null) draft.protocol = data.protocol as Request['protocol']
        if (data.protocol_config != null) draft.protocolConfig = typeof data.protocol_config === 'string' ? JSON.parse(data.protocol_config as string) : data.protocol_config as Record<string, string>
        draft.isDirty = true
        if (get().activeRequestId !== request.id) return
        set({ editingRequest: draft })
        useCollectionsStore.getState().syncRequest({ ...request, isDirty: true })
      })
      .catch(() => {
        // Draft load failure is non-fatal — fall back to saved request already set above
      })
  },

  openHistoryEntry: (entry: HistoryEntryDetail) => {
    flushPendingEdits()
    flushPendingDraftSave()
    clearUndo()
    const r = entry.request
    const request: Request = {
      id: `${SCRATCH_PREFIX}${entry.id}`,
      folderId: '',
      name: `${r.method} ${r.url}`,
      protocol: (r.protocol ?? 'http') as Request['protocol'],
      method: r.method as Request['method'],
      url: r.url,
      params: toPairs(r.params),
      headers: toPairs(r.headers),
      bodyType: r.bodyType ?? 'none',
      bodyContent: r.body ?? '',
      authType: r.authType ?? 'none',
      authConfig: r.authConfig ?? {},
      protocolConfig: r.pathParams ? { [PATH_PARAMS_KEY]: JSON.stringify(r.pathParams) } : {},
      sslVerification: r.sslVerification ?? 'inherit',
      isDirty: false,
      sortOrder: 0,
    }
    const response: HttpResponse = {
      status: entry.status,
      statusText: entry.statusText,
      headers: entry.responseHeaders,
      body: entry.bodyTruncated ? `${entry.responseBody}\n\n… response truncated in history` : entry.responseBody,
      duration: entry.duration,
      size: entry.size,
      receivedAt: entry.createdAt,
    }
    // Sent again from history and still running: keep showing that instead of the stored response
    const kept = responses.get(request.id)
    const shown: ResponseState = kept?.isLoading ? kept : { response, isLoading: false, stream: null, responseTab: lastTab }
    responses.set(request.id, shown)
    trimResponses(request.id)
    set({
      activeRequestId: request.id,
      editingRequest: request,
      savedRequest: JSON.parse(JSON.stringify(request)) as Request,
      ...shown,
    })
  },

  clearActiveRequest: () => {
    flushPendingDraftSave()
    clearUndo()
    set({ activeRequestId: null, editingRequest: null, savedRequest: null, ...emptyResponse() })
  },

  updateField: (field: keyof Request, value: unknown) => get().updateFields({ [field]: value }),

  updateFields: (patch) => {
    const fields = Object.keys(patch) as (keyof Request)[]
    const field = fields[0]
    const changesRequest = fields.some((f) => DIRTY_FIELDS.has(f))
    set((state) => {
      if (!state.editingRequest) return state
      if (isScratchId(state.editingRequest.id)) return { editingRequest: { ...state.editingRequest, ...patch } }

      if (changesRequest) {
        // Push undo snapshot when: switching to a different field, OR 1s since last push
        if (field !== lastUndoField) {
          if (undoPushTimer) { clearTimeout(undoPushTimer); undoPushTimer = null }
          pushUndo(state.editingRequest)
          lastUndoField = field
        } else {
          // Same field — restart the 1s debounce timer; capture latest state when it fires
          if (undoPushTimer) { clearTimeout(undoPushTimer); undoPushTimer = null }
          undoPushTimer = setTimeout(() => {
            undoPushTimer = null
            const current = get().editingRequest
            if (current) pushUndo(current)
          }, 1000)
        }
      }

      const updated: Request = { ...state.editingRequest, ...patch }
      if (changesRequest) {
        const { savedRequest } = state
        // If the change restores us to the saved state (e.g. native Ctrl+Z in an input),
        // clear dirty and delete the draft rather than marking it dirty again.
        if (savedRequest && isEqualToSaved(updated, savedRequest)) {
          updated.isDirty = false
          if (draftSaveTimer) { clearTimeout(draftSaveTimer); draftSaveTimer = null }
          pendingDraftRequest = null
          window.api.drafts.request.delete({ requestId: updated.id })
          useCollectionsStore.getState().syncRequest({ ...updated, isDirty: false })
        } else {
          updated.isDirty = true
          if (!state.editingRequest.isDirty) {
            useCollectionsStore.getState().syncRequest({ ...state.editingRequest, isDirty: true })
          }
          scheduleDraftSave(updated)
        }
      }
      return { editingRequest: updated }
    })
  },

  undoRequest: () => {
    flushPendingEdits()
    if (isScratchId(get().activeRequestId)) return
    const { savedRequest } = get()
    const previous = undoStack.pop()
    if (!previous) return

    if (undoPushTimer) { clearTimeout(undoPushTimer); undoPushTimer = null }
    lastUndoField = null

    // Dirty only if the restored state differs from the originally saved (pre-draft) state
    const isDirty = savedRequest ? !isEqualToSaved(previous, savedRequest) : (undoStack.length > 0 || previous.isDirty)
    const restored: Request = { ...previous, isDirty }
    set({ editingRequest: restored })
    useCollectionsStore.getState().syncRequest(restored)

    if (isDirty) {
      scheduleDraftSave(restored)
    } else {
      // Back to saved state — cancel any pending draft save and delete the draft
      if (draftSaveTimer) { clearTimeout(draftSaveTimer); draftSaveTimer = null }
      pendingDraftRequest = null
      window.api.drafts.request.delete({ requestId: restored.id })
    }
  },

  sendRequest: async (options) => {
    flushPendingEdits()
    const { editingRequest, isLoading } = get()
    if (!editingRequest || isLoading) return

    const resume = pendingResume
    const { activeEnv } = useEnvironmentsStore.getState()
    if (activeEnv?.isProtected && !options?.confirmed && !resume && changesSomething(editingRequest)) {
      useUIStore.getState().askToConfirm({
        title: `Send to '${activeEnv.name}'?`,
        message: `'${activeEnv.name}' is a protected environment, and '${editingRequest.name}' can change something there.`,
        confirmLabel: 'Send',
        // Not awaited, so the question closes while the request runs. Switching away in the meantime sends nothing else
        onConfirm: () => { if (get().activeRequestId === editingRequest.id) void get().sendRequest({ confirmed: true }) },
      })
      return
    }
    const requestId = editingRequest.id
    const send = Symbol(requestId)
    latestSend.set(requestId, send)
    pendingResume = null
    updateResponse(requestId, { isLoading: true, response: null, stream: null, responseTab: get().responseTab })
    const currentStream = () => responses.get(requestId)?.stream ?? null
    const finish = (response: HttpResponse) => {
      updateResponse(requestId, { response: { ...response, receivedAt: Date.now() }, isLoading: false, stream: endStream(currentStream()) })
      trimResponses(get().activeRequestId)
    }

    const pc = editingRequest.protocolConfig ?? {}
    let bodyContent = editingRequest.bodyContent
    let bodyType = editingRequest.bodyType
    let graphql: GraphqlRequest | undefined

    // For GraphQL, build the standard GQL request body
    if (editingRequest.protocol === 'graphql') {
      graphql = { query: editingRequest.bodyContent, variables: pc.variables, operationName: pc.operationName }
      bodyContent = graphqlBody(graphql)
      bodyType = 'raw-json'
    }

    const httpRequest: HttpRequest = {
      requestId,
      method: editingRequest.protocol === 'graphql' ? 'POST' : editingRequest.method,
      url: editingRequest.url,
      headers: toHeaderValues(editingRequest.headers),
      body: bodyType !== 'none' ? bodyContent : undefined,
      bodyType,
      authType: editingRequest.authType,
      authConfig: editingRequest.authConfig,
      sslVerification: editingRequest.sslVerification,
      networkSettings: editingRequest.networkSettings,
      folderId: editingRequest.folderId,
    }
    httpRequest.params = toQueryParams(editingRequest.params)
    const pathParams = parsePathParams(pc[PATH_PARAMS_KEY])
    if (pathParamNames(editingRequest.url).length > 0) httpRequest.pathParams = pathParams
    if (graphql) httpRequest.graphql = graphql
    if (resume) httpRequest.headers = { ...httpRequest.headers, 'Last-Event-ID': resume.lastEventId }
    const extractRules = parseRules(pc[EXTRACT_RULES_KEY])
    if (extractRules.length > 0) httpRequest.extractRules = extractRules

    const offStream = window.api.http.onStream((raw) => {
      const message = raw as StreamMessage
      if (message.requestId !== requestId || latestSend.get(requestId) !== send) return
      if (message.type === 'start') {
        const base: StreamState = resume ? { ...resume.previous, kind: message.kind, active: true } : { kind: message.kind, events: [], dropped: 0, active: true }
        updateResponse(requestId, {
          stream: base,
          responseTab: 'stream',
          response: { status: message.status, statusText: message.statusText, headers: message.headers, body: '', duration: 0, size: 0 },
        })
      } else {
        const current = currentStream()
        if (current) updateResponse(requestId, { stream: appendEvents(current, message.events) })
      }
    })

    try {
      const { data, error, logs } = await window.api.http.execute(httpRequest) as { data?: HttpResponse; error?: string; logs?: HttpResponse['logs'] }
      if (error) {
        const errorResponse: HttpResponse = {
          status: 0,
          statusText: String(error),
          headers: {},
          body: String(error),
          duration: 0,
          size: 0,
          logs,
        }
        finish(errorResponse)
        return
      }
      finish(data as HttpResponse)
      if (data?.extracted?.length) void refreshExtractedVariables(data.extracted)
    } catch (err) {
      const errorResponse: HttpResponse = {
        status: 0,
        statusText: String(err),
        headers: {},
        body: String(err),
        duration: 0,
        size: 0,
      }
      finish(errorResponse)
    } finally {
      void useHistoryStore.getState().load()
      // Lets events that were queued together with the result arrive first
      setTimeout(offStream, 0)
    }
  },

  resumeStream: () => {
    const { stream, isLoading } = get()
    if (!stream || isLoading) return
    const last = [...stream.events].reverse().find((e) => e.id)?.id
    if (!last) return
    pendingResume = { lastEventId: last, previous: stream }
    void get().sendRequest()
  },
  cancelRequest: () => {
    const { activeRequestId, isLoading } = get()
    if (activeRequestId && isLoading) void window.api.http.cancel({ requestId: activeRequestId })
  },

  saveRequest: async () => {
    flushPendingEdits()
    const { editingRequest } = get()
    if (!editingRequest || isScratchId(editingRequest.id)) return

    // Cancel any pending draft save and clear undo history
    if (draftSaveTimer) { clearTimeout(draftSaveTimer); draftSaveTimer = null }
    pendingDraftRequest = null
    clearUndo()

    // Clear dirty flag before serializing so the DB is written with is_dirty = 0
    const saved = { ...editingRequest, isDirty: false }
    const payload = serializeRequest(saved)
    const { error } = await window.api.requests.update({ id: editingRequest.id, ...payload })
    if (error) {
      console.error('Failed to save request:', error)
      return
    }
    // Delete the draft now that it has been promoted to long-term storage
    await window.api.drafts.request.delete({ requestId: editingRequest.id })

    set({ editingRequest: saved, savedRequest: JSON.parse(JSON.stringify(saved)) as Request })
    useCollectionsStore.getState().syncRequest(saved)

    // For git-sourced collections, mark the request as uncommitted to git
    const { folders, collections, markDirty } = useCollectionsStore.getState()
    const collectionId = getRootCollectionId(editingRequest.folderId, folders)
    const collection = collectionId ? collections.find((item) => item.id === collectionId) : null
    if (['git', 'github', 'gitlab'].includes(collection?.source ?? '')) {
      markDirty(editingRequest.id)
    }
  },

  discardDraft: async () => {
    flushPendingEdits()
    const { editingRequest } = get()
    if (!editingRequest || isScratchId(editingRequest.id)) return

    if (draftSaveTimer) { clearTimeout(draftSaveTimer); draftSaveTimer = null }
    pendingDraftRequest = null
    clearUndo()
    await window.api.drafts.request.delete({ requestId: editingRequest.id })

    // Reload the saved request from the DB
    const { data } = await window.api.requests.get({ id: editingRequest.id }) as { data: Record<string, unknown> | null }
    if (!data) return

    // Normalise snake_case DB row to camelCase Request
    const saved: Request = {
      id: data.id as string,
      folderId: data.folder_id as string,
      name: data.name as string,
      protocol: (data.protocol as Request['protocol']) ?? 'http',
      method: data.method as Request['method'],
      url: data.url as string,
      params: typeof data.params === 'string' ? JSON.parse(data.params as string) : (data.params as Request['params']) ?? [],
      headers: typeof data.headers === 'string' ? JSON.parse(data.headers as string) : (data.headers as Request['headers']) ?? [],
      bodyType: (data.body_type as Request['bodyType']) ?? 'none',
      bodyContent: (data.body_content as string) ?? '',
      authType: (data.auth_type as Request['authType']) ?? 'none',
      authConfig: typeof data.auth_config === 'string' ? JSON.parse(data.auth_config as string) : (data.auth_config as Record<string, string>) ?? {},
      protocolConfig: typeof data.protocol_config === 'string' ? JSON.parse(data.protocol_config as string) : (data.protocol_config as Record<string, string>) ?? {},
      sslVerification: (data.ssl_verification as Request['sslVerification']) ?? 'inherit',
      networkSettings: normalizeNetworkSettings(data.network_settings),
      description: data.description as string | undefined,
      scmPath: data.scm_path as string | undefined,
      scmSha: data.scm_sha as string | undefined,
      isDirty: false,
      sortOrder: (data.sort_order as number) ?? 0,
    }
    set({ editingRequest: saved, savedRequest: JSON.parse(JSON.stringify(saved)) as Request })
    useCollectionsStore.getState().syncRequest(saved)
  },

  clearDirty: (requestId: string) => {
    const { editingRequest } = get()
    if (editingRequest?.id === requestId) {
      const cleared = { ...editingRequest, isDirty: false }
      set({ editingRequest: cleared })
      useCollectionsStore.getState().syncRequest(cleared)
    } else {
      // Update in collections store only
      const { requests } = useCollectionsStore.getState()
      const req = requests.find((r) => r.id === requestId)
      if (req) useCollectionsStore.getState().syncRequest({ ...req, isDirty: false })
    }
  },
  }
})
