import React, { useRef, useState } from 'react'
import { DEFAULT_SPLIT, useUIStore } from '@/store/ui'
import { cn } from '@/lib/utils'

const MIN_PANE_PX = { stacked: 110, side: 260 }
const KEY_STEP = 5

/** The request and its response, below each other or side by side, with a divider to share the space. */
export function SplitPane({ first, second }: { first: React.ReactNode; second: React.ReactNode }) {
  const layout = useUIStore((s) => s.editorLayout)
  const saved = useUIStore((s) => s.editorSplit[layout])
  const setSplit = useUIStore((s) => s.setEditorSplit)
  const [dragged, setDragged] = useState<number | null>(null)
  const container = useRef<HTMLDivElement>(null)
  const side = layout === 'side'
  const split = dragged ?? saved

  /** Keeps both panes usable at the current window size. */
  const clamp = (percent: number): number => {
    const size = (side ? container.current?.clientWidth : container.current?.clientHeight) || 1000
    const min = Math.min(50, (MIN_PANE_PX[layout] / size) * 100)
    return Math.max(min, Math.min(100 - min, percent))
  }

  const percentAt = (e: React.PointerEvent): number => {
    const box = (container.current as HTMLDivElement).getBoundingClientRect()
    return clamp(side ? ((e.clientX - box.left) / box.width) * 100 : ((e.clientY - box.top) / box.height) * 100)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    const delta = { [side ? 'ArrowLeft' : 'ArrowUp']: -KEY_STEP, [side ? 'ArrowRight' : 'ArrowDown']: KEY_STEP }[e.key]
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if (delta) setSplit(clamp(split + delta))
    else if (e.key === 'Home') setSplit(clamp(0))
    else if (e.key === 'End') setSplit(clamp(100))
    else if (e.key === 'Enter') setSplit(DEFAULT_SPLIT)
    else return
    e.preventDefault()
  }

  return (
    <div ref={container} data-testid="editor-split" data-layout={layout} className={cn('flex min-h-0 min-w-0 flex-1 overflow-hidden', !side && 'flex-col')}>
      <div
        data-testid="request-pane"
        className="shrink-0 overflow-hidden"
        style={{
          [side ? 'width' : 'height']: `${split}%`,
          // A split chosen in a large window must leave room for both panes in a small one
          [side ? 'minWidth' : 'minHeight']: `min(50%, ${MIN_PANE_PX[layout]}px)`,
          [side ? 'maxWidth' : 'maxHeight']: `max(50%, calc(100% - ${MIN_PANE_PX[layout]}px))`,
        }}
      >
        {first}
      </div>
      <div
        role="separator"
        tabIndex={0}
        aria-label="Resize request and response"
        aria-orientation={side ? 'vertical' : 'horizontal'}
        aria-valuenow={Math.round(split)}
        aria-valuemin={0}
        aria-valuemax={100}
        title="Drag or use the arrow keys to resize, double-click to reset"
        onPointerDown={(e) => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId) }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) setDragged(percentAt(e)) }}
        onLostPointerCapture={() => { if (dragged !== null) setSplit(dragged); setDragged(null) }}
        onDoubleClick={() => setSplit(DEFAULT_SPLIT)}
        onKeyDown={onKeyDown}
        className={cn(
          'group flex shrink-0 touch-none items-center justify-center outline-hidden',
          side ? 'w-2 cursor-col-resize' : 'h-2 cursor-row-resize',
        )}
      >
        <div className={cn(
          'bg-th-border group-hover:bg-blue-500/50 group-focus-visible:bg-blue-500',
          side ? 'h-full w-px group-hover:w-0.5 group-focus-visible:w-0.5' : 'h-px w-full group-hover:h-0.5 group-focus-visible:h-0.5',
        )} />
      </div>
      <div data-testid="response-pane" className="min-h-0 min-w-0 flex-1 overflow-hidden">{second}</div>
    </div>
  )
}
