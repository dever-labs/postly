import { useCollectionsStore } from '@/store/collections'
import { useEnvironmentsStore } from '@/store/environments'
import { flushPendingDraftSave, isScratchId, useRequestsStore } from '@/store/requests'
import { useUIStore } from '@/store/ui'
import type { Environment, Folder } from '@/types'

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/**
 * Deletes a request. Outside git it can be brought back from the message that follows; for git collections
 * `onDeleted` opens the commit step and gets the undo, to run when that is cancelled.
 */
export async function deleteRequestWithUndo(requestId: string, onDeleted?: (undo: () => Promise<void>) => void): Promise<void> {
  const { requests, deleteRequest, restoreRequest } = useCollectionsStore.getState()
  const request = requests.find((r) => r.id === requestId)
  if (!request) return
  const wasOpen = useRequestsStore.getState().activeRequestId === requestId
  // Unsaved edits are deleted and restored together with the request, so they have to be stored first
  if (wasOpen) flushPendingDraftSave()
  if (!(await deleteRequest(requestId))) {
    useUIStore.getState().addToast(`Could not delete '${request.name}'`, 'error')
    return
  }
  if (useRequestsStore.getState().activeRequestId === requestId) useRequestsStore.getState().clearActiveRequest()

  const undo = async () => {
    const error = await restoreRequest(request)
    if (error) useUIStore.getState().addToast(`Could not restore '${request.name}': ${error}`, 'error')
    else if (wasOpen && !useRequestsStore.getState().activeRequestId) useRequestsStore.getState().setActiveRequest(request)
  }
  if (onDeleted) onDeleted(undo)
  else useUIStore.getState().addToast(`Deleted '${request.name}'`, 'info', { label: 'Undo', onClick: () => void undo() })
}

/** Deletes a folder, after asking when there is something in it. */
export function deleteFolderWithConfirm(folder: Folder, onDeleted?: () => void): void {
  const { folders, requests, deleteGroup } = useCollectionsStore.getState()
  const inside = new Set([folder.id])
  // A Set also visits what is added while looping, so this reaches every level
  for (const id of inside) for (const f of folders) if (f.parentId === id) inside.add(f.id)
  const requestCount = requests.filter((r) => inside.has(r.folderId)).length
  const folderCount = inside.size - 1

  const remove = async () => {
    await deleteGroup(folder.id)
    const { activeRequestId, clearActiveRequest } = useRequestsStore.getState()
    const stillThere = useCollectionsStore.getState().requests.some((r) => r.id === activeRequestId)
    if (activeRequestId && !isScratchId(activeRequestId) && !stillThere) clearActiveRequest()
    onDeleted?.()
  }
  if (requestCount + folderCount === 0) { void remove(); return }
  const contents = [requestCount && count(requestCount, 'request'), folderCount && count(folderCount, 'folder')].filter(Boolean).join(' and ')
  useUIStore.getState().askToConfirm({
    title: `Delete folder '${folder.name}'?`,
    message: `This also deletes the ${contents} in it. It cannot be undone.`,
    confirmLabel: 'Delete',
    onConfirm: remove,
  })
}

/** Deletes an environment, after asking when it has variables. */
export function deleteEnvironmentWithConfirm(env: Environment, variableCount: number): void {
  const remove = async () => {
    await useEnvironmentsStore.getState().deleteEnvironment(env.id)
    const { selectedEnvId, setSelectedEnvId } = useUIStore.getState()
    if (selectedEnvId === env.id) setSelectedEnvId(null)
  }
  if (variableCount === 0) { void remove(); return }
  useUIStore.getState().askToConfirm({
    title: `Delete environment '${env.name}'?`,
    message: `This also deletes its ${count(variableCount, 'variable')}. It cannot be undone.`,
    confirmLabel: 'Delete',
    onConfirm: remove,
  })
}
