import React, { useEffect, useRef, useState } from 'react'
import { useModalFocus } from '@/hooks/useModalFocus'
import { useUIStore } from '@/store/ui'

/** Asks before something that cannot be undone. Opened with `askToConfirm` from the UI store. */
export function ConfirmDialog() {
  const confirmation = useUIStore((s) => s.confirmation)
  const close = useUIStore((s) => s.closeConfirmation)
  const [busy, setBusy] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  useModalFocus(dialogRef, { active: !!confirmation })

  useEffect(() => {
    if (!confirmation || busy) return
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [confirmation, busy, close])

  if (!confirmation) return null

  const confirm = async () => {
    setBusy(true)
    try { await confirmation.onConfirm() } finally {
      setBusy(false)
      close()
    }
  }

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-xs"
      onClick={(e) => { if (e.target === e.currentTarget && !busy) close() }}
    >
      <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message" tabIndex={-1} className="w-full max-w-sm rounded-lg border border-th-border-strong bg-th-surface shadow-2xl">
        <h2 id="confirm-title" className="border-b border-th-border px-4 py-3 text-sm font-semibold text-th-text-primary">{confirmation.title}</h2>
        <p id="confirm-message" className="p-4 text-sm text-th-text-secondary">{confirmation.message}</p>
        <div className="flex items-center justify-end gap-2 border-t border-th-border px-4 py-3">
          <button onClick={close} disabled={busy} className="rounded-sm px-3 py-1.5 text-sm text-th-text-secondary hover:bg-th-surface-hover">Cancel</button>
          <button onClick={confirm} disabled={busy} className="rounded-sm bg-rose-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-500 disabled:opacity-50">{confirmation.confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}
