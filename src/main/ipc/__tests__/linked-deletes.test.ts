/** Deleting something also deletes what belongs to it, against a real database. */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'

const state = vi.hoisted(() => ({ dir: '', handlers: {} as Record<string, (event: unknown, args: unknown) => Promise<{ data?: unknown; error?: string }>> }))
vi.mock('electron', () => ({
  app: { getPath: () => state.dir },
  shell: {},
  safeStorage: { isEncryptionAvailable: () => false },
  ipcMain: { handle: (channel: string, fn: (typeof state.handlers)[string]) => { state.handlers[channel] = fn } },
}))

import { flushPersist, getDb, initDatabase, queryAll, run } from '../../database'
import { registerCollectionHandlers } from '../collections'
import { registerEnvironmentHandlers } from '../environments'
import { registerIntegrationHandlers } from '../integrations'

const dirs: string[] = []
const TABLES = ['folders', 'requests', 'request_drafts', 'collection_drafts', 'group_drafts', 'environments', 'env_vars', 'env_drafts', 'variables', 'integrations']
const counts = () => Object.fromEntries(TABLES.map((t) => [t, queryAll(`SELECT * FROM ${t}`).length]).filter(([, n]) => n))

beforeEach(async () => {
  state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'postly-linked-'))
  dirs.push(state.dir)
  await initDatabase()
  registerCollectionHandlers()
  registerEnvironmentHandlers()
  registerIntegrationHandlers()

  run("INSERT INTO integrations (id, type, name, base_url, created_at, updated_at) VALUES ('int', 'git', 'Git', '', 1, 1)")
  for (const [id, parent, integration] of [['synced', null, 'int'], ['inner', 'synced', null], ['deepest', 'inner', null], ['mine', null, null]]) {
    run("INSERT INTO folders (id, parent_id, name, integration_id, created_at, updated_at) VALUES (?, ?, 'F', ?, 1, 1)", [id, parent, integration])
    run("INSERT INTO requests (id, folder_id, name, created_at, updated_at) VALUES (?, ?, 'R', 1, 1)", [`r-${id}`, id])
    run('INSERT INTO request_drafts (request_id, updated_at) VALUES (?, 1)', [`r-${id}`])
    run('INSERT INTO group_drafts (group_id, updated_at) VALUES (?, 1)', [id])
    run("INSERT INTO variables (id, scope, owner_id, key) VALUES (?, 'collection', ?, 'K')", [`v-${id}`, id])
  }
  run("INSERT INTO variables (id, scope, owner_id, key) VALUES ('global', 'global', '', 'K')")
  run("INSERT INTO environments (id, name, created_at, updated_at) VALUES ('env', 'E', 1, 1)")
  run("INSERT INTO env_vars (id, env_id, key, value, is_secret) VALUES ('var', 'env', 'TOKEN', 'secret', 1)")
  run("INSERT INTO env_drafts (env_id, vars_json, updated_at) VALUES ('env', '[]', 1)")
})
afterAll(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

const ONLY_MINE = { folders: 1, requests: 1, request_drafts: 1, group_drafts: 1, variables: 2 }

describe('linked deletes', () => {
  it('deletes the variables of an environment, including secrets', async () => {
    expect(await state.handlers['postly:environments:delete'](null, { id: 'env' })).toEqual({ data: true })
    expect(counts()).toMatchObject({ folders: 4, integrations: 1 })
    expect(counts()).not.toHaveProperty('env_vars')
    expect(counts()).not.toHaveProperty('env_drafts')
  })

  it('removes an integration with its collections, and nothing else', async () => {
    expect(await state.handlers['postly:integrations:delete'](null, { id: 'int' })).toEqual({ data: true })
    await initDatabase()
    expect(counts()).toEqual({ ...ONLY_MINE, environments: 1, env_vars: 1, env_drafts: 1 })
    expect(queryAll('SELECT id FROM folders')).toEqual([{ id: 'mine' }])
  })

  it('cleans up at startup what earlier versions left behind, and keeps the rest', async () => {
    const before = counts()
    await initDatabase()
    expect(counts()).toEqual(before)

    getDb().run('PRAGMA foreign_keys = OFF')
    getDb().run("DELETE FROM folders WHERE id = 'synced'")
    getDb().run("DELETE FROM environments WHERE id = 'env'")
    // Saves without going through a handler, as a database written by an earlier version
    run('UPDATE settings SET value = value')
    flushPersist()
    await initDatabase()
    expect(counts()).toEqual({ ...ONLY_MINE, integrations: 1 })
  })
})
