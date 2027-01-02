/** Upgrading a database from before collections and groups were merged into folders. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'

const state = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => state.dir },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { initDatabase, preloadSqlJs, queryAll, run } from '../index'

beforeEach(async () => {
  state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'postly-legacy-'))
  const db = new (await preloadSqlJs()).Database()
  db.run(`
    CREATE TABLE integrations (id TEXT PRIMARY KEY, type TEXT NOT NULL, name TEXT NOT NULL, base_url TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE collections (id TEXT PRIMARY KEY, name TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'local', source_meta TEXT,
      integration_id TEXT REFERENCES integrations(id), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE groups (id TEXT PRIMARY KEY, collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE, name TEXT NOT NULL, description TEXT,
      collapsed INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE requests (id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE, name TEXT NOT NULL,
      method TEXT NOT NULL DEFAULT 'GET', url TEXT NOT NULL DEFAULT '', params TEXT NOT NULL DEFAULT '[]', headers TEXT NOT NULL DEFAULT '[]',
      body_type TEXT NOT NULL DEFAULT 'none', body_content TEXT NOT NULL DEFAULT '', auth_type TEXT NOT NULL DEFAULT 'none', auth_config TEXT NOT NULL DEFAULT '{}',
      description TEXT, scm_path TEXT, scm_sha TEXT, is_dirty INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    INSERT INTO integrations VALUES ('int', 'git', 'Git', '', 1, 1);
    INSERT INTO collections VALUES ('c1', 'Mine', 'local', NULL, NULL, 1, 1), ('c2', 'Synced', 'git', NULL, 'int', 1, 1), ('c3', 'Removed source', 'git', NULL, 'gone', 1, 1);
    INSERT INTO groups (id, collection_id, name, created_at, updated_at) VALUES ('g1', 'c1', 'G1', 1, 1), ('g2', 'c2', 'G2', 1, 1);
    INSERT INTO requests (id, group_id, name, created_at, updated_at) VALUES ('r1', 'g1', 'R1', 1, 1), ('r2', 'g2', 'R2', 1, 1);
  `)
  fs.writeFileSync(path.join(state.dir, 'postly.db'), db.export())
  db.close()
  await initDatabase()
})
afterEach(() => fs.rmSync(state.dir, { recursive: true, force: true }))

const ids = (from: string) => queryAll<{ id: string }>(`SELECT id FROM ${from} ORDER BY id`).map((r) => r.id)

it('keeps everything, also at the next start', async () => {
  for (let start = 0; start < 2; start++) {
    expect(ids('folders')).toEqual(['c1', 'c2', 'c3', 'g1', 'g2'])
    expect(ids('requests')).toEqual(['r1', 'r2'])
    expect(queryAll("SELECT parent_id FROM folders WHERE id = 'g1'")).toEqual([{ parent_id: 'c1' }])
    expect(ids("folders WHERE integration_id = 'int'")).toEqual(['c2'])
    await initDatabase()
  }
})

it('does not bring deleted collections back at the next start', async () => {
  run("DELETE FROM folders WHERE id IN ('c1', 'g1')")
  await initDatabase()
  expect(ids('folders')).toEqual(['c2', 'c3', 'g2'])
})
