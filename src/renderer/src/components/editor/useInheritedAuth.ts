import { useMemo } from 'react'
import { useCollectionsStore } from '@/store/collections'
import { useIntegrationsStore } from '@/store/integrations'
import { AUTH_TYPES } from '@/components/editor/AuthEditor'
import type { Folder, Integration } from '@/types'

/** Describes the auth that is sent when inheriting, in the same order as the main process looks it up. */
export function describeInheritedAuth(parentFolderId: string | undefined, folders: Folder[], integrations: Integration[]): string | undefined {
  let folder = folders.find((f) => f.id === parentFolderId)
  while (folder) {
    const { authType, name, parentId, integrationId } = folder
    if (authType === 'none') return undefined
    if (authType !== 'inherit') return `${name} (${AUTH_TYPES.find((t) => t.value === authType)?.label ?? authType})`
    if (!parentId) return integrations.find((i) => i.id === integrationId && i.hasToken)?.name
    folder = folders.find((f) => f.id === parentId)
  }
  return undefined
}

export function useInheritedAuth(parentFolderId: string | undefined): string | undefined {
  const folders = useCollectionsStore((s) => s.folders)
  const integrations = useIntegrationsStore((s) => s.integrations)
  return useMemo(() => describeInheritedAuth(parentFolderId, folders, integrations), [parentFolderId, folders, integrations])
}
