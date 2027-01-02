import type { Request } from '@/types'
import { useCollectionsStore } from '@/store/collections'
import { useRequestsStore, isScratchId } from '@/store/requests'
import { useUIStore } from '@/store/ui'
import { getGitCollection } from '@/lib/folder-tree'

/** In a git collection, a new request goes through the commit step; cancelling it removes the request. */
export function commitNewRequest(request: Pick<Request, 'id' | 'folderId'>): void {
  const collection = getGitCollection(request.folderId, useCollectionsStore.getState().folders)
  if (!collection) return
  useUIStore.getState().openGitAction({
    type: 'push',
    collectionId: collection.id,
    title: 'Created endpoint',
    subtitle: collection.name,
    onCancel: async () => {
      await useCollectionsStore.getState().deleteRequest(request.id)
      const { activeRequestId, clearActiveRequest } = useRequestsStore.getState()
      if (activeRequestId === request.id) clearActiveRequest()
    },
  })
}

/** Creates a request next to the one being edited (or in the first collection, which is created when there is none) and opens it.
 * With `commit: false` the caller fills in the request first and then calls commitNewRequest. */
export async function createRequestInContext({ commit = true } = {}): Promise<Request | null> {
  const ui = useUIStore.getState()
  const { folders, requests, addRequestToFolder, createRootFolder } = useCollectionsStore.getState()
  const active = useRequestsStore.getState().editingRequest
  const selected = ui.selectedItem
  const openFolder = selected && (selected.type === 'group' || selected.type === 'collection') && folders.some((f) => f.id === selected.id) ? selected.id : null
  const activeFolder = !selected && active && !isScratchId(active.id) ? active.folderId : null
  const target = openFolder || activeFolder ||
    // Backstage collections are read-only
    folders.find((f) => !f.parentId && f.source !== 'backstage')?.id ||
    await createRootFolder('My requests', 'local')
  if (!target) { ui.addToast('Could not create a collection for the request', 'error'); return null }
  const before = requests.length
  await addRequestToFolder(target)
  const created = useCollectionsStore.getState().requests
  if (created.length > before) {
    ui.setSidebarTab('apis')
    ui.clearSelectedItem()
    const request = created[created.length - 1]
    useRequestsStore.getState().setActiveRequest(request)
    if (commit) commitNewRequest(request)
    return request
  }
  return null
}
