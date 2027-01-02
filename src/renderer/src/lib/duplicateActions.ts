import { getRootCollection } from '@/lib/folder-tree'
import { useCollectionsStore } from '@/store/collections'
import { useEnvironmentsStore } from '@/store/environments'
import { flushPendingDraftSave, isScratchId, useRequestsStore } from '@/store/requests'
import { useUIStore } from '@/store/ui'
import { flushPendingEdits } from '@/lib/pendingEdits'

type Result = { data?: string; error?: string }

/** Copies in a git collection go through the commit step; cancelling it removes the copy. */
function commitCopy(folderId: string, title: string, undo: () => Promise<unknown>): boolean {
  const collection = getRootCollection(folderId, useCollectionsStore.getState().folders)
  if (!collection || !['git', 'github', 'gitlab'].includes(collection.source)) return false
  useUIStore.getState().openGitAction({ type: 'push', collectionId: collection.id, title, subtitle: collection.name, onCancel: async () => { await undo() } })
  return true
}

const failed = (error: string) => useUIStore.getState().addToast(`Could not duplicate: ${error}`, 'error')

/** Syncing replaces everything inside a Backstage collection, so a copy in there would be lost. */
export function canDuplicateInside(folderId: string): boolean {
  return getRootCollection(folderId, useCollectionsStore.getState().folders)?.source !== 'backstage'
}

/** Copies a request with its unsaved edits, opens the copy and selects its name. */
export async function duplicateRequest(id: string): Promise<void> {
  const original = useCollectionsStore.getState().requests.find((r) => r.id === id)
  if (!original || !canDuplicateInside(original.folderId)) return
  if (useRequestsStore.getState().activeRequestId === id) { flushPendingEdits(); flushPendingDraftSave() }
  const { data: copyId, error } = await window.api.requests.duplicate({ id }) as Result
  if (!copyId) { failed(error ?? ''); return }
  await useCollectionsStore.getState().load()
  const copy = useCollectionsStore.getState().requests.find((r) => r.id === copyId)
  if (!copy) return
  const ui = useUIStore.getState()
  ui.setSidebarTab('apis')
  ui.clearSelectedItem()
  useRequestsStore.getState().setActiveRequest(copy)
  const undo = async () => {
    await useCollectionsStore.getState().deleteRequest(copyId)
    if (useRequestsStore.getState().activeRequestId === copyId) useRequestsStore.getState().clearActiveRequest()
  }
  if (commitCopy(copy.folderId, `Duplicated '${original.name}'`, undo)) return
  requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[data-testid="request-name-input"]')?.select())
}

/** The request open in the editor, or false when there is nothing that can be copied. */
export function duplicateOpenRequest(): boolean {
  const { activeRequestId } = useRequestsStore.getState()
  const { sidebarTab, selectedItem } = useUIStore.getState()
  if (!activeRequestId || isScratchId(activeRequestId) || sidebarTab === 'environments' || selectedItem) return false
  void duplicateRequest(activeRequestId)
  return true
}

/** Copies a folder or collection. Resolves to the id of the copy when it can be renamed right away. */
export async function duplicateFolder(id: string): Promise<string | null> {
  const original = useCollectionsStore.getState().folders.find((f) => f.id === id)
  if (!original) return null
  flushPendingEdits()
  flushPendingDraftSave()
  const { data: copyId, error } = await window.api.folders.duplicate({ id }) as Result
  if (!copyId) { failed(error ?? ''); return null }
  await useCollectionsStore.getState().load()
  return commitCopy(copyId, `Duplicated '${original.name}'`, () => useCollectionsStore.getState().deleteGroup(copyId)) ? null : copyId
}

export async function duplicateEnvironment(id: string): Promise<void> {
  const { data: copyId, error } = await window.api.environments.duplicate({ id }) as Result
  if (!copyId) { failed(error ?? ''); return }
  await useEnvironmentsStore.getState().load()
  useUIStore.getState().setSelectedEnvId(copyId)
}
