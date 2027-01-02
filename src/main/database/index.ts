import initSqlJs, { Database, SqlJsStatic } from 'sql.js'
import { app, safeStorage } from 'electron'
import path from 'path'
import fs from 'fs'
import { migrations } from './migrations'
import { encryptDb, decryptDb, isEncrypted, isEncryptionPending } from './db-crypto'

let db: Database
let SQL: SqlJsStatic
let dbPath: string
export const PERSIST_DEBOUNCE_MS = 250
const ENCRYPT_RETRY_MS = 5_000

/** What was last written, not what should have been: the OS key can get saved in the middle of a write. */
let plaintextOnDisk = false

let sqlJsPromise: Promise<SqlJsStatic> | null = null
let deferredPersistTimer: ReturnType<typeof setTimeout> | null = null

/** Start compiling the sql.js WASM early so it overlaps with app/window startup. */
export function preloadSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    // Locate the WASM file next to the sql.js JS module
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    sqlJsPromise = initSqlJs({ locateFile: (f) => path.join(sqlJsDir, f) })
    sqlJsPromise.catch(() => { sqlJsPromise = null })
  }
  return sqlJsPromise
}

export async function initDatabase(): Promise<void> {
  dbPath = path.join(app.getPath('userData'), 'postly.db')
  SQL = await preloadSqlJs()

  // Plaintext or brand-new files are always rewritten so they get encrypted/created.
  let needsPersist = true
  plaintextOnDisk = false
  if (fs.existsSync(dbPath)) {
    const raw = fs.readFileSync(dbPath)
    needsPersist = !isEncrypted(raw)
    db = new SQL.Database(decryptDb(raw))
  } else {
    db = new SQL.Database()
  }
  const changesBefore = totalChanges()
  const schemaBefore = schemaVersion()

  db.run('PRAGMA foreign_keys = ON')
  runMigrations()
  deleteOrphans()
  // is_dirty for local requests is an in-session editor flag — reset on startup.
  // Git-sourced requests keep is_dirty as "uncommitted to git" across restarts.
  db.run(`
    WITH RECURSIVE folder_root AS (
      SELECT id, parent_id, id AS root_id FROM folders
      UNION ALL
      SELECT fr.id, parent.parent_id, parent.id AS root_id
      FROM folder_root fr
      JOIN folders parent ON parent.id = fr.parent_id
    )
    UPDATE requests
    SET is_dirty = 0
    WHERE is_dirty != 0 AND folder_id IN (
      SELECT DISTINCT fr.id
      FROM folder_root fr
      JOIN folders root ON root.id = fr.root_id
      WHERE fr.parent_id IS NULL
        AND root.source NOT IN ('git', 'github', 'gitlab')
    )
  `)
  // A full export + encrypt + write scales with DB size; skip it when startup changed nothing.
  if (needsPersist || totalChanges() !== changesBefore || schemaVersion() !== schemaBefore) persistDb()
  encryptWhenPossible()
}

/**
 * Removes what was left behind by deletes while foreign keys were off: content of deleted folders and
 * environments, including secret variables. Nothing in the app can show these rows.
 */
function deleteOrphans(): void {
  const owners = [
    ['folders', 'parent_id', 'folders'],
    ['requests', 'folder_id', 'folders'],
    ['request_drafts', 'request_id', 'requests'],
    ['collection_drafts', 'collection_id', 'folders'],
    ['group_drafts', 'group_id', 'folders'],
    ['env_vars', 'env_id', 'environments'],
    ['env_drafts', 'env_id', 'environments'],
  ]
  for (const [table, column, owner] of owners) {
    db.run(`DELETE FROM ${table} WHERE ${column} IS NOT NULL AND ${column} NOT IN (SELECT id FROM ${owner})`)
  }
  db.run("DELETE FROM variables WHERE scope = 'collection' AND owner_id NOT IN (SELECT id FROM folders)")
}

function encryptNow(): void {
  if (!plaintextOnDisk || !safeStorage.isEncryptionAvailable() || isEncryptionPending()) return
  try {
    persistDb()
  } catch (err) {
    console.error('Failed to encrypt database:', err)
  }
}

/** Keeps trying to encrypt a database that had to be written unencrypted. */
function encryptWhenPossible(): void {
  if (!plaintextOnDisk || !safeStorage.isEncryptionAvailable()) return
  setTimeout(() => {
    encryptNow()
    encryptWhenPossible()
  }, ENCRYPT_RETRY_MS).unref()
}

function schemaVersion(): number {
  return Number(db.exec('PRAGMA schema_version')[0].values[0][0])
}

function totalChanges(): number {
  return Number(db.exec('SELECT total_changes()')[0].values[0][0])
}

function tableExists(table: string): boolean {
  const result = db.exec(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${table.replace(/'/g, "''")}'`)
  return (result[0]?.values.length ?? 0) > 0
}

function hasColumn(table: string, col: string): boolean {
  if (!tableExists(table)) return false
  const result = db.exec(`SELECT name FROM pragma_table_info('${table.replace(/'/g, "''")}') WHERE name = '${col.replace(/'/g, "''")}'`)
  return (result[0]?.values.length ?? 0) > 0
}

/** Adds a column only when the table exists and lacks it, so real failures (e.g. disk full) are not swallowed. */
function addColumnIfMissing(table: string, col: string, definition: string): void {
  if (!tableExists(table) || hasColumn(table, col)) return
  db.run(`ALTER TABLE ${table} ADD COLUMN ${col} ${definition}`)
}

function referencesFolders(table: string): boolean {
  const r = db.exec(`SELECT 1 FROM pragma_foreign_key_list('${table}') WHERE "table" = 'folders'`)
  return (r[0]?.values.length ?? 0) > 0
}

/**
 * Moves collections and groups, from before they were merged into folders, over once. The old tables are
 * dropped afterwards: copying them again at every start brought deleted collections back.
 */
function copyLegacyFolders(): void {
  const columns = `id, parent_id, name, description, source, source_meta, integration_id, auth_type, auth_config,
    ssl_verification, hidden, collapsed, sort_order, created_at, updated_at`
  // Requests move from groups to folders in the same step, so these show whether it was done before
  const copied = hasColumn('requests', 'folder_id')
  // Old databases can refer to integrations and collections that are gone, which must not stop the app from opening
  db.run('PRAGMA foreign_keys = OFF')
  try {
    if (!copied && tableExists('collections')) {
      db.run(`
        INSERT OR IGNORE INTO folders (${columns})
        SELECT id, NULL, name, COALESCE(description, ''), source, source_meta,
          (SELECT i.id FROM integrations i WHERE i.id = collections.integration_id),
          COALESCE(auth_type, 'none'), COALESCE(auth_config, '{}'), COALESCE(ssl_verification, 'inherit'),
          0, COALESCE(collapsed, 0), 0, created_at, updated_at
        FROM collections
      `)
    }
    if (!copied && tableExists('groups')) {
      db.run(`
        INSERT OR IGNORE INTO folders (${columns})
        SELECT id, collection_id, name, COALESCE(description, ''), 'local', NULL, NULL,
          COALESCE(auth_type, 'none'), COALESCE(auth_config, '{}'), COALESCE(ssl_verification, 'inherit'),
          hidden, collapsed, sort_order, created_at, updated_at
        FROM groups
      `)
    }
    db.run('DROP TABLE IF EXISTS groups')
    db.run('DROP TABLE IF EXISTS collections')
  } finally {
    db.run('PRAGMA foreign_keys = ON')
  }
}

function recreateDraftTables(): void {
  db.run('PRAGMA foreign_keys = OFF')
  try {
    if (tableExists('collection_drafts') && !referencesFolders('collection_drafts')) {
      db.run(`CREATE TABLE collection_drafts_v2 (
        collection_id TEXT PRIMARY KEY REFERENCES folders(id) ON DELETE CASCADE,
        name TEXT, description TEXT,
        auth_type TEXT, auth_config TEXT, ssl_verification TEXT,
        updated_at INTEGER NOT NULL
      )`)
      db.run(`
        INSERT OR REPLACE INTO collection_drafts_v2
          (collection_id, name, description, auth_type, auth_config, ssl_verification, updated_at)
        SELECT collection_id, name, description, auth_type, auth_config, ssl_verification, updated_at
        FROM collection_drafts
      `)
      db.run('DROP TABLE collection_drafts')
      db.run('ALTER TABLE collection_drafts_v2 RENAME TO collection_drafts')
    } else {
      db.run(`CREATE TABLE IF NOT EXISTS collection_drafts (
        collection_id TEXT PRIMARY KEY REFERENCES folders(id) ON DELETE CASCADE,
        name TEXT, description TEXT,
        auth_type TEXT, auth_config TEXT, ssl_verification TEXT,
        updated_at INTEGER NOT NULL
      )`)
    }

    if (tableExists('group_drafts') && !referencesFolders('group_drafts')) {
      db.run(`CREATE TABLE group_drafts_v2 (
        group_id TEXT PRIMARY KEY REFERENCES folders(id) ON DELETE CASCADE,
        name TEXT, description TEXT,
        auth_type TEXT, auth_config TEXT, ssl_verification TEXT,
        updated_at INTEGER NOT NULL
      )`)
      db.run(`
        INSERT OR REPLACE INTO group_drafts_v2
          (group_id, name, description, auth_type, auth_config, ssl_verification, updated_at)
        SELECT group_id, name, description, auth_type, auth_config, ssl_verification, updated_at
        FROM group_drafts
      `)
      db.run('DROP TABLE group_drafts')
      db.run('ALTER TABLE group_drafts_v2 RENAME TO group_drafts')
    } else {
      db.run(`CREATE TABLE IF NOT EXISTS group_drafts (
        group_id TEXT PRIMARY KEY REFERENCES folders(id) ON DELETE CASCADE,
        name TEXT, description TEXT,
        auth_type TEXT, auth_config TEXT, ssl_verification TEXT,
        updated_at INTEGER NOT NULL
      )`)
    }
  } finally {
    db.run('PRAGMA foreign_keys = ON')
  }
}

function runMigrations(): void {
  for (const sql of migrations) {
    db.run(sql)
  }
  // Add integration_id to collections if not already present (ignore if column already exists)
  addColumnIfMissing('collections', 'integration_id', 'TEXT REFERENCES integrations(id)')
  // Collections: add description, auth_type, auth_config
  addColumnIfMissing('collections', 'description', `TEXT DEFAULT ''`)
  addColumnIfMissing('collections', 'auth_type', `TEXT DEFAULT 'none'`)
  addColumnIfMissing('collections', 'auth_config', `TEXT DEFAULT '{}'`)
  // Groups: add auth columns (description already exists)
  addColumnIfMissing('groups', 'auth_type', `TEXT DEFAULT 'none'`)
  addColumnIfMissing('groups', 'auth_config', `TEXT DEFAULT '{}'`)
  addColumnIfMissing('groups', 'ssl_verification', `TEXT DEFAULT 'inherit'`)
  // Collections ssl
  addColumnIfMissing('collections', 'ssl_verification', `TEXT DEFAULT 'inherit'`)
  // Requests ssl
  addColumnIfMissing('requests', 'ssl_verification', `TEXT DEFAULT 'inherit'`)
  // Requests protocol support
  addColumnIfMissing('requests', 'protocol', `TEXT NOT NULL DEFAULT 'http'`)
  addColumnIfMissing('requests', 'protocol_config', `TEXT NOT NULL DEFAULT '{}'`)
  // Collections collapsed state
  addColumnIfMissing('collections', 'collapsed', "INTEGER NOT NULL DEFAULT 0")
  // Integrations ssl verification
  addColumnIfMissing('integrations', 'ssl_verification', `TEXT NOT NULL DEFAULT 'enabled'`)
  // Backstage OAuth sign-in: when the access token expires (epoch ms, 0 = unknown)
  addColumnIfMissing('integrations', 'token_expires_at', 'INTEGER NOT NULL DEFAULT 0')
  addColumnIfMissing('environments', 'color', 'TEXT')
  // Ask before sending requests that change something
  addColumnIfMissing('environments', 'is_protected', 'INTEGER NOT NULL DEFAULT 0')

  db.run(`CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    source TEXT NOT NULL DEFAULT 'local',
    source_meta TEXT,
    integration_id TEXT REFERENCES integrations(id),
    auth_type TEXT NOT NULL DEFAULT 'none',
    auth_config TEXT NOT NULL DEFAULT '{}',
    ssl_verification TEXT NOT NULL DEFAULT 'inherit',
    hidden INTEGER NOT NULL DEFAULT 0,
    collapsed INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`)

  copyLegacyFolders()

  if (!hasColumn('requests', 'folder_id') && hasColumn('requests', 'group_id')) {
    db.run('PRAGMA foreign_keys = OFF')
    try {
      db.run(`CREATE TABLE requests_v2 (
        id TEXT PRIMARY KEY,
        folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        method TEXT NOT NULL DEFAULT 'GET',
        url TEXT NOT NULL DEFAULT '',
        params TEXT NOT NULL DEFAULT '[]',
        headers TEXT NOT NULL DEFAULT '[]',
        body_type TEXT NOT NULL DEFAULT 'none',
        body_content TEXT NOT NULL DEFAULT '',
        auth_type TEXT NOT NULL DEFAULT 'none',
        auth_config TEXT NOT NULL DEFAULT '{}',
        description TEXT,
        scm_path TEXT,
        scm_sha TEXT,
        is_dirty INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        ssl_verification TEXT NOT NULL DEFAULT 'inherit',
        protocol TEXT NOT NULL DEFAULT 'http',
        protocol_config TEXT NOT NULL DEFAULT '{}'
      )`)
      db.run(`
        INSERT INTO requests_v2
          (id, folder_id, name, method, url, params, headers, body_type, body_content,
           auth_type, auth_config, description, scm_path, scm_sha, is_dirty, sort_order,
           created_at, updated_at, ssl_verification, protocol, protocol_config)
        SELECT
          id, group_id AS folder_id, name, method, url, params, headers, body_type, body_content,
          auth_type, auth_config, description, scm_path, scm_sha, is_dirty, sort_order,
          created_at, updated_at,
          COALESCE(ssl_verification, 'inherit'),
          COALESCE(protocol, 'http'),
          COALESCE(protocol_config, '{}')
        FROM requests
      `)
      db.run('DROP TABLE requests')
      db.run('ALTER TABLE requests_v2 RENAME TO requests')
    } finally {
      db.run('PRAGMA foreign_keys = ON')
    }
  }

  // Remove FK constraint from tokens so inline OAuth tokens (keyed by config hash,
  // not by an oauth_configs row) can be persisted across restarts.
  const tokensFkList = db.exec('PRAGMA foreign_key_list(tokens)')
  const tokensFkToOauthConfigs = tokensFkList.length > 0 &&
    tokensFkList[0].values.some((row) => row[2] === 'oauth_configs')
  if (tokensFkToOauthConfigs) {
    db.run('PRAGMA foreign_keys = OFF')
    try {
      db.run(`CREATE TABLE tokens_v2 (
        id TEXT PRIMARY KEY,
        oauth_config_id TEXT NOT NULL,
        access_token TEXT NOT NULL,
        refresh_token TEXT,
        token_type TEXT NOT NULL DEFAULT 'Bearer',
        expires_at INTEGER,
        scope TEXT,
        created_at INTEGER NOT NULL
      )`)
      db.run('INSERT OR IGNORE INTO tokens_v2 SELECT * FROM tokens')
      db.run('DROP TABLE tokens')
      db.run('ALTER TABLE tokens_v2 RENAME TO tokens')
    } finally {
      db.run('PRAGMA foreign_keys = ON')
    }
  }

  // Draft cache tables (Issue #14) — changes are auto-saved here until explicit save
  db.run(`CREATE TABLE IF NOT EXISTS request_drafts (
    request_id TEXT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
    method TEXT, url TEXT, params TEXT, headers TEXT,
    body_type TEXT, body_content TEXT,
    auth_type TEXT, auth_config TEXT,
    ssl_verification TEXT, protocol TEXT, protocol_config TEXT,
    updated_at INTEGER NOT NULL
  )`)
  db.run(`CREATE TABLE IF NOT EXISTS request_history (
    id TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    protocol TEXT NOT NULL DEFAULT 'http',
    method TEXT NOT NULL,
    url TEXT NOT NULL,
    status INTEGER NOT NULL,
    status_text TEXT NOT NULL DEFAULT '',
    duration INTEGER NOT NULL DEFAULT 0,
    size INTEGER NOT NULL DEFAULT 0,
    request_json TEXT NOT NULL,
    response_headers TEXT NOT NULL DEFAULT '{}',
    response_body TEXT NOT NULL DEFAULT '',
    body_truncated INTEGER NOT NULL DEFAULT 0
  )`)
  db.run('CREATE INDEX IF NOT EXISTS idx_request_history_created ON request_history(created_at DESC)')
  db.run(`CREATE TABLE IF NOT EXISTS variables (
    id TEXT PRIMARY KEY,
    scope TEXT NOT NULL,
    owner_id TEXT NOT NULL DEFAULT '',
    key TEXT NOT NULL,
    value TEXT NOT NULL DEFAULT '',
    is_secret INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    UNIQUE (scope, owner_id, key)
  )`)
  db.run(`CREATE TABLE IF NOT EXISTS cookie_jars (
    env_key TEXT PRIMARY KEY,
    cookies_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`)
  // Certificate files are kept as text inside the encrypted database, so passphrases and keys share its protection
  db.run(`CREATE TABLE IF NOT EXISTS certificates (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    host TEXT NOT NULL DEFAULT '',
    port INTEGER NOT NULL DEFAULT 0,
    cert_pem TEXT NOT NULL DEFAULT '',
    key_pem TEXT NOT NULL DEFAULT '',
    pfx_b64 TEXT NOT NULL DEFAULT '',
    passphrase TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  )`)
  recreateDraftTables()
  // Timeout / redirect overrides, stored as JSON; NULL means inherit
  for (const table of ['folders', 'requests', 'request_drafts', 'collection_drafts', 'group_drafts']) {
    addColumnIfMissing(table, 'network_settings', 'TEXT')
  }
  db.run(`CREATE TABLE IF NOT EXISTS env_drafts (
    env_id TEXT PRIMARY KEY REFERENCES environments(id) ON DELETE CASCADE,
    vars_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`)
}

/** Flush the in-memory DB to disk immediately. */
export function persistDb(): void {
  if (!db || !dbPath) return
  let exported: Uint8Array
  // sql.js reopens the database to export it, which resets this to off
  try { exported = db.export() } finally { db.run('PRAGMA foreign_keys = ON') }
  const data = encryptDb(exported)
  const tmp = `${dbPath}.tmp`
  fs.writeFileSync(tmp, data, { mode: 0o600 })
  fs.renameSync(tmp, dbPath)
  plaintextOnDisk = !isEncrypted(data)
}

/**
 * Schedule a coalesced persist so a burst of writes becomes one export/encrypt/write cycle.
 * The crash window is bounded to the latest delay (250 ms by default).
 */
export function schedulePersist(delayMs = PERSIST_DEBOUNCE_MS): void {
  if (deferredPersistTimer) clearTimeout(deferredPersistTimer)
  deferredPersistTimer = setTimeout(() => {
    deferredPersistTimer = null
    try {
      persistDb()
    } catch (err) {
      console.error('Failed to persist database:', err)
    }
  }, delayMs)
}

/** Persist immediately if a debounced write or encryption is pending. Call on app quit. */
export function flushPersist(): void {
  if (deferredPersistTimer) {
    clearTimeout(deferredPersistTimer)
    deferredPersistTimer = null
    persistDb()
  }
  encryptNow()
}

/**
 * Moves an unreadable database (and its key) aside so the app can start fresh
 * without destroying the old data. Returns the backup path of the database.
 */
export function quarantineUnreadableDatabase(): string | null {
  const userData = app.getPath('userData')
  const file = path.join(userData, 'postly.db')
  const stamp = Date.now()
  let moved: string | null = null
  if (fs.existsSync(file)) {
    moved = `${file}.unreadable-${stamp}`
    fs.renameSync(file, moved)
  }
  const key = path.join(userData, 'postly.key')
  if (fs.existsSync(key)) fs.renameSync(key, `${key}.unreadable-${stamp}`)
  return moved
}

export function getDb(): Database {
  if (!db) throw new Error('Database not initialized. Call initDatabase() first.')
  return db
}

/** Execute a SELECT and return all rows as typed objects. */
export function queryAll<T = Record<string, unknown>>(sql: string, params?: unknown[]): T[] {
  const stmt = db.prepare(sql)
  if (params?.length) stmt.bind(params as Parameters<typeof stmt.bind>[0])
  const results: T[] = []
  while (stmt.step()) results.push(stmt.getAsObject() as T)
  stmt.free()
  return results
}

/** Execute a SELECT and return the first row, or null. */
export function queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): T | null {
  const stmt = db.prepare(sql)
  if (params?.length) stmt.bind(params as Parameters<typeof stmt.bind>[0])
  const result = stmt.step() ? (stmt.getAsObject() as T) : null
  stmt.free()
  return result
}

/** Execute an INSERT / UPDATE / DELETE statement and persist immediately. */
export function run(sql: string, params?: unknown[]): void {
  db.run(sql, params as Parameters<typeof db.run>[1])
  persistDb()
}

/**
 * Execute multiple write statements inside a single SQLite transaction.
 * Unlike calling `run` multiple times, this does NOT call `persistDb()` between
 * statements — it persists exactly once after a successful COMMIT.
 * Rolls back automatically on error.
 */
export function runTransaction(statements: Array<{ sql: string; params?: unknown[] }>): void {
  db.run('BEGIN TRANSACTION')
  try {
    for (const { sql, params } of statements) {
      db.run(sql, params as Parameters<typeof db.run>[1])
    }
    db.run('COMMIT')
  } catch (err) {
    try { db.run('ROLLBACK') } catch { /* ignore rollback errors */ }
    throw err
  }
  persistDb()
}

/**
 * Execute an INSERT / UPDATE / DELETE and schedule a debounced persist.
 * Use for draft upserts that fire on every keystroke to avoid frequent full-DB flushes.
 */
export function runDraft(sql: string, params?: unknown[]): void {
  db.run(sql, params as Parameters<typeof db.run>[1])
  schedulePersist()
}

export function installPersistFlushHandlers(options?: {
  onSignal?: (signal: 'SIGTERM' | 'SIGINT', handler: () => void) => void
  onUncaughtException?: (handler: (error: unknown) => void) => void
  flush?: () => void
  exit?: (code: number) => void
  log?: (message: string, error?: unknown) => void
}): void {
  const onSignal = options?.onSignal ?? ((signal, handler) => { process.once(signal, handler) })
  const onUncaughtException = options?.onUncaughtException ?? ((handler) => { process.once('uncaughtException', handler) })
  const flush = options?.flush ?? flushPersist
  const exit = options?.exit ?? ((code) => { process.exit(code) })
  const log = options?.log ?? ((message, error) => { console.error(message, error) })

  const flushSafely = (reason: string): void => {
    try {
      flush()
    } catch (err) {
      log(`Failed to flush database during ${reason}:`, err)
    }
  }

  onSignal('SIGTERM', () => {
    flushSafely('SIGTERM')
    exit(143)
  })

  onSignal('SIGINT', () => {
    flushSafely('SIGINT')
    exit(130)
  })

  onUncaughtException((error) => {
    flushSafely('uncaughtException')
    log('Uncaught exception in main process:', error)
    exit(1)
  })
}
