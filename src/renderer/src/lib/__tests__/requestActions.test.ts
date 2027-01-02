import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/store/ui', () => ({ useUIStore: { getState: () => ui } }))
vi.mock('@/store/requests', () => ({ useRequestsStore: { getState: () => ({ editingRequest: null, setActiveRequest }) }, isScratchId: () => false }))
vi.mock('@/store/collections', () => ({ useCollectionsStore: { getState: () => store } }))

import { createRequestInContext } from '../requestActions'

const ui = { selectedItem: null, addToast: vi.fn(), openGitAction: vi.fn(), setSidebarTab: vi.fn(), clearSelectedItem: vi.fn() }
const setActiveRequest = vi.fn()
const store = {
  folders: [] as { id: string; source: string; parentId?: string }[],
  requests: [] as { id: string; folderId: string }[],
  addRequestToFolder: vi.fn(async (folderId: string) => { store.requests = [...store.requests, { id: 'new', folderId }]; return 'new' }),
  createRootFolder: vi.fn(async (): Promise<string | null> => 'created'),
}

beforeEach(() => { vi.clearAllMocks(); store.folders = []; store.requests = [] })

describe('createRequestInContext', () => {
  it('creates a local collection when there is none', async () => {
    expect(await createRequestInContext()).toMatchObject({ folderId: 'created' })
    expect(store.createRootFolder).toHaveBeenCalledWith('My requests', 'local')
  })

  it('does not use a read-only Backstage collection', async () => {
    store.folders = [{ id: 'catalog', source: 'backstage' }]
    expect(await createRequestInContext()).toMatchObject({ folderId: 'created' })
  })

  it('uses the first collection that exists', async () => {
    store.folders = [{ id: 'catalog', source: 'backstage' }, { id: 'mine', source: 'local' }]
    expect(await createRequestInContext()).toMatchObject({ folderId: 'mine' })
    expect(store.createRootFolder).not.toHaveBeenCalled()
  })

  it('asks to commit in a git collection, unless the caller does that later', async () => {
    store.folders = [{ id: 'repo', source: 'git' }]
    await createRequestInContext()
    expect(ui.openGitAction).toHaveBeenCalledWith(expect.objectContaining({ type: 'push', collectionId: 'repo' }))
    ui.openGitAction.mockClear()
    await createRequestInContext({ commit: false })
    store.folders = [{ id: 'mine', source: 'local' }]
    await createRequestInContext()
    expect(ui.openGitAction).not.toHaveBeenCalled()
  })

  it('says so when no collection could be created', async () => {
    store.createRootFolder.mockResolvedValueOnce(null)
    expect(await createRequestInContext()).toBeNull()
    expect(ui.addToast).toHaveBeenCalledWith(expect.stringMatching(/Could not create/), 'error')
  })
})
