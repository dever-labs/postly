/** Undoing a delete, against a real database. */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'

const state = vi.hoisted(() => ({ dir: '', handlers: {} as Record<string, (event: unknown, args: unknown) => Promise<{ data?: unknown; error?: string }>> }))
vi.mock('electron', () => ({
  app: { getPath: () => state.dir },
  safeStorage: { isEncryptionAvailable: () => false },
  ipcMain: { handle: (channel: string, fn: (typeof state.handlers)[string]) => { state.handlers[channel] = fn } },
}))

import { initDatabase, queryOne, run } from '../../database'
import { registerRequestHandlers } from '../requests'

const dirs: string[] = []
const call = (name: string, args: unknown) => state.handlers[`postly:requests:${name}`](null, args)

beforeEach(async () => {
  state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'postly-restore-'))
  dirs.push(state.dir)
  await initDatabase()
  registerRequestHandlers()
  run("INSERT INTO folders (id, name, source, created_at, updated_at) VALUES ('f', 'F', 'local', 1, 1)")
})
afterAll(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

const create = async () => {
  const { id } = (await call('create', { folderId: 'f', name: 'Mine' })).data as { id: string }
  await call('update', { id, url: 'https://saved.test', sortOrder: 3 })
  run('INSERT INTO request_drafts (request_id, url, updated_at) VALUES (?, ?, 1)', [id, 'https://unsaved.test'])
  return id
}
const rows = (id: string) => [queryOne('SELECT * FROM requests WHERE id = ?', [id]), queryOne('SELECT * FROM request_drafts WHERE request_id = ?', [id])]

describe('postly:requests:restore', () => {
  it('brings back exactly what was deleted, including unsaved edits, and only once', async () => {
    const id = await create()
    const before = rows(id)
    await call('delete', { id })
    expect(rows(id)).toEqual([null, null])

    expect(await call('restore', { id })).toEqual({ data: true })
    expect(rows(id)).toEqual(before)
    expect((await call('restore', { id })).error).toMatch(/no longer be restored/)
  })

  it('explains when the folder is gone too', async () => {
    const id = await create()
    await call('delete', { id })
    run("DELETE FROM folders WHERE id = 'f'")
    expect((await call('restore', { id })).error).toMatch(/folder of this request was deleted/)
  })
})
