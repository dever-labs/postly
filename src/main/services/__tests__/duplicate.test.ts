import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'

const state = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => state.dir },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { initDatabase, queryAll, queryOne, run } from '../../database'
import { duplicateEnvironment, duplicateFolder, duplicateRequest } from '../duplicate'

const dirs: string[] = []
const folder = (id: string, parent: string | null, over: Record<string, unknown> = {}) => {
  const row = { id, parent_id: parent, name: id, source: 'local', source_meta: null, integration_id: null, sort_order: 0, created_at: 1, updated_at: 1, ...over }
  run(`INSERT INTO folders (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => '?')})`, Object.values(row))
}
const request = (id: string, parent: string) =>
  run("INSERT INTO requests (id, folder_id, name, url, scm_path, created_at, updated_at) VALUES (?, ?, ?, 'https://saved.test', 'api.json', 1, 1)", [id, parent, id])
const names = (sql: string, params: unknown[] = []) => queryAll<{ name: string }>(sql, params).map((r) => r.name)

beforeEach(async () => {
  state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'postly-dup-'))
  dirs.push(state.dir)
  await initDatabase()
  run("INSERT INTO integrations (id, type, name, base_url, created_at, updated_at) VALUES ('int', 'git', 'G', '', 1, 1)")
  folder('col', null, { source: 'git', source_meta: '{"fileName":"col.postly.json"}', integration_id: 'int', auth_type: 'bearer', auth_config: '{"token":"t"}' })
  folder('inner', 'col')
  for (const id of ['a', 'b', 'c']) request(id, 'col')
  request('deep', 'inner')
  run("INSERT INTO variables (id, scope, owner_id, key, value, is_secret) VALUES ('v', 'collection', 'col', 'KEY', 'hidden', 1)")
})
afterAll(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

describe('duplicate', () => {
  it('puts a request copy right below the original, with its unsaved edits', () => {
    run("INSERT INTO request_drafts (request_id, url, updated_at) VALUES ('a', 'https://unsaved.test', 9)")
    const id = duplicateRequest('a')
    expect(names("SELECT name FROM requests WHERE folder_id = 'col' ORDER BY sort_order")).toEqual(['a', 'a copy', 'b', 'c'])
    expect(queryOne('SELECT url, scm_path, is_dirty FROM requests WHERE id = ?', [id])).toEqual({ url: 'https://unsaved.test', scm_path: null, is_dirty: 0 })
    expect(queryOne("SELECT url FROM requests WHERE id = 'a'")).toEqual({ url: 'https://saved.test' })
  })

  it('copies a collection with its folders, requests, settings and variables, but not its file', () => {
    const id = duplicateFolder('col')
    expect(queryOne('SELECT name, source, source_meta, integration_id, auth_config FROM folders WHERE id = ?', [id]))
      .toEqual({ name: 'col copy', source: 'git', source_meta: null, integration_id: 'int', auth_config: '{"token":"t"}' })
    expect(names('SELECT name FROM requests WHERE folder_id = ? ORDER BY name', [id])).toEqual(['a', 'b', 'c'])
    expect(names('SELECT r.name FROM requests r JOIN folders f ON f.id = r.folder_id WHERE f.parent_id = ?', [id])).toEqual(['deep'])
    expect(queryAll('SELECT key, value, is_secret FROM variables WHERE owner_id = ?', [id])).toEqual([{ key: 'KEY', value: 'hidden', is_secret: 1 }])
    expect(queryAll('SELECT id FROM requests')).toHaveLength(8)
  })

  it('makes copies of Backstage collections local, so a sync does not replace them', () => {
    folder('cat', null, { source: 'backstage', source_meta: 'x', integration_id: 'int' })
    expect(queryOne('SELECT source, integration_id FROM folders WHERE id = ?', [duplicateFolder('cat')])).toEqual({ source: 'local', integration_id: null })
  })

  it('copies an environment with secrets, below the original and not active', () => {
    for (const id of ['e1', 'e2']) run('INSERT INTO environments (id, name, is_active, created_at, updated_at) VALUES (?, ?, 1, ?, 1)', [id, id, id === 'e1' ? 1 : 2])
    run("INSERT INTO env_vars (id, env_id, key, value, is_secret) VALUES ('ev', 'e1', 'TOKEN', 's', 1)")
    const id = duplicateEnvironment('e1')
    expect(names('SELECT name FROM environments ORDER BY created_at, rowid')).toEqual(['e1', 'e1 copy', 'e2'])
    expect(queryOne('SELECT is_active FROM environments WHERE id = ?', [id])).toEqual({ is_active: 0 })
    expect(queryAll('SELECT key, value, is_secret FROM env_vars WHERE env_id = ?', [id])).toEqual([{ key: 'TOKEN', value: 's', is_secret: 1 }])
  })

  it('says so when the original is gone', () => {
    expect(() => duplicateRequest('x')).toThrow(/no longer exists/)
    expect(() => duplicateFolder('x')).toThrow(/no longer exists/)
    expect(() => duplicateEnvironment('x')).toThrow(/no longer exists/)
  })
})
