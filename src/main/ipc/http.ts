import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { queryAll, queryOne } from '../database'
import { executeRequest, HttpRequest, LogEntry, type CookieJarHook } from '../services/http-executor'
import { activeEnvKey, loadCookies, saveCookies } from '../services/cookie-store'
import { applySetCookies, cookieHeaderFor, parseResponseCookies } from '../services/cookie-jar'
import { getValidTokenForConfig, authorizeInline } from '../services/oauth'
import { getGeneralSettings } from './settings-utils'
import { recordHistory } from '../services/history'
import { createDynamicVariables, summarizeResolutions } from '../../shared/variables'
import { graphqlBody, graphqlVariablesError } from '../../shared/graphql'
import { variableValues } from '../services/variable-store'
import { activeEnvironment } from '../services/variable-scopes'
import { createSubstitution, substituteBody, substituteRecord } from '../services/request-variables'
import { tlsSelectionFor } from './certificates'
import { runExtraction, type ExtractRule } from '../../shared/extract'
import { applyExtraction, guardedRegex } from '../services/extract-apply'
import { storeResponseBody } from '../services/response-store'
import { parseNetworkSettings, resolveNetwork } from '../services/network-settings'
import { fillPathParams, pathParamNames } from '../../shared/request-url'
import { collectLocalFilePaths, confirmLocalFileReads } from '../services/file-access'

type LogLevel = 'info' | 'warn' | 'error'

type FolderLineageRow = {
  id: string
  name: string
  parent_id: string | null
  auth_type: string | null
  auth_config: string | null
  ssl_verification: string | null
  network_settings: string | null
  integration_id: string | null
}

type ExecuteHttpRequest = HttpRequest & { requestId?: string }

const activeAbortControllers = new Map<string, {
  controller: AbortController
  senderId: number | null
  requestId: string | null
}>()
let anonymousAbortRequestId = 0

function registerAbortController(senderId: number | null, requestId: string | undefined, controller: AbortController): string {
  const controllerRequestId = requestId ?? `__anonymous__:${++anonymousAbortRequestId}`
  const key = `${senderId ?? 'unknown'}:${controllerRequestId}`
  activeAbortControllers.set(key, { controller, senderId, requestId: requestId ?? null })
  return key
}

function clearAbortController(key: string): void {
  activeAbortControllers.delete(key)
}

function abortMatchingRequests(senderId?: number | null, requestId?: string): void {
  for (const [key, entry] of activeAbortControllers) {
    if (senderId !== undefined && entry.senderId !== senderId) continue
    if (requestId !== undefined && entry.requestId !== requestId) continue
    entry.controller.abort()
    activeAbortControllers.delete(key)
  }
}

function protocolOf(req: HttpRequest): string {
  return (req as HttpRequest & { protocol?: string }).protocol ?? 'http'
}

function safeParseJSON<T>(value: unknown, fallback: T): T {
  if (typeof value === 'string') {
    try { return JSON.parse(value) as T } catch { return fallback }
  }
  if (value != null) return value as T
  return fallback
}

function formatExpiry(expiresAt: number | undefined): string {
  if (!expiresAt) return 'no expiry info'
  const diffMs = expiresAt - Date.now()
  if (diffMs <= 0) return 'expired'
  const mins = Math.floor(diffMs / 60000)
  if (mins < 60) return `expires in ${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `expires in ${hours}h ${mins % 60}m`
  return `expires in ${Math.floor(hours / 24)}d`
}

/** Returns all folders from the given folder up to the root, ordered nearest-first (depth ASC). */
function getFolderLineage(folderId?: string): FolderLineageRow[] {
  if (!folderId) return []
  return queryAll<FolderLineageRow>(
    `WITH RECURSIVE lineage AS (
       SELECT id, parent_id, name, auth_type, auth_config, ssl_verification, network_settings, integration_id, 0 AS depth
       FROM folders
       WHERE id = ?
       UNION ALL
       SELECT f.id, f.parent_id, f.name, f.auth_type, f.auth_config, f.ssl_verification, f.network_settings, f.integration_id, lineage.depth + 1
       FROM folders f
       JOIN lineage ON lineage.parent_id = f.id
     )
     SELECT id, parent_id, name, auth_type, auth_config, ssl_verification, network_settings, integration_id
     FROM lineage
     ORDER BY depth ASC`,
    [folderId]
  )
}

function buildCookieHook(enabled: boolean): CookieJarHook {
  if (!enabled) {
    return { enabled, attach: () => ({ header: '', names: [] }), store: (url, setCookie) => parseResponseCookies(url, setCookie) }
  }
  const envKey = activeEnvKey()
  return {
    enabled,
    attach: (url) => cookieHeaderFor(loadCookies(envKey), url),
    store: (url, setCookie) => {
      const result = applySetCookies(loadCookies(envKey), url, setCookie)
      if (result.changed) saveCookies(envKey, result.rows)
      return result.stored
    },
  }
}

/** Runs post-response rules. Whatever happens here, the request itself still succeeds. */
function extractFromResponse(
  rules: ExtractRule[] | undefined,
  response: Awaited<ReturnType<typeof executeRequest>>,
  envId: string | null,
  collectionId: string | null,
  log: (level: LogLevel, message: string, detail?: string) => void
): { variable: string; scope: string }[] {
  if (!rules || rules.length === 0) return []
  try {
    const outcomes = applyExtraction(runExtraction(rules, response, guardedRegex), { envId, collectionId })
    for (const o of outcomes) {
      if (o.ok) log('info', `Extract: ${o.variable} ← ${o.display ?? ''} (${o.scope})`)
      else log('warn', `Extract: ${o.variable || '(no name)'} not set — ${o.error ?? 'unknown reason'}`)
    }
    return outcomes.filter((o) => o.ok).map((o) => ({ variable: o.variable, scope: o.scope }))
  } catch (err) {
    log('warn', `Extract: skipped — ${String(err)}`)
    return []
  }
}

export function registerHttpHandlers(): void {
  ipcMain.handle('postly:http:cancel', (event, args?: { requestId?: string }) => {
    const senderId = 'sender' in event && event.sender ? event.sender.id : undefined
    abortMatchingRequests(senderId, args?.requestId)
  })

  ipcMain.handle('postly:http:execute', async (event: IpcMainInvokeEvent, req: ExecuteHttpRequest) => {
    const logs: LogEntry[] = []
    const log = (level: LogLevel, message: string, detail?: string) => logs.push({ level, message, detail })
    let abortControllerKey: string | null = null

    try {
      const activeEnv = activeEnvironment()
      if (activeEnv) {
        const count = Object.keys(activeEnv.values).length
        log('info', `Environment: "${activeEnv.name}" (${count} variable${count !== 1 ? 's' : ''})`)
      } else {
        log('info', 'No active environment')
      }

      const lineage = getFolderLineage(req.folderId)
      const rootFolder = lineage.find((f) => !f.parent_id)

      const { sub, resolutions } = createSubstitution(
        {
          global: variableValues('global'),
          collection: rootFolder ? variableValues('collection', rootFolder.id) : {},
          environment: activeEnv?.values ?? {},
        },
        createDynamicVariables()
      )

      let resolvedAuthType = req.authType
      let resolvedAuthConfig = req.authConfig
      let authSource = 'request'

      const shouldInherit = (t: string) => t === 'inherit' || !t

      if (shouldInherit(resolvedAuthType) && lineage.length > 0) {
        // Walk up from the direct folder to the root — use the nearest ancestor with explicit auth
        const inheritedIdx = lineage.findIndex((f) => f.auth_type && !shouldInherit(f.auth_type))
        const inherited = inheritedIdx >= 0 ? lineage[inheritedIdx] : null
        if (inherited) {
          resolvedAuthType = inherited.auth_type ?? 'none'
          resolvedAuthConfig = safeParseJSON(inherited.auth_config, {})
          // depth 0 = direct folder of the request; root ancestors (parent_id IS NULL, depth > 0) = "collection"
          const isDirectFolder = inheritedIdx === 0
          authSource = (isDirectFolder || inherited.parent_id) ? `folder "${inherited.name}"` : `collection "${inherited.name}"`
        } else if (rootFolder?.integration_id) {
          const integration = queryOne<Record<string, unknown>>('SELECT * FROM integrations WHERE id = ?', [rootFolder.integration_id])
          if (integration?.token) {
            resolvedAuthType = 'bearer'
            resolvedAuthConfig = { token: integration.token as string }
            authSource = `integration "${integration.name as string}"`
          }
        }
      }

      if (shouldInherit(resolvedAuthType)) {
        resolvedAuthType = 'none'
        resolvedAuthConfig = {}
        log('info', 'Auth: none')
      } else if (authSource === 'request') {
        log('info', `Auth: ${resolvedAuthType}`)
      } else {
        log('info', `Auth: ${resolvedAuthType} (inherited from ${authSource})`)
      }

      const generalSettings = getGeneralSettings()
      let sslVerification = generalSettings.sslVerification

      const shouldInheritSsl = (v: string | undefined) => !v || v === 'inherit'
      let resolvedSsl: string | undefined = req.sslVerification
      let sslSource = 'global setting'
      if (shouldInheritSsl(resolvedSsl) && lineage.length > 0) {
        // Walk up from the direct folder to the root — use the nearest ancestor with explicit ssl
        const inheritedSsl = lineage.find((f) => f.ssl_verification && !shouldInheritSsl(f.ssl_verification))
        if (inheritedSsl) {
          resolvedSsl = inheritedSsl.ssl_verification ?? undefined
          sslSource = inheritedSsl.parent_id ? `folder "${inheritedSsl.name}"` : `collection "${inheritedSsl.name}"`
        }
      }
      if (resolvedSsl === 'enabled') sslVerification = true
      else if (resolvedSsl === 'disabled') { sslVerification = false; sslSource = resolvedSsl === req.sslVerification ? 'request' : sslSource }

      if (!sslVerification) log('warn', `SSL verification disabled (${sslSource})`)

      const network = resolveNetwork(
        { timeout: generalSettings.defaultTimeout, followRedirects: generalSettings.followRedirects },
        [
          { label: 'request', settings: parseNetworkSettings(req.networkSettings) },
          ...lineage.map((f) => ({
            label: f.parent_id ? `folder "${f.name}"` : `collection "${f.name}"`,
            settings: parseNetworkSettings(f.network_settings),
          })),
        ]
      )
      const { timeout, followRedirects, maxRedirects } = network
      log('info', `Timeout: ${timeout}ms (${network.sources.timeout})`)
      log('info', followRedirects
        ? `Following redirects: up to ${maxRedirects} (${network.sources.followRedirects === network.sources.maxRedirects ? network.sources.followRedirects : `follow: ${network.sources.followRedirects}, limit: ${network.sources.maxRedirects}`})`
        : `Following redirects: disabled (${network.sources.followRedirects})`)

      resolvedAuthConfig = substituteRecord(resolvedAuthConfig, sub)

      if (resolvedAuthType === 'oauth2') {
        const cfg = {
          id: '',
          name: 'inline',
          grantType: resolvedAuthConfig.grantType ?? 'authorization_code',
          clientId: resolvedAuthConfig.clientId ?? '',
          clientSecret: resolvedAuthConfig.clientSecret || undefined,
          authUrl: resolvedAuthConfig.authUrl || undefined,
          tokenUrl: resolvedAuthConfig.tokenUrl ?? '',
          scopes: resolvedAuthConfig.scopes ?? '',
          redirectUri: resolvedAuthConfig.redirectUri ?? '',
          extraParams: resolvedAuthConfig.extraParams
            ? (() => { try { return JSON.parse(resolvedAuthConfig.extraParams) as Record<string, string> } catch { return undefined } })()
            : undefined,
        }
        if (!cfg.clientId || !cfg.tokenUrl) {
          log('error', 'OAuth 2.0: clientId and tokenUrl are required')
          return { error: 'OAuth 2.0: clientId and tokenUrl are required.', logs }
        }
        if (cfg.grantType === 'authorization_code' && !cfg.redirectUri) {
          log('error', 'OAuth 2.0: redirectUri is required for authorization_code flow')
          return { error: 'OAuth 2.0: redirectUri is required for authorization_code flow.', logs }
        }
        let token = await getValidTokenForConfig(cfg, sslVerification)
        if (token) {
          log('info', `OAuth: using cached token (${formatExpiry(token.expiresAt ?? undefined)})`)
        } else {
          log('info', 'OAuth: no cached token — starting authorization flow')
          try { token = await authorizeInline(cfg, sslVerification) } catch (e) {
            log('error', `OAuth authorization failed: ${String(e)}`)
            return { error: `OAuth authorization failed: ${String(e)}`, logs }
          }
          if (token) log('info', `OAuth: new token obtained (${formatExpiry(token.expiresAt ?? undefined)})`)
        }
        if (token) {
          resolvedAuthType = 'bearer'
          resolvedAuthConfig = { token: token.accessToken }
        } else {
          log('error', 'OAuth: no valid token — please authorize in the Auth tab')
          return { error: 'OAuth: no valid token. Please authorize in the Auth tab.', logs }
        }
      }

      const graphql = req.graphql && {
        query: sub(req.graphql.query),
        variables: sub(req.graphql.variables ?? ''),
        operationName: sub(req.graphql.operationName ?? ''),
      }
      const interpolatedReq: HttpRequest = {
        ...req,
        authType: resolvedAuthType,
        authConfig: resolvedAuthConfig,
        url: sub(fillPathParams(req.url, req.pathParams ?? {}, (value) => encodeURIComponent(sub(value)))),
        params: req.params?.map(([k, v]) => [sub(k), sub(v)]),
        headers: substituteRecord(req.headers, sub),
        body: graphql ? graphqlBody(graphql) : substituteBody(req.bodyType, req.body, sub),
      }

      const { resolved, unresolved } = summarizeResolutions(resolutions())
      if (resolved) log('info', `Variables: ${resolved}`)
      if (unresolved.length > 0) log('warn', `Unresolved variables left as written: ${unresolved.join(', ')}`)

      const unfilled = req.pathParams ? pathParamNames(req.url).filter((name) => !req.pathParams?.[name]) : []
      if (unfilled.length > 0) log('warn', `Path parameters without a value were sent as written: ${unfilled.map((name) => `:${name}`).join(', ')}`)

      const variablesError = graphqlVariablesError(graphql?.variables)
      if (variablesError) {
        log('error', `Request not sent: ${variablesError}`)
        return { error: variablesError, logs }
      }

      const localFiles = collectLocalFilePaths(interpolatedReq)
      if (localFiles.length > 0 && !(await confirmLocalFileReads(localFiles, interpolatedReq.url, event.sender))) {
        log('warn', 'Request not sent: local file upload was not approved')
        return { error: 'Request cancelled: uploading local files was not approved.', logs }
      }

      const cookieJar = buildCookieHook(generalSettings.cookiesEnabled !== false)
      if (!cookieJar.enabled) log('info', 'Cookie jar: disabled')

      const controller = new AbortController()
      abortControllerKey = registerAbortController(event.sender.id, req.requestId, controller)
      const { raw, finalUrl, ...response } = await executeRequest(interpolatedReq, {
        sslVerification, followRedirects, maxRedirects, timeout, cookieJar, tlsFor: tlsSelectionFor,
        signal: controller.signal,
        onStream: (message) => { if (!event.sender.isDestroyed()) event.sender.send('postly:http:stream', { ...message, requestId: req.requestId }) },
        onLog: (entry) => log(entry.level, entry.message, entry.detail)
      })
      try {
        recordHistory(
          { ...req, protocol: protocolOf(req) },
          response,
          { enabled: generalSettings.historyEnabled ?? true, limit: generalSettings.historyLimit ?? 500 }
        )
      } catch (err) {
        log('warn', `Could not record history: ${String(err)}`)
      }
      const extracted = extractFromResponse(req.extractRules, response, activeEnv?.id ?? null, rootFolder?.id ?? null, log)
      const bodyId = raw ? storeResponseBody({ raw, headers: response.headers, url: finalUrl ?? req.url }) : undefined
      return { data: { ...response, bodyId, logs, extracted, ...(unresolved.length > 0 && { unresolved }) } }
    } catch (err) {
      log('error', `Unexpected error: ${String(err)}`)
      return { error: String(err), logs }
    } finally {
      if (abortControllerKey) clearAbortController(abortControllerKey)
    }
  })
}
