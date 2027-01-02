import React, { useState } from 'react'
import { Copy, GripVertical, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Request } from '@/types'
import { Badge } from '@/components/ui/Badge'
import { useUIStore } from '@/store/ui'
import { AiActionButton } from '@/components/ai/AiActionButton'
import { MenuItem, RowMenu } from '@/components/ui/RowMenu'
import { useTreeItem } from '@/components/ui/Tree'
import { canDuplicateInside, duplicateRequest } from '@/lib/duplicateActions'
import { cn } from '@/lib/utils'
import { useCollectionsStore } from '@/store/collections'
import { getRootCollection } from '@/lib/folder-tree'

const METHOD_COLORS: Record<string, 'green' | 'yellow' | 'blue' | 'red' | 'orange' | 'purple' | 'grey'> = {
  GET: 'green',
  POST: 'yellow',
  PUT: 'blue',
  DELETE: 'red',
  PATCH: 'orange',
  HEAD: 'purple',
  OPTIONS: 'grey',
}

const PROTOCOL_BADGE: Record<string, { label: string; variant: 'green' | 'yellow' | 'blue' | 'red' | 'orange' | 'purple' | 'grey' }> = {
  websocket: { label: 'WS',   variant: 'blue' },
  grpc:      { label: 'gRPC', variant: 'purple' },
  mqtt:      { label: 'MQTT', variant: 'orange' },
  graphql:   { label: 'GQL',  variant: 'grey' },
}

interface RequestTreeItemProps {
  request: Request
  isActive: boolean
  onClick: () => void
  onDelete: () => void
  dndId: string
  /** Depth in the tree, for aria-level */
  level: number
  insertLine?: 'above' | 'below' | null
}

export function RequestTreeItem({ request, isActive, onClick, onDelete, dndId, level, insertLine }: RequestTreeItemProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [nameValue, setNameValue] = useState(request.name)
  const selectItem = useUIStore((s) => s.selectItem)
  const openGitAction = useUIStore((s) => s.openGitAction)
  const folders = useCollectionsStore((s) => s.folders)
  const syncRequest = useCollectionsStore((s) => s.syncRequest)
  const treeItem = useTreeItem({ itemKey: `req:${request.id}`, level, selected: isActive })

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: dndId })
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }

  const handleRename = async () => {
    if (nameValue.trim()) {
      const nextName = nameValue.trim()
      await window.api.requests.update({ id: request.id, name: nextName })
      syncRequest({ ...request, name: nextName })
      const collection = getRootCollection(request.folderId, folders)
      if (collection && ['git', 'github', 'gitlab'].includes(collection.source)) {
        openGitAction({
          type: 'push',
          collectionId: collection.id,
          title: `Renamed endpoint to '${nextName}'`,
          subtitle: collection.name,
        })
      }
    }
    setRenaming(false)
  }

  return (
    <div className="relative">
      {insertLine === 'above' && <div className="mx-1 h-0.5 rounded-sm bg-blue-500" />}
      <div
        ref={setNodeRef}
        style={style}
        {...treeItem}
        aria-label={`${(request.protocol && PROTOCOL_BADGE[request.protocol]?.label) || request.method} ${request.name}${request.isDirty ? ', unsaved changes' : ''}`}
      className={cn(
        'group relative flex items-center gap-1 px-2 py-0.5 text-sm cursor-pointer rounded-sm',
        isActive ? 'bg-th-surface-raised text-th-text-primary' : 'text-th-text-muted hover:bg-th-surface-raised/60 hover:text-th-text-primary'
      )}
      onClick={() => !renaming && onClick()}
    >
      <button
        {...listeners}
        {...attributes}
        tabIndex={-1}
        aria-label={`Drag to reorder ${request.name}`}
        className="cursor-grab shrink-0 rounded-sm p-0.5 text-th-text-faint opacity-0 hover:text-th-text-muted focus:outline-hidden group-focus-within:opacity-100 group-hover:opacity-100 active:cursor-grabbing"
        onClick={(e) => e.stopPropagation()}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>

      {(() => {
        const pb = request.protocol ? PROTOCOL_BADGE[request.protocol] : null
        return pb
          ? <Badge variant={pb.variant} className="shrink-0 font-mono text-[10px]">{pb.label}</Badge>
          : <Badge variant={METHOD_COLORS[request.method] ?? 'grey'} className="shrink-0 font-mono text-[10px]">{request.method}</Badge>
      })()}{' '}

      {renaming ? (
        <input
          autoFocus
          className="flex-1 rounded-sm bg-th-surface-hover px-1.5 py-0.5 text-sm text-th-text-primary focus:outline-hidden"
          value={nameValue}
          onChange={(e) => setNameValue(e.target.value)}
          onBlur={handleRename}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleRename()
            if (e.key === 'Escape') setRenaming(false)
          }}
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <span className="flex-1 truncate py-1">{request.name}</span>
      )}

      {request.isDirty && (
        <span data-testid="request-dirty-dot" role="img" aria-label="Unsaved changes" className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500" title="Unsaved changes" />
      )}

      <button
        aria-label={`More actions for ${request.name}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        data-tree-menu
        tabIndex={-1}
        className="shrink-0 rounded-sm p-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-th-surface-hover focus:outline-hidden"
        onClick={(e) => { e.stopPropagation(); setMenuOpen(!menuOpen) }}
      >
        <MoreHorizontal className="h-3.5 w-3.5" />
      </button>

      {menuOpen && (
        <RowMenu label={`Actions for ${request.name}`} onClose={() => setMenuOpen(false)}>
          <AiActionButton
            variant="menu-item"
            label="Review with AI"
            onClick={() => { setMenuOpen(false); selectItem('ai-request', request.id) }}
          />
          <div className="border-t border-th-border mx-2" />
          <MenuItem icon={<Pencil className="h-3.5 w-3.5" />} onClick={(e) => { e.stopPropagation(); setMenuOpen(false); setRenaming(true) }}>Rename</MenuItem>
          {canDuplicateInside(request.folderId) && (
            <MenuItem icon={<Copy className="h-3.5 w-3.5" />} onClick={(e) => { e.stopPropagation(); setMenuOpen(false); void duplicateRequest(request.id) }}>Duplicate</MenuItem>
          )}
          <MenuItem danger icon={<Trash2 className="h-3.5 w-3.5" />} onClick={(e) => { e.stopPropagation(); setMenuOpen(false); onDelete() }}>Delete</MenuItem>
        </RowMenu>
      )}
      </div>
      {insertLine === 'below' && <div className="mx-1 h-0.5 rounded-sm bg-blue-500" />}
    </div>
  )
}
