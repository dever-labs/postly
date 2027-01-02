import axios, { AxiosRequestConfig } from 'axios'
import type { GraphqlRequest } from '../../shared/graphql'
import type { HeaderValues, QueryParams } from '../../shared/http-fields'
import type { ExtractRule } from '../../shared/extract'
import https from 'https'
import type { Readable } from 'stream'
import { StringDecoder } from 'string_decoder'
import { createNdjsonParser, createSseParser, streamKindOf, type StreamEvent, type StreamKind } from '../../shared/stream'
import { isBinaryContentType, looksBinary } from '../../shared/response-file'
import { resolveProxy, describeProxyError, tlsIdentity, type ResolvedProxy } from './proxy'
import { applyApiKey, buildDigestHeader, type DigestChallenge, isSupportedDigestAlgorithm, maskTail, parseDigestChallenge, signAwsV4 } from './auth'
import type { TlsSelection } from './certificates'
import { parseResponseCookies, type ResponseCookie } from './cookie-jar'
import { trackConnect, type ConnectState } from './connect-tracking'

type LogLevel = 'info' | 'warn' | 'error'
export interface LogEntry { level: LogLevel; message: string; detail?: string }

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export interface HttpRequest {
  requestId?: string
  method: string
  url: string
  headers: HeaderValues
  /** Enabled query parameters from the Params tab, appended to the URL */
  params?: QueryParams
  /** Values for the `:name` segments of the URL. Filled in by the IPC layer. */
  pathParams?: Record<string, string>
  body?: string
  /** GraphQL parts as entered; the IPC layer builds the sent body from them. */
  graphql?: GraphqlRequest
  bodyType: string
  authType: string
  authConfig: Record<string, string>
  folderId?: string
  sslVerification?: string
  /** Per-request timeout / redirect overrides as saved on the request (JSON or object). */
  networkSettings?: unknown
  /** Post-response rules; run by the IPC layer after the request completes. */
  extractRules?: ExtractRule[]
}

export interface HttpResponse {
  status: number
  statusText: string
  headers: Record<string, string>
  body: string
  duration: number
  size: number
  /** Cookies set by the response, including any redirect hops. */
  cookies?: ResponseCookie[]
  /** Binary payloads are not decoded into `body`; Save writes them from `raw`. */
  binary?: boolean
  /** `body` holds only the first part of a large response. */
  bodyTruncated?: boolean
  /** The response exceeded the in-memory limit, so `raw` is not available. */
  bodyTooLarge?: boolean
  /** Exact bytes received. Consumed by the IPC layer and never sent to the renderer. */
  raw?: Buffer
  /** Final URL after redirects. Consumed by the IPC layer. */
  finalUrl?: string
}

/** Lets the caller decide which cookies are sent and where received cookies are kept. */
export interface CookieJarHook {
  enabled: boolean
  attach(url: string): { header: string; names: string[] }
  store(url: string, setCookie: string[]): ResponseCookie[]
}

const findHeader = (headers: Record<string, unknown>, name: string): string | undefined =>
  Object.keys(headers).find((k) => k.toLowerCase() === name)

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? [v] : [])

function describeCookies(cookies: ResponseCookie[]): string {
  return cookies.map((c) => `${c.name} @ ${c.domain}${c.path}`).join(', ')
}

/** Appends Params-tab entries to the URL, keeping any query string and fragment already present. */
export function appendQueryParams(url: string, params: QueryParams = []): string {
  const entries = params.filter(([key]) => key.trim() !== '')
  if (entries.length === 0) return url
  const hashAt = url.indexOf('#')
  const base = hashAt === -1 ? url : url.slice(0, hashAt)
  const hash = hashAt === -1 ? '' : url.slice(hashAt)
  const query = entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
  const joiner = base.includes('?') ? (/[?&]$/.test(base) ? '' : '&') : '?'
  return `${base}${joiner}${query}${hash}`
}

export type ExecuteOptions = {
    sslVerification?: boolean
    followRedirects?: boolean
    /** Redirect limit when followRedirects is on. */
    maxRedirects?: number
    timeout?: number
    signal?: AbortSignal
    onLog?: (entry: LogEntry) => void
    cookieJar?: CookieJarHook
    /** Client certificate and custom CA options for the target URL. */
    tlsFor?: (url: string) => TlsSelection
    /** Receives live events for Server-Sent Events and NDJSON responses. */
    onStream?: (message: StreamMessage) => void
}

/** Challenges remembered per server and user, so later requests can answer before being asked (RFC 7616 §3.6). */
const digestSessions = new Map<string, { challenge: DigestChallenge; nonceCount: number }>()
const MAX_DIGEST_SESSIONS = 50

export function clearDigestSessions(): void {
  digestSessions.clear()
}

function rememberDigest(key: string, challenge: DigestChallenge): void {
  digestSessions.delete(key)
  digestSessions.set(key, { challenge, nonceCount: 1 })
  if (digestSessions.size > MAX_DIGEST_SESSIONS) digestSessions.delete(digestSessions.keys().next().value as string)
}

const challengeOf = (res: HttpResponse): DigestChallenge | null => {
  if (res.status !== 401) return null
  const header = Object.entries(res.headers).find(([k]) => k.toLowerCase() === 'www-authenticate')?.[1]
  return parseDigestChallenge(header)
}

/**
 * Digest: the first request to a server goes out without credentials and a 401 challenge is answered once.
 * The challenge is then reused (with a rising nonce count) so later requests skip the round trip;
 * if the server has expired the nonce, the fresh challenge from its 401 is answered instead.
 */
export async function executeRequest(initialReq: HttpRequest, options: ExecuteOptions = {}): Promise<HttpResponse> {
  if (initialReq.authType !== 'digest') return runRequest(initialReq, options)

  const log = (level: LogLevel, message: string) => options.onLog?.({ level, message })
  const { username = '', password = '' } = initialReq.authConfig
  if (!username) {
    log('warn', 'Digest auth: no username set, sending without credentials')
    return runRequest({ ...initialReq, authType: 'none' }, options)
  }
  const url = appendQueryParams(initialReq.url, initialReq.params)
  const target = new URL(url)
  const uri = `${target.pathname}${target.search}`
  const key = `${target.origin}\n${username}`
  const plain: HttpRequest = { ...initialReq, url, params: undefined, authType: 'none', authConfig: {} }
  const answer = (challenge: DigestChallenge, nonceCount: number) =>
    runRequest({ ...plain, headers: { ...initialReq.headers, Authorization: buildDigestHeader({ challenge, username, password, method: initialReq.method, uri, nonceCount }) } }, options)
  const describe = (c: DigestChallenge) => `realm "${c.realm}" (${c.algorithm}${c.qop.includes('auth') ? ', qop=auth' : ''}); password hidden`

  let spent = 0
  const session = digestSessions.get(key)
  if (session && isSupportedDigestAlgorithm(session.challenge.algorithm)) {
    session.nonceCount++
    log('info', `Digest auth: reusing the earlier challenge for ${describe(session.challenge)}, no extra round trip`)
    const res = await answer(session.challenge, session.nonceCount)
    const fresh = challengeOf(res)
    if (!fresh) {
      if (res.status === 401) digestSessions.delete(key)
      return res
    }
    log('info', 'Digest auth: the server asked again (stale nonce or wrong credentials), answering its new challenge')
    spent = res.duration
    rememberDigest(key, fresh)
    const retry = await answer(fresh, 1)
    return { ...retry, duration: spent + retry.duration }
  }

  const first = await runRequest(plain, options)
  const challenge = challengeOf(first)
  if (!challenge) {
    log('info', first.status === 401
      ? 'Digest auth: the server answered 401 without a Digest challenge'
      : 'Digest auth: the server did not ask for credentials, so none were sent')
    return first
  }
  if (!isSupportedDigestAlgorithm(challenge.algorithm)) {
    log('warn', `Digest auth: algorithm ${challenge.algorithm} is not supported`)
    return first
  }
  log('info', `Digest auth: answering the challenge for ${describe(challenge)}`)
  rememberDigest(key, challenge)
  const second = await answer(challenge, 1)
  return { ...second, duration: first.duration + second.duration }
}

async function runRequest(
  initialReq: HttpRequest,
  options: ExecuteOptions
): Promise<HttpResponse> {
  const { sslVerification = true, followRedirects = true, maxRedirects = 5, timeout = 30000, signal, onLog, cookieJar, tlsFor, onStream } = options
  const req: HttpRequest = { ...initialReq, url: appendQueryParams(initialReq.url, initialReq.params) }
  const log = (level: LogLevel, message: string, detail?: string) => onLog?.({ level, message, detail })
  const start = Date.now()

  const headers: HeaderValues = { ...req.headers }

  if (req.authType === 'bearer' && req.authConfig.token) {
    headers['Authorization'] = `Bearer ${req.authConfig.token}`
  } else if (req.authType === 'jwt' && req.authConfig.token) {
    const prefix = req.authConfig.prefix?.trim() || 'Bearer'
    headers['Authorization'] = `${prefix} ${req.authConfig.token}`
  } else if (req.authType === 'oauth2' && req.authConfig.token) {
    headers['Authorization'] = `Bearer ${req.authConfig.token}`
  } else if (req.authType === 'basic' && req.authConfig.username) {
    const encoded = Buffer.from(`${req.authConfig.username}:${req.authConfig.password ?? ''}`).toString('base64')
    headers['Authorization'] = `Basic ${encoded}`
  }

  // NTLM — handled separately, bypasses axios
  if (req.authType === 'ntlm') {
    log('info', `→ ${req.method.toUpperCase()} ${req.url} (NTLM)`)
    return await executeNtlmRequest(req, headers, options)
  }

  let data: unknown = undefined

  const bodyType = req.bodyType

  if ((bodyType === 'raw-json' || bodyType === 'json') && req.body) {
    try { data = JSON.parse(req.body) } catch { data = req.body }
    if (!headers['Content-Type'] && !headers['content-type'])
      headers['Content-Type'] = 'application/json'

  } else if (bodyType === 'raw-javascript' && req.body) {
    data = req.body
    if (!headers['Content-Type'] && !headers['content-type'])
      headers['Content-Type'] = 'application/javascript'

  } else if (bodyType === 'raw-html' && req.body) {
    data = req.body
    if (!headers['Content-Type'] && !headers['content-type'])
      headers['Content-Type'] = 'text/html'

  } else if (bodyType === 'raw-xml' && req.body) {
    data = req.body
    if (!headers['Content-Type'] && !headers['content-type'])
      headers['Content-Type'] = 'application/xml'

  } else if ((bodyType === 'raw-text' || bodyType === 'raw') && req.body) {
    data = req.body
    if (!headers['Content-Type'] && !headers['content-type'])
      headers['Content-Type'] = 'text/plain'

  } else if (bodyType === 'x-www-form-urlencoded' && req.body) {
    const formData = new URLSearchParams()
    try {
      const parsed = JSON.parse(req.body) as Array<{ key: string; value: string; enabled: boolean }>
      for (const { key, value, enabled } of parsed) {
        if (enabled && key) formData.append(key, value)
      }
    } catch {
      req.body.split('&').forEach((pair) => {
        const [k, v] = pair.split('=')
        if (k) formData.append(decodeURIComponent(k), decodeURIComponent(v ?? ''))
      })
    }
    data = formData.toString()
    if (!headers['Content-Type'] && !headers['content-type'])
      headers['Content-Type'] = 'application/x-www-form-urlencoded'

  } else if (bodyType === 'form-data' && req.body) {
    // multipart/form-data — use FormData (Node 18+)
    const formData = new FormData()
    try {
      const parsed = JSON.parse(req.body) as Array<{ key: string; value: string; enabled: boolean; fieldType?: 'text' | 'file' }>
      for (const { key, value, enabled, fieldType } of parsed) {
        if (!enabled || !key) continue
        if (fieldType === 'file') {
          try {
            const fs = require('fs') as typeof import('fs')
            if (fs.existsSync(value)) {
              const stats = fs.statSync(value)
              if (stats.size > 100 * 1024 * 1024) throw new Error('File too large (max 100 MB)')
              const fileBuffer = await require('fs/promises').readFile(value)
              const blob = new Blob([fileBuffer])
              formData.append(key, blob, require('path').basename(value))
              continue
            }
          } catch { /* fall through to text */ }
        }
        formData.append(key, value)
      }
    } catch { /* nothing */ }
    data = formData
    // axios sets the Content-Type including boundary automatically for FormData

  } else if (bodyType === 'graphql' && req.body) {
    try {
      const { query, variables } = JSON.parse(req.body) as { query: string; variables: string }
      const vars = variables ? (() => { try { return JSON.parse(variables) } catch { return undefined } })() : undefined
      data = JSON.stringify({ query, variables: vars })
    } catch {
      data = req.body
    }
    if (!headers['Content-Type'] && !headers['content-type'])
      headers['Content-Type'] = 'application/json'

  } else if (bodyType === 'binary' && req.body) {
    try {
      const fs = require('fs') as typeof import('fs')
      if (fs.existsSync(req.body)) {
        const stats = fs.statSync(req.body)
        if (stats.size > 100 * 1024 * 1024) throw new Error('File too large (max 100 MB)')
        data = await require('fs/promises').readFile(req.body)
      }
    } catch { /* skip */ }
  }

  // Credentials that end up in the URL must not reach the Console.
  const displayUrl = req.url
  if (req.authType === 'apikey') {
    const applied = applyApiKey(req.url, headers, req.authConfig)
    if (applied) {
      req.url = applied.url
      Object.assign(headers, applied.headers)
      log('info', `Auth: ${applied.description}`)
    } else {
      log('warn', 'Auth: API key needs both a name and a value, nothing was added')
    }
  } else if (req.authType === 'awsv4') {
    const { accessKey = '', secretKey = '', sessionToken = '', region = '', service = '' } = req.authConfig
    if (!accessKey || !secretKey || !region || !service) {
      log('warn', 'Auth: AWS Signature V4 needs access key, secret key, region and service, so the request was not signed')
    } else {
      const unsignable = data instanceof FormData
      if (!unsignable && data !== null && typeof data === 'object' && !Buffer.isBuffer(data)) data = JSON.stringify(data)
      // axios re-processes string bodies sent as JSON (trimming, quoting), which would change the signed bytes; Buffers are sent as is.
      if (typeof data === 'string') data = Buffer.from(data, 'utf8')
      try {
        const signed = signAwsV4({
          method: req.method,
          url: req.url,
          headers,
          body: unsignable ? null : (data as string | Buffer | undefined),
          config: { accessKey, secretKey, sessionToken: sessionToken || undefined, region, service },
        })
        Object.assign(headers, signed.headers)
        log('info', `Auth: AWS Signature V4 signed for ${service} in ${region} (access key ${maskTail(accessKey)}; signed headers: ${signed.signedHeaders}; secrets hidden)`)
        if (unsignable) log('warn', 'AWS Signature V4: multipart bodies are sent as UNSIGNED-PAYLOAD')
      } catch (err) {
        log('error', `AWS Signature V4 signing failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  // Cookie values are never logged, only their names. A hand-written Cookie header wins over the jar.
  const manualCookie = findHeader(headers, 'cookie')
  const receivedCookies: ResponseCookie[] = []
  if (manualCookie) {
    log('info', 'Cookie header set on the request: cookies from the jar are not sent')
  } else if (cookieJar?.enabled) {
    const { header, names } = cookieJar.attach(req.url)
    if (header) {
      headers['Cookie'] = header
      log('info', `Cookies: sending ${names.length} from the jar (${names.join(', ')})`)
    }
  }
  const ingest = (url: string, setCookie: string[]) => {
    if (setCookie.length === 0) return
    const stored = cookieJar ? cookieJar.store(url, setCookie) : parseResponseCookies(url, setCookie)
    receivedCookies.push(...stored)
    const kept = stored.filter((c) => !c.rejected && !c.deleted)
    if (kept.length > 0) log('info', `Cookies: ${cookieJar?.enabled ? 'stored' : 'received (jar disabled, not stored)'} ${kept.length} (${describeCookies(kept)})`)
    const removed = stored.filter((c) => c.deleted)
    if (removed.length > 0) log('info', `Cookies: ${cookieJar?.enabled ? 'removed' : 'expired by the response'} ${removed.length} (${describeCookies(removed)})`)
    const dropped = stored.filter((c) => c.rejected)
    if (dropped.length > 0) log('warn', `Cookies: ignored ${dropped.length} (${describeCookies(dropped)})`)
  }

  const tlsSelection: TlsSelection = options.tlsFor?.(req.url) ?? { options: {}, customCaCount: 0 }
  const hasTls = Object.keys(tlsSelection.options).length > 0
  if (tlsSelection.clientCertificate) log('info', `Client certificate: "${tlsSelection.clientCertificate}" presented to ${new URL(req.url).host}`)
  if (tlsSelection.customCaCount > 0 && sslVerification) log('info', `Custom CA certificates: ${tlsSelection.customCaCount} trusted in addition to system roots`)

  let activeProxy: ResolvedProxy | null = null
  const initialIdentity = tlsIdentity(tlsSelection.options as Record<string, unknown>)

  // The agent is built for the first host. After a redirect to another host it must not keep presenting that
  // host's client certificate, and the new host may have its own, so the agent is rebuilt from the new selection.
  const retargetTls = (options: { href?: string; agent?: unknown; agents?: Record<string, unknown> }) => {
    if (!options.href?.startsWith('https:')) return
    const next = options.href ? (tlsFor?.(options.href) ?? { options: {}, customCaCount: 0 }) : tlsSelection
    const nextOptions = next.options as Record<string, unknown>
    if (tlsIdentity(nextOptions) === initialIdentity) return
    const hasNext = Object.keys(nextOptions).length > 0
    const agent = activeProxy?.withTls
      ? activeProxy.withTls(sslVerification, hasNext ? { options: nextOptions, key: tlsIdentity(nextOptions) } : undefined).httpsAgent
      // codeql[js/disabling-certificate-validation] -- intentional: user-controlled dev setting
      : new https.Agent({ rejectUnauthorized: sslVerification, ...next.options })
    options.agent = agent
    options.agents = { ...options.agents, https: agent }
    if (next.clientCertificate) log('info', `Client certificate: "${next.clientCertificate}" presented to ${new URL(options.href).host} after redirect`)
  }

  const config: AxiosRequestConfig = {
    method: req.method,
    url: req.url,
    headers,
    data,
    timeout,
    signal,
    maxRedirects: followRedirects ? maxRedirects : 0,
    validateStatus: () => true,
    beforeRedirect: (options, responseDetails, requestDetails) => {
      retargetTls(options as Parameters<typeof retargetTls>[0])
      const from = requestDetails?.url ?? req.url
      ingest(from, asList(responseDetails.headers['set-cookie']))
      if (manualCookie || !cookieJar?.enabled) return
      const target = (options as { href?: string }).href ?? from
      const headerBag = options.headers as Record<string, string>
      for (const k of Object.keys(headerBag)) if (k.toLowerCase() === 'cookie') delete headerBag[k]
      const { header } = cookieJar.attach(target)
      if (header) headerBag['Cookie'] = header
    },
    // Proxying is resolved explicitly below so it can be logged; stop axios applying env proxies on top.
    proxy: false,
    // codeql[js/disabling-certificate-validation] -- intentional: user-controlled dev setting
    // The body is read incrementally so event streams can be shown live; other responses are buffered below.
    responseType: 'stream',
    httpsAgent: sslVerification && !hasTls ? undefined : new https.Agent({ rejectUnauthorized: sslVerification, ...tlsSelection.options })
  }

  const proxy = await resolveProxy(req.url, {
    rejectUnauthorized: sslVerification,
    tls: hasTls ? { options: tlsSelection.options as Record<string, unknown>, key: tlsIdentity(tlsSelection.options as Record<string, unknown>) } : undefined,
  })
  activeProxy = proxy
  if (proxy) {
    config.httpAgent = proxy.httpAgent
    config.httpsAgent = proxy.httpsAgent
  }

  const connectState: ConnectState = { connecting: false }
  log('info', `→ ${req.method.toUpperCase()} ${displayUrl}`)
  log('info', proxy ? `Proxy: ${proxy.display}` : 'Proxy: none (direct)')

  try {
    const response = await trackConnect(connectState, () => axios(config))
    const responseHeaders: Record<string, string> = {}
    for (const [k, v] of Object.entries(response.headers)) {
      responseHeaders[k] = Array.isArray(v) ? v.join(k.toLowerCase() === 'set-cookie' ? '\n' : ', ') : String(v ?? '')
    }
    const finalUrl = (response.request as { res?: { responseUrl?: string } } | undefined)?.res?.responseUrl ?? req.url
    ingest(finalUrl, asList(response.headers['set-cookie']))

    const kind = streamKindOf(responseHeaders[findHeader(responseHeaders, 'content-type') ?? ''])
    const received = await readBody(response.data, {
      contentType: responseHeaders[findHeader(responseHeaders, 'content-type') ?? ''],
      kind: onStream ? kind : null,
      idleTimeout: timeout,
      signal,
      onStream,
      onLog: log,
      start: () => onStream?.({ type: 'start', kind: kind as StreamKind, status: response.status, statusText: response.statusText, headers: responseHeaders }),
    })
    const duration = Date.now() - start
    const body = received.body
    const size = received.size
    const note = received.cancelled ? ', stopped' : received.error ? `, interrupted: ${received.error}` : ''
    const statusLine = `← ${response.status} ${response.statusText} (${duration}ms, ${formatBytes(size)}${note})`
    if (response.status >= 400 || received.error) log('warn', statusLine)
    else log('info', statusLine)

    return {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
      body,
      duration,
      size,
      cookies: receivedCookies,
      ...(received.binary ? { binary: true } : {}),
      ...(received.truncated ? { bodyTruncated: true } : {}),
      ...(received.rawTruncated ? { bodyTooLarge: true } : { raw: received.raw }),
      finalUrl
    }
  } catch (err: unknown) {
    const duration = Date.now() - start
    const code = (err as { code?: string } | null)?.code
    // When every address of a host fails, Node reports the reasons separately and leaves the message empty
    const reasons = (err as { errors?: Error[]; cause?: { errors?: Error[] } } | null)
    const firstReason = (reasons?.errors ?? reasons?.cause?.errors)?.[0]?.message
    const rawMessage = (err instanceof Error ? err.message : String(err)) || firstReason || code || 'Unknown error'
    const isTimeout = (code === 'ECONNABORTED' || code === 'ETIMEDOUT') && /timeout/i.test(rawMessage)
    const message = isTimeout && connectState.connecting ? `Connect timeout: no connection after ${timeout}ms` : rawMessage
    const shown = proxy ? describeProxyError(message, proxy) : message
    log('error', `Request failed: ${shown}`)
    return {
      status: 0,
      statusText: shown,
      headers: {},
      body: shown,
      duration,
      size: Buffer.byteLength(shown, 'utf8')
    }
  }
}

export type StreamMessage =
  | { type: 'start'; kind: StreamKind; status: number; statusText: string; headers: Record<string, string> }
  | { type: 'events'; events: StreamEvent[] }

/** Response text shown in the viewer is kept up to this size; the live event list and Save are unaffected. */
const MAX_DISPLAY_BODY_BYTES = 5 * 1024 * 1024
/** Exact bytes kept for Save. */
const MAX_RAW_BODY_BYTES = 100 * 1024 * 1024
const EVENT_BATCH_MS = 50

interface ReadResult { body: string; size: number; cancelled?: boolean; error?: string; raw?: Buffer; binary?: boolean; truncated?: boolean; rawTruncated?: boolean }

/** Matches how axios presents buffered bodies: JSON is pretty-printed, anything else is returned as text. */
function formatBuffered(text: string): string {
  if (text === '') return text
  try { return JSON.stringify(JSON.parse(text), null, 2) } catch { return text }
}

const isReadable = (v: unknown): v is Readable => !!v && typeof (v as Readable).on === 'function' && typeof (v as Readable).pipe === 'function'

async function readBody(
  data: unknown,
  opts: { contentType?: string; kind: StreamKind | null; idleTimeout: number; signal?: AbortSignal; onStream?: (m: StreamMessage) => void; onLog: (level: LogLevel, message: string) => void; start: () => void }
): Promise<ReadResult> {
  if (!isReadable(data)) {
    const body = typeof data === 'string' ? data : JSON.stringify(data, null, 2)
    return { body, size: Buffer.byteLength(body, 'utf8') }
  }

  const decoder = new StringDecoder('utf8')
  const streamStart = Date.now()
  let pending: StreamEvent[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  let count = 0
  const flush = () => {
    if (timer) { clearTimeout(timer); timer = null }
    if (pending.length === 0) return
    opts.onStream?.({ type: 'events', events: pending })
    pending = []
  }
  const emit = (e: Omit<StreamEvent, 'index' | 'at'>) => {
    pending.push({ ...e, index: ++count, at: Date.now() - streamStart })
    if (!timer) timer = setTimeout(flush, EVENT_BATCH_MS)
  }
  const parser = opts.kind === 'sse' ? createSseParser(emit) : opts.kind === 'ndjson' ? createNdjsonParser(emit) : null
  if (opts.kind) {
    opts.start()
    opts.onLog('info', `Streaming ${opts.kind === 'sse' ? 'Server-Sent Events' : 'NDJSON'} response`)
  }

  const chunks: string[] = []
  let size = 0
  let kept = 0
  let truncated = false
  const rawChunks: Buffer[] = []
  let rawKept = 0
  let rawTruncated = false
  let binary = isBinaryContentType(opts.contentType)
  let sniffed = binary
  let cancelled = false
  let error: string | undefined

  // axios only guards the body while following redirects, so idle time is enforced here for every response.
  let idleTimer: ReturnType<typeof setTimeout> | null = null
  let timedOut = false
  let lastActivity = Date.now()
  const armIdle = () => {
    lastActivity = Date.now()
    if (idleTimer) clearTimeout(idleTimer)
    if (opts.idleTimeout > 0) idleTimer = setTimeout(() => { timedOut = true; data.destroy() }, opts.idleTimeout)
  }
  armIdle()

  const onAbort = () => { cancelled = true; data.destroy() }
  if (opts.signal?.aborted) onAbort()
  else opts.signal?.addEventListener('abort', onAbort, { once: true })

  try {
    for await (const chunk of data) {
      armIdle()
      const buf = chunk as Buffer
      size += buf.length
      if (!sniffed) { sniffed = true; binary = looksBinary(buf) }
      if (rawKept + buf.length <= MAX_RAW_BODY_BYTES) { rawChunks.push(buf); rawKept += buf.length } else rawTruncated = true
      if (binary) continue
      if (kept >= MAX_DISPLAY_BODY_BYTES && !parser) { truncated = true; continue }
      const text = decoder.write(buf)
      parser?.push(text)
      if (kept < MAX_DISPLAY_BODY_BYTES) {
        chunks.push(text)
        kept += buf.length
      } else truncated = true
    }
    const tail = binary ? '' : decoder.end()
    if (tail) { parser?.push(tail); if (!truncated) chunks.push(tail) }
    parser?.end()
    if (timedOut && !cancelled) error = `timeout of ${opts.idleTimeout}ms exceeded`
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    // With redirects on, axios' own socket timeout can fire a moment before the idle timer above and surfaces as "aborted"
    const abortedWhileIdle = opts.idleTimeout > 0 && /aborted|premature close|socket hang up|ECONNRESET/i.test(message) && Date.now() - lastActivity >= opts.idleTimeout - 50
    if (!cancelled) error = timedOut || abortedWhileIdle ? `timeout of ${opts.idleTimeout}ms exceeded` : message
  } finally {
    if (idleTimer) clearTimeout(idleTimer)
    opts.signal?.removeEventListener('abort', onAbort)
    flush()
  }

  // Cancelling a plain (non-streamed) request should still report as a cancellation.
  if (cancelled && !opts.kind) throw new Error('canceled')
  if (error && !opts.kind) throw new Error(error)
  if (truncated) opts.onLog('warn', `Response body is ${formatBytes(size)}; showing the first ${formatBytes(MAX_DISPLAY_BODY_BYTES)} (Save writes the full body)`)
  if (rawTruncated) opts.onLog('warn', `Response body exceeded ${formatBytes(MAX_RAW_BODY_BYTES)} and cannot be saved`)
  if (binary) opts.onLog('info', `Binary response (${opts.contentType || 'unknown type'}); use Save to write it to a file`)
  const text = chunks.join('')
  return {
    body: opts.kind || truncated ? text : formatBuffered(text),
    size, cancelled, error, binary, truncated, rawTruncated,
    raw: rawTruncated ? undefined : Buffer.concat(rawChunks)
  }
}

async function executeNtlmRequest(
  req: HttpRequest,
  headers: HeaderValues,
  options: { sslVerification?: boolean; followRedirects?: boolean; timeout?: number; signal?: AbortSignal; onLog?: (entry: LogEntry) => void; tlsFor?: (url: string) => TlsSelection }
): Promise<HttpResponse> {
  const start = Date.now()
  const log = (level: LogLevel, message: string) => options.onLog?.({ level, message })

  if (options.signal?.aborted) {
    const msg = 'Request cancelled'
    log('info', msg)
    return { status: 0, statusText: msg, headers: {}, body: msg, duration: Date.now() - start, size: Buffer.byteLength(msg, 'utf8') }
  }

  const httpntlm = require('httpntlm') as Record<string, (opts: Record<string, unknown>, cb: (err: Error | null, res: { statusCode: number; headers: Record<string, string>; body: string }) => void) => void>
  const method = req.method.toLowerCase()
  const fn = httpntlm[method] ?? httpntlm['get']

  const ntlmOpts: Record<string, unknown> = {
    url: req.url,
    username: req.authConfig.username ?? '',
    password: req.authConfig.password ?? '',
    domain: req.authConfig.domain ?? '',
    workstation: req.authConfig.workstation ?? '',
    headers,
    // codeql[js/disabling-certificate-validation] -- intentional: user-controlled dev setting
    rejectUnauthorized: options.sslVerification ?? true,
    ...(options.tlsFor?.(req.url).options ?? {}),
  }
  if (req.body) ntlmOpts['body'] = req.body

  return new Promise((resolve) => {
    const onAbort = () => {
      const msg = 'Request cancelled'
      log('info', msg)
      resolve({ status: 0, statusText: msg, headers: {}, body: msg, duration: Date.now() - start, size: Buffer.byteLength(msg, 'utf8') })
    }

    options.signal?.addEventListener('abort', onAbort, { once: true })

    fn(ntlmOpts, (err, res) => {
      options.signal?.removeEventListener('abort', onAbort)
      if (options.signal?.aborted) return
      const duration = Date.now() - start
      if (err) {
        const msg = err.message
        log('error', `NTLM request failed: ${msg}`)
        resolve({ status: 0, statusText: msg, headers: {}, body: msg, duration, size: Buffer.byteLength(msg, 'utf8') })
        return
      }
      const body = res.body ?? ''
      const size = Buffer.byteLength(body, 'utf8')
      const statusLine = `← ${res.statusCode} (${duration}ms, ${formatBytes(size)})`
      if (res.statusCode >= 400) log('warn', statusLine)
      else log('info', statusLine)
      resolve({
        status: res.statusCode,
        statusText: '',
        headers: res.headers ?? {},
        body,
        duration,
        size
      })
    })
  })
}
