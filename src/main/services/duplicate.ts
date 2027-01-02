import crypto from 'crypto'
import { queryAll, queryOne, runTransaction } from '../database'

type Row = Record<string, unknown>
type Statement = { sql: string; params: unknown[] }

// Column names come from the rows SQLite returned, never from the renderer
const insert = (table: string, row: Row): Statement => ({
  sql: `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`,
  params: Object.values(row),
})

const copyName = (name: unknown) => `${String(name)} copy`

/** A new request like this one, as it looks in the editor: unsaved edits are part of the copy. */
function requestCopy(request: Row, now: number, overrides: Row): Row {
  const draft = queryOne<Row>('SELECT * FROM request_drafts WHERE request_id = ?', [request.id]) ?? {}
  const edits = Object.entries(draft).filter(([column, value]) => column in request && column !== 'updated_at' && value !== null)
  return {
    ...request, ...Object.fromEntries(edits),
    id: crypto.randomUUID(), scm_path: null, scm_sha: null, is_dirty: 0, created_at: now, updated_at: now,
    ...overrides,
  }
}

/** Numbers the siblings again, leaving room for a copy right below the original. */
function makeRoomBelow(table: 'folders' | 'requests', id: string, siblings: Row[]): { order: number; statements: Statement[] } {
  const index = siblings.findIndex((s) => s.id === id)
  return {
    order: index + 1,
    statements: siblings.map((s, i) => ({ sql: `UPDATE ${table} SET sort_order = ? WHERE id = ?`, params: [i <= index ? i : i + 1, s.id] })),
  }
}

export function duplicateRequest(id: string): string {
  const request = queryOne<Row>('SELECT * FROM requests WHERE id = ?', [id])
  if (!request) throw new Error('This request no longer exists')
  const { order, statements } = makeRoomBelow('requests', id, queryAll<Row>('SELECT id FROM requests WHERE folder_id = ? ORDER BY sort_order', [request.folder_id]))
  const copy = requestCopy(request, Date.now(), { name: copyName(request.name), sort_order: order })
  runTransaction([...statements, insert('requests', copy)])
  return copy.id as string
}

/** Copies a folder or collection with everything in it. */
export function duplicateFolder(id: string): string {
  const original = queryOne<Row>('SELECT * FROM folders WHERE id = ?', [id])
  if (!original) throw new Error('This folder no longer exists')
  const now = Date.now()
  const { order, statements } = makeRoomBelow('folders', id, queryAll<Row>('SELECT id FROM folders WHERE parent_id IS ? ORDER BY sort_order, created_at', [original.parent_id]))

  const copyTree = (folder: Row, overrides: Row): string => {
    const copy: Row = { ...folder, id: crypto.randomUUID(), created_at: now, updated_at: now, ...overrides }
    statements.push(insert('folders', copy))
    for (const variable of queryAll<Row>("SELECT * FROM variables WHERE scope = 'collection' AND owner_id = ?", [folder.id])) {
      statements.push(insert('variables', { ...variable, id: crypto.randomUUID(), owner_id: copy.id }))
    }
    for (const request of queryAll<Row>('SELECT * FROM requests WHERE folder_id = ?', [folder.id])) {
      statements.push(insert('requests', requestCopy(request, now, { folder_id: copy.id })))
    }
    for (const child of queryAll<Row>('SELECT * FROM folders WHERE parent_id = ?', [folder.id])) copyTree(child, { parent_id: copy.id })
    return copy.id as string
  }

  const copyId = copyTree(original, {
    name: copyName(original.name),
    sort_order: order,
    // Says which file or catalog entry the original belongs to; the copy is not in there yet
    source_meta: null,
    // A sync replaces Backstage collections, so their copies are ordinary local ones that can be edited
    ...(original.source === 'backstage' && { source: 'local', integration_id: null }),
  })
  runTransaction(statements)
  return copyId
}

/** Copies an environment with its variables, secrets included. */
export function duplicateEnvironment(id: string): string {
  const original = queryOne<Row>('SELECT * FROM environments WHERE id = ?', [id])
  if (!original) throw new Error('This environment no longer exists')
  // Environments are listed by creation time, so the same time puts the copy right below
  const copy: Row = { ...original, id: crypto.randomUUID(), name: copyName(original.name), is_active: 0, updated_at: Date.now() }
  runTransaction([
    insert('environments', copy),
    ...queryAll<Row>('SELECT * FROM env_vars WHERE env_id = ?', [id]).map((v) => insert('env_vars', { ...v, id: crypto.randomUUID(), env_id: copy.id })),
  ])
  return copy.id as string
}
