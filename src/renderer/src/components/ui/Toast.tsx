import { X } from 'lucide-react'
import React, { useEffect } from 'react'
import { useUIStore, type ToastAction } from '@/store/ui'
import { cn } from '@/lib/utils'

const TOAST_DURATION = 3000
/** Long enough to read the message and decide. */
const ACTION_TOAST_DURATION = 10_000

function ToastItem({ id, message, type, action }: { id: string; message: string; type: 'success' | 'error' | 'info'; action?: ToastAction }) {
  const removeToast = useUIStore((s) => s.removeToast)

  useEffect(() => {
    const timer = setTimeout(() => removeToast(id), action ? ACTION_TOAST_DURATION : TOAST_DURATION)
    return () => clearTimeout(timer)
  }, [id, action, removeToast])

  const borderColor = {
    success: 'border-l-emerald-500',
    error: 'border-l-rose-500',
    info: 'border-l-blue-500',
  }[type]

  return (
    <div
      role="status"
      className={cn(
        'flex items-start gap-3 rounded-sm border border-th-border bg-th-surface px-4 py-3 shadow-lg border-l-4',
        borderColor
      )}
    >
      <p className="flex-1 text-sm text-th-text-primary">{message}</p>
      {action && (
        <button
          onClick={() => { removeToast(id); action.onClick() }}
          className="shrink-0 rounded-sm text-sm font-medium text-blue-400 hover:underline focus-visible:outline-2 light:text-blue-800"
        >
          {action.label}
        </button>
      )}
      <button
        aria-label="Dismiss"
        onClick={() => removeToast(id)}
        className="shrink-0 text-th-text-subtle hover:text-th-text-secondary focus:outline-hidden"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

export function Toaster() {
  const toasts = useUIStore((s) => s.toasts)

  if (toasts.length === 0) return null

  return (
    <div className="fixed bottom-4 right-4 z-[100] flex max-w-sm flex-col gap-2">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} {...toast} />
      ))}
    </div>
  )
}
