import { ipcMain } from 'electron'
import crypto from 'crypto'
import { queryAll, queryOne, run, runTransaction } from '../database'
import { startGitHubOAuth, startGitLabOAuth, requestGitHubDeviceCode, pollGitHubDeviceToken, requestGitLabDeviceCode, pollGitLabDeviceToken } from '../services/scm-oauth'
import { testConnectivity } from '../services/git-local'
import { authenticateWithBackstage, authenticateWithBackstageGuest, syncCatalog } from '../services/backstage'
import type { BackstageSettings } from '../services/backstage'
import { signInWithBackstageOAuth } from '../services/backstage-oauth'
import { refreshIntegrationToken, saveOAuthTokens, signOutBackstageOAuth, withBackstageAccessToken } from '../services/backstage-session'
import { openExternalSafe } from '../security'

// Temporary store for in-progress device flows (integrationId → DeviceCodeInfo)
const pendingDeviceFlows = new Map<string, { deviceCode: string; interval: number; expiresIn: number; clientId: string; baseUrl: string; type: string }>()

type Res = { data?: unknown; error?: string; syncResult?: unknown; syncError?: string }

const SECRET_COLUMNS = ['token', 'client_secret'] as const
/** Secrets the renderer has no use for even as a has_* flag. */
const HIDDEN_COLUMNS = ['refresh_token'] as const

/**
 * Strips credentials before a row crosses the IPC boundary. The renderer only learns
 * whether a secret exists; main-process services read the real values from the DB.
 */
export function toPublicIntegration<T extends Record<string, unknown> | null | undefined>(row: T): T {
  if (!row) return row
  const out: Record<string, unknown> = { ...row }
  for (const col of SECRET_COLUMNS) {
    out[`has_${col}`] = typeof out[col] === 'string' && out[col] !== ''
    delete out[col]
  }
  for (const col of HIDDEN_COLUMNS) delete out[col]
  return out as T
}

function publicIntegration(id: string): Record<string, unknown> | null | undefined {
  return toPublicIntegration(queryOne<Record<string, unknown>>('SELECT * FROM integrations WHERE id = ?', [id]))
}

export function registerIntegrationHandlers(): void {
  ipcMain.handle('postly:integrations:list', async () => {
    try {
      return { data: queryAll<Record<string, unknown>>('SELECT * FROM integrations ORDER BY created_at ASC').map(toPublicIntegration) }
    } catch (err) { return { error: String(err) } }
  })

  ipcMain.handle('postly:integrations:create', async (_, args: CreateIntegrationArgs) => createIntegration(args))

  ipcMain.handle('postly:integrations:update', async (_, args: { id: string; [key: string]: unknown }) => {
    try {
      const allowed = ['name', 'base_url', 'client_id', 'client_secret', 'repo', 'branch', 'token', 'connected_user', 'status', 'error_message', 'ssl_verification']
      const fields: string[] = []
      const values: unknown[] = []
      for (const key of allowed) {
        const camel = key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
        if (args[key] !== undefined) { fields.push(`${key} = ?`); values.push(args[key]) }
        else if (args[camel] !== undefined) { fields.push(`${key} = ?`); values.push(args[camel]) }
      }
      if (fields.length === 0) return { data: true }
      await endOAuthSessionIfRetargeted(args.id, args.base_url ?? args.baseUrl, args.client_id ?? args.clientId)
      fields.push('updated_at = ?'); values.push(Date.now(), args.id)
      run(`UPDATE integrations SET ${fields.join(', ')} WHERE id = ?`, values)
      return { data: true }
    } catch (err) { return { error: String(err) } }
  })

  ipcMain.handle('postly:integrations:delete', async (_, args: { id: string }) => {
    try {
      const row = queryOne<Record<string, unknown>>('SELECT type, client_id FROM integrations WHERE id = ?', [args.id])
      if (row?.type === 'backstage' && row.client_id === 'oauth') await signOutBackstageOAuth(args.id)
      const collections = 'SELECT id FROM folders WHERE integration_id = ?'
      runTransaction([
        { sql: `DELETE FROM variables WHERE scope = 'collection' AND owner_id IN (${collections})`, params: [args.id] },
        { sql: 'DELETE FROM folders WHERE integration_id = ?', params: [args.id] },
        { sql: 'DELETE FROM integrations WHERE id = ?', params: [args.id] },
      ])
      return { data: true }
    } catch (err) { return { error: String(err) } }
  })

  ipcMain.handle('postly:integrations:connect', async (_, args: { id: string }) => connectIntegration(args))

  ipcMain.handle('postly:integrations:disconnect', async (_, args: { id: string }) => {
    try {
      const row = queryOne<Record<string, unknown>>('SELECT type, client_id FROM integrations WHERE id = ?', [args.id])
      if (row?.type === 'backstage' && row.client_id === 'oauth') await signOutBackstageOAuth(args.id)
      run('UPDATE integrations SET token = ?, connected_user = ?, status = ?, updated_at = ? WHERE id = ?',
        ['', '', 'disconnected', Date.now(), args.id])
      return { data: true }
    } catch (err) { return { error: String(err) } }
  })

  // ── Device Flow ──────────────────────────────────────────────────────────────

  ipcMain.handle('postly:integrations:device-init', async (_, args: { id: string }) => {
    try {
      const integration = queryOne<Record<string, unknown>>('SELECT * FROM integrations WHERE id = ?', [args.id])
      if (!integration) return { error: 'Integration not found' }

      const type = integration.type as string
      const baseUrl = integration.base_url as string
      const clientId = integration.client_id as string

      if (!clientId) return { error: 'Client ID is required for Device Flow' }

      let info
      if (type === 'github') info = await requestGitHubDeviceCode({ baseUrl, clientId })
      else if (type === 'gitlab') info = await requestGitLabDeviceCode({ baseUrl, clientId })
      else return { error: 'Device flow not supported for this integration type' }

      pendingDeviceFlows.set(args.id, { deviceCode: info.deviceCode, interval: info.interval, expiresIn: info.expiresIn, clientId, baseUrl, type })

      return { data: { userCode: info.userCode, verificationUri: info.verificationUri, expiresIn: info.expiresIn } }
    } catch (err) { return { error: String(err) } }
  })

  ipcMain.handle('postly:integrations:device-poll', async (_, args: { id: string }) => {
    try {
      const pending = pendingDeviceFlows.get(args.id)
      if (!pending) return { error: 'No pending device flow for this integration' }

      let token = '', connectedUserJson = ''

      if (pending.type === 'github') {
        const result = await pollGitHubDeviceToken({ baseUrl: pending.baseUrl, clientId: pending.clientId, deviceCode: pending.deviceCode, interval: pending.interval, expiresIn: pending.expiresIn })
        token = result.token
        connectedUserJson = JSON.stringify(result.user)
      } else if (pending.type === 'gitlab') {
        const result = await pollGitLabDeviceToken({ baseUrl: pending.baseUrl, clientId: pending.clientId, deviceCode: pending.deviceCode, interval: pending.interval, expiresIn: pending.expiresIn })
        token = result.token
        connectedUserJson = JSON.stringify(result.user)
      }

      pendingDeviceFlows.delete(args.id)
      run('UPDATE integrations SET token = ?, connected_user = ?, status = ?, error_message = ?, updated_at = ? WHERE id = ?',
        [token, connectedUserJson, 'connected', '', Date.now(), args.id])
      return { data: publicIntegration(args.id) }
    } catch (err) {
      pendingDeviceFlows.delete(args.id)
      run('UPDATE integrations SET status = ?, error_message = ?, updated_at = ? WHERE id = ?',
        ['error', String(err), Date.now(), args.id])
      return { error: String(err) }
    }
  })
}

/**
 * OAuth tokens belong to the server that issued them. When an edit points the
 * source at another URL or sign-in method, revoke and forget them first (while
 * the row still has the old URL), so a reconnect can't send them elsewhere.
 */
async function endOAuthSessionIfRetargeted(id: string, baseUrl: unknown, clientId: unknown): Promise<void> {
  if (baseUrl === undefined && clientId === undefined) return
  const row = queryOne<Record<string, unknown>>('SELECT type, base_url, client_id FROM integrations WHERE id = ?', [id])
  if (row?.type !== 'backstage' || row.client_id !== 'oauth') return
  const retargeted = (baseUrl !== undefined && baseUrl !== row.base_url) || (clientId !== undefined && clientId !== 'oauth')
  if (!retargeted) return
  await signOutBackstageOAuth(id)
  run('UPDATE integrations SET connected_user = ?, status = ?, updated_at = ? WHERE id = ?', ['', 'disconnected', Date.now(), id])
}

/**
 * OAuth sign-in for a Backstage source: reuses the stored refresh token when it
 * still works (no browser round-trip on reconnect), otherwise runs the
 * authorization code + PKCE flow in the system browser.
 */
async function connectBackstageOAuth(
  integration: Record<string, unknown>,
  options: { sslVerification: boolean },
): Promise<{ token: string; user: { name: string } }> {
  const id = integration.id as string
  if (integration.refresh_token) {
    try {
      const token = await refreshIntegrationToken(id)
      const user = parseConnectedUserName(integration.connected_user)
      return { token, user: { name: user ?? 'Backstage user' } }
    } catch { /* fall through to an interactive sign-in */ }
  }
  const { tokens, user } = await signInWithBackstageOAuth(integration.base_url as string, {
    sslVerification: options.sslVerification,
    openInBrowser: (url) => openExternalSafe(url),
  })
  saveOAuthTokens(id, tokens)
  return { token: tokens.accessToken, user }
}

function parseConnectedUserName(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw) return undefined
  try {
    const name = (JSON.parse(raw) as { name?: unknown }).name
    return typeof name === 'string' && name ? name : undefined
  } catch { return undefined }
}

export interface CreateIntegrationArgs {
  type: string; name: string; baseUrl: string; clientId?: string; clientSecret?: string; repo?: string; branch?: string
}

export async function createIntegration(args: CreateIntegrationArgs): Promise<Res> {
  try {
    if (args.repo) {
      let isValidRepoUrl = false
      try { new URL(args.repo); isValidRepoUrl = true } catch { /* not an http(s) url */ }
      if (!isValidRepoUrl) isValidRepoUrl = /^git@[^:]+:[^/]+\/.+/.test(args.repo)
      if (!isValidRepoUrl) return { error: 'Invalid repository URL' }
    }
    if (args.baseUrl) {
      try { new URL(args.baseUrl) } catch {
        return { error: 'Invalid base URL' }
      }
    }
    const id = crypto.randomUUID()
    const now = Date.now()
    run(`INSERT INTO integrations (id, type, name, base_url, client_id, client_secret, repo, branch, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'disconnected', ?, ?)`,
      [id, args.type, args.name, args.baseUrl, args.clientId ?? '', args.clientSecret ?? '', args.repo ?? '', args.branch ?? 'main', now, now])
    return { data: publicIntegration(id) }
  } catch (err) { return { error: String(err) } }
}

/** Connects (signs in to) an integration; for Backstage also syncs the catalog. Shared by IPC and deep links. */
export async function connectIntegration(args: { id: string }): Promise<Res> {
  try {
    const integration = queryOne<Record<string, unknown>>('SELECT * FROM integrations WHERE id = ?', [args.id])
    if (!integration) return { error: 'Integration not found' }

    const type = integration.type as string
    let token = '', connectedUserJson = ''
    let authProvider = 'token'

    if (type === 'git') {
      // Uses system git credentials — test connectivity and detect default branch
      const { name, defaultBranch } = await testConnectivity(integration.repo as string)
      connectedUserJson = JSON.stringify({ name, avatarUrl: '' })
      token = ''
      // Store the detected default branch so discoverAndImport uses the right one
      run('UPDATE integrations SET branch = ?, updated_at = ? WHERE id = ?',
        [defaultBranch, Date.now(), args.id])
    } else if (type === 'github') {
      const result = await startGitHubOAuth({
        baseUrl: integration.base_url as string,
        clientId: integration.client_id as string,
        clientSecret: integration.client_secret as string,
      })
      token = result.token
      connectedUserJson = JSON.stringify(result.user)
    } else if (type === 'gitlab') {
      const result = await startGitLabOAuth({
        baseUrl: integration.base_url as string,
        clientId: integration.client_id as string,
      })
      token = result.token
      connectedUserJson = JSON.stringify(result.user)
    } else if (type === 'backstage') {
      // client_id stores the auth_provider ('token'|'guest'|'gitlab'|'github'|'google'|'oauth')
      const ALLOWED_BS_PROVIDERS = ['token', 'guest', 'gitlab', 'github', 'google', 'oauth'] as const
      type BsProvider = typeof ALLOWED_BS_PROVIDERS[number]
      const raw = (integration.client_id as string) || 'token'
      authProvider = ALLOWED_BS_PROVIDERS.includes(raw as BsProvider) ? raw : 'token'
      const baseUrl = integration.base_url as string
      const sslVerification = (integration.ssl_verification as string) !== 'disabled'

      if (authProvider === 'oauth') {
        const result = await connectBackstageOAuth(integration, { sslVerification })
        token = result.token
        connectedUserJson = JSON.stringify({ name: result.user.name, avatarUrl: '' })
      } else if (authProvider === 'guest') {
        const result = await authenticateWithBackstageGuest(baseUrl, { sslVerification })
        token = result.token
        connectedUserJson = JSON.stringify({ name: result.user.name, avatarUrl: result.user.picture ?? '' })
      } else if (authProvider !== 'token') {
        const result = await authenticateWithBackstage(baseUrl, authProvider)
        token = result.token
        connectedUserJson = JSON.stringify({ name: result.user.name, avatarUrl: result.user.picture ?? '' })
      } else {
        token = (integration.token as string) ?? ''
        connectedUserJson = JSON.stringify({ name: 'Backstage', avatarUrl: '' })
      }
    }

    run('UPDATE integrations SET token = ?, connected_user = ?, status = ?, error_message = ?, updated_at = ? WHERE id = ?',
      [token, connectedUserJson, 'connected', '', Date.now(), args.id])

    // For Backstage, immediately sync the catalog with the fresh token
    if (type === 'backstage') {
      const sslVerification = (integration.ssl_verification as string) !== 'disabled'
      try {
        const settings = { baseUrl: integration.base_url as string, token, integrationId: args.id, autoSync: false, authProvider: authProvider as BackstageSettings['authProvider'], sslVerification }
        const syncResult = authProvider === 'oauth'
          ? await withBackstageAccessToken(args.id, (fresh) => syncCatalog({ ...settings, token: fresh }))
          : await syncCatalog(settings)
        return { data: publicIntegration(args.id), syncResult }
      } catch (syncErr) {
        run('UPDATE integrations SET error_message = ?, updated_at = ? WHERE id = ?',
          [String(syncErr), Date.now(), args.id])
        return { data: publicIntegration(args.id), syncError: String(syncErr) }
      }
    }

    return { data: publicIntegration(args.id) }
  } catch (err) {
    run('UPDATE integrations SET status = ?, error_message = ?, updated_at = ? WHERE id = ?',
      ['error', String(err), Date.now(), args.id])
    return { error: String(err) }
  }
}
