import { ipcMain } from 'electron'
import crypto from 'crypto'
import { queryAll, queryOne, run, runTransaction } from '../database'
import { serializeNetworkSettings } from '../services/network-settings'

const CAMEL_TO_SNAKE: Record<string, string> = {
  name: 'name',
  method: 'method',
  url: 'url',
  params: 'params',
  headers: 'headers',
  bodyType: 'body_type',
  bodyContent: 'body_content',
  authType: 'auth_type',
  authConfig: 'auth_config',
  description: 'description',
  scmPath: 'scm_path',
  scmSha: 'scm_sha',
  isDirty: 'is_dirty',
  sortOrder: 'sort_order',
  folderId: 'folder_id',
  sslVerification: 'ssl_verification',
  protocol: 'protocol',
  protocolConfig: 'protocol_config',
}

type Row = Record<string, unknown>

/** The last deleted requests with their unsaved edits, so a delete can be undone until the app closes. */
const deleted = new Map<string, { request: Row; draft: Row | null }>()
const MAX_DELETED = 50

// Column names come from the rows SQLite returned, never from the renderer
const insertRow = (table: string, row: Row) => ({
  sql: `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`,
  params: Object.values(row),
})

export function registerRequestHandlers(): void {
  ipcMain.handle('postly:requests:list', async (_, args: { folderId: string }) => {
    try {
      return { data: queryAll('SELECT * FROM requests WHERE folder_id = ? ORDER BY sort_order ASC', [args.folderId]) }
    } catch (err) { return { error: String(err) } }
  })

  ipcMain.handle('postly:requests:list-all', async () => {
    try {
      return { data: queryAll('SELECT * FROM requests ORDER BY sort_order ASC') }
    } catch (err) { return { error: String(err) } }
  })

  ipcMain.handle('postly:requests:get', async (_, args: { id: string }) => {
    try {
      return { data: queryOne('SELECT * FROM requests WHERE id = ?', [args.id]) }
    } catch (err) { return { error: String(err) } }
  })

  ipcMain.handle(
    'postly:requests:create',
    async (_, args: { folderId: string; name?: string; method?: string }) => {
      try {
        const id = crypto.randomUUID()
        const now = Date.now()
        run(
          `INSERT INTO requests (id, folder_id, name, method, url, params, headers, body_type, body_content, auth_type, auth_config, is_dirty, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, '', '[]', '[]', 'none', '', 'inherit', '{}', 0, 0, ?, ?)`,
          [id, args.folderId, args.name ?? 'New Request', args.method ?? 'GET', now, now]
        )
        return { data: queryOne('SELECT * FROM requests WHERE id = ?', [id]) }
      } catch (err) { return { error: String(err) } }
    }
  )

  ipcMain.handle('postly:requests:update', async (_, args: Record<string, unknown>) => {
    try {
      const id = args['id'] as string
      const fields: string[] = []
      const values: unknown[] = []

      for (const [camel, snake] of Object.entries(CAMEL_TO_SNAKE)) {
        if (args[camel] !== undefined) { fields.push(`${snake} = ?`); values.push(args[camel]) }
      }
      if (args['networkSettings'] !== undefined) { fields.push('network_settings = ?'); values.push(serializeNetworkSettings(args['networkSettings'])) }
      if (fields.length === 0) return { data: true }

      fields.push('updated_at = ?')
      values.push(Date.now(), id)
      run(`UPDATE requests SET ${fields.join(', ')} WHERE id = ?`, values)
      return { data: true }
    } catch (err) { return { error: String(err) } }
  })

  ipcMain.handle('postly:requests:delete', async (_, args: { id: string }) => {
    try {
      const request = queryOne<Row>('SELECT * FROM requests WHERE id = ?', [args.id])
      const draft = queryOne<Row>('SELECT * FROM request_drafts WHERE request_id = ?', [args.id])
      run('DELETE FROM requests WHERE id = ?', [args.id])
      run('DELETE FROM request_drafts WHERE request_id = ?', [args.id])
      if (request) {
        deleted.set(args.id, { request, draft })
        if (deleted.size > MAX_DELETED) deleted.delete(deleted.keys().next().value as string)
      }
      return { data: true }
    } catch (err) { return { error: String(err) } }
  })

  ipcMain.handle('postly:requests:restore', async (_, args: { id: string }) => {
    try {
      const found = deleted.get(args.id)
      if (!found) return { error: 'This request can no longer be restored' }
      if (!queryOne('SELECT id FROM folders WHERE id = ?', [found.request.folder_id])) return { error: 'The folder of this request was deleted' }
      runTransaction([insertRow('requests', found.request), ...(found.draft ? [insertRow('request_drafts', found.draft)] : [])])
      deleted.delete(args.id)
      return { data: true }
    } catch (err) { return { error: String(err) } }
  })

  ipcMain.handle('postly:requests:mark-dirty', async (_, args: { id: string; isDirty: boolean }) => {
    try {
      run('UPDATE requests SET is_dirty = ?, updated_at = ? WHERE id = ?',
        [args.isDirty ? 1 : 0, Date.now(), args.id])
      return { data: true }
    } catch (err) { return { error: String(err) } }
  })
}
