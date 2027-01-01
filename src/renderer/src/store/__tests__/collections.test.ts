import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  folders: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), rename: vi.fn(), moveSource: vi.fn() },
  requests: { listAll: vi.fn(), create: vi.fn(), delete: vi.fn(), markDirty: vi.fn() },
  reorder: vi.fn(),
}))
vi.stubGlobal('window', { api })

import { useCollectionsStore } from '../collections'

const store = () => useCollectionsStore.getState()
const folder = (id: string, parent_id: string | null, sort_order = 0) => ({ id, parent_id, name: id, source: 'local', sort_order })
const request = (id: string, folder_id: string, sort_order = 0) => ({ id, folder_id, name: id, method: 'GET', url: '', sort_order })
const requestsIn = (folderId: string) => store().requests
  .filter((r) => r.folderId === folderId).sort((a, b) => a.sortOrder - b.sortOrder).map((r) => r.id)

/** col ─ a (r1, r2, r3) ─ nested (r4);  col ─ b;  other (r5) */
beforeEach(async () => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const ok = { data: true }
  for (const fn of [api.folders.update, api.folders.delete, api.folders.rename, api.folders.moveSource, api.requests.delete, api.reorder]) fn.mockResolvedValue(ok)
  api.folders.list.mockResolvedValue({ data: [folder('col', null), folder('a', 'col', 0), folder('b', 'col', 1), folder('nested', 'a'), folder('other', null, 1)] })
  api.requests.listAll.mockResolvedValue({ data: [request('r1', 'a', 0), request('r2', 'a', 1), request('r3', 'a', 2), request('r4', 'nested'), request('r5', 'other')] })
  await store().load()
})

describe('loading', () => {
  it('splits folders into collections and groups', () => {
    expect(store().collections.map((c) => c.id)).toEqual(['col', 'other'])
    expect(store().groups.map((g) => g.id)).toEqual(['a', 'b', 'nested'])
  })

  it('keeps what is shown when reloading fails', async () => {
    api.folders.list.mockResolvedValueOnce({ error: 'locked' })
    await store().load()
    api.requests.listAll.mockResolvedValueOnce({ error: 'locked' })
    await store().load()
    expect(store().folders).toHaveLength(5)
    expect(store().requests).toHaveLength(5)
  })
})

describe('deleting', () => {
  it('removes a collection with everything nested in it, and nothing else', async () => {
    await store().deleteCollection('col', 'Remove it')
    expect(api.folders.delete).toHaveBeenCalledWith({ id: 'col', commitMessage: 'Remove it' })
    expect(store().folders.map((f) => f.id)).toEqual(['other'])
    expect(store().requests.map((r) => r.id)).toEqual(['r5'])
  })

  it('removes a folder with its nested folders and requests', async () => {
    await store().deleteGroup('a')
    expect(store().folders.map((f) => f.id)).toEqual(['col', 'b', 'other'])
    expect(store().requests.map((r) => r.id)).toEqual(['r5'])
  })
})

describe('when the change cannot be saved', () => {
  const error = { error: 'disk full' }
  const snapshot = () => JSON.stringify([store().folders, store().collections, store().groups, store().requests])

  it.each<[string, () => void, () => Promise<unknown>]>([
    ['deleteCollection', () => api.folders.delete.mockResolvedValueOnce(error), () => store().deleteCollection('col')],
    ['deleteGroup', () => api.folders.delete.mockResolvedValueOnce(error), () => store().deleteGroup('a')],
    ['deleteRequest', () => api.requests.delete.mockResolvedValueOnce(error), () => store().deleteRequest('r1')],
    ['renameCollection', () => api.folders.rename.mockResolvedValueOnce(error), () => store().renameCollection('col', 'New')],
    ['renameGroup', () => api.folders.rename.mockResolvedValueOnce(error), () => store().renameGroup('a', 'New')],
    ['updateCollection', () => api.folders.update.mockResolvedValueOnce(error), () => store().updateCollection('col', { name: 'New' })],
    ['updateGroup', () => api.folders.update.mockResolvedValueOnce(error), () => store().updateGroup('a', { name: 'New' })],
    ['toggleFolderCollapsed', () => api.folders.update.mockResolvedValueOnce(error), () => store().toggleFolderCollapsed('a')],
    ['createRootFolder', () => api.folders.create.mockResolvedValueOnce(error), () => store().createRootFolder('New')],
    ['createSubFolder', () => api.folders.create.mockResolvedValueOnce(error), () => store().createSubFolder('col', 'New')],
    ['addRequestToFolder', () => api.requests.create.mockResolvedValueOnce(error), () => store().addRequestToFolder('a')],
  ])('%s leaves the sidebar as it was', async (_name, fail, act) => {
    const before = snapshot()
    fail()
    expect(await act()).toBeFalsy()
    expect(snapshot()).toBe(before)
  })
})

describe('moving', () => {
  it('reorders a request within its folder', async () => {
    await store().moveRequestToFolder('r3', 'a', 'r1')
    expect(requestsIn('a')).toEqual(['r3', 'r1', 'r2'])
    expect(api.reorder).toHaveBeenCalledWith({ type: 'request', updates: [
      { id: 'r3', sortOrder: 0, newParentId: 'a' }, { id: 'r1', sortOrder: 1, newParentId: 'a' }, { id: 'r2', sortOrder: 2, newParentId: 'a' },
    ] })
  })

  it('moves a request to another folder and closes the gap it leaves', async () => {
    await store().moveRequestToFolder('r1', 'other', null)
    expect(requestsIn('other')).toEqual(['r5', 'r1'])
    expect(requestsIn('a')).toEqual(['r2', 'r3'])
    expect(api.reorder).toHaveBeenCalledWith({ type: 'request', updates: [
      { id: 'r5', sortOrder: 0, newParentId: 'other' }, { id: 'r1', sortOrder: 1, newParentId: 'other' },
      { id: 'r2', sortOrder: 0 }, { id: 'r3', sortOrder: 1 },
    ] })
  })

  it('turns a folder into a collection when moved to the top level', async () => {
    await store().moveFolder('a', null, 'col')
    expect([...store().collections].sort((x, y) => x.sortOrder - y.sortOrder).map((c) => c.id)).toEqual(['a', 'col', 'other'])
    expect(store().groups.find((g) => g.id === 'b')?.sortOrder).toBe(0)
  })
})

describe('when a move cannot be saved', () => {
  const order = () => [...store().folders.map((f) => [f.id, f.parentId, f.source, f.sortOrder]), ...store().requests.map((r) => [r.id, r.folderId, r.sortOrder])]

  it.each<[string, () => void, () => Promise<void>]>([
    ['moveRequestToFolder', () => api.reorder.mockResolvedValueOnce({ error: 'disk full' }), () => store().moveRequestToFolder('r1', 'other', null)],
    ['moveFolder', () => api.reorder.mockResolvedValueOnce({ error: 'disk full' }), () => store().moveFolder('a', null, null)],
    ['moveCollectionToSource', () => api.folders.moveSource.mockResolvedValueOnce({ error: 'disk full' }), () => store().moveCollectionToSource('col', 'git')],
  ])('%s puts everything back', async (_name, fail, act) => {
    const before = order()
    fail()
    await act()
    expect(order()).toEqual(before)
  })
})

it('clears unsaved markers for nested requests of one collection only', () => {
  for (const id of ['r1', 'r4', 'r5']) store().markDirty(id)
  store().clearDirtyForCollection('col')
  expect(store().requests.filter((r) => r.isDirty).map((r) => r.id)).toEqual(['r5'])
})
