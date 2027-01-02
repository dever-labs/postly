import React from 'react'
import type { HttpResponse } from '@/types'
import { cn } from '@/lib/utils'
import { formatSize } from '@/lib/responseBody'

/** Time of day, with the date added when the response is not from today. */
function formatReceivedAt(at: number): string {
  const date = new Date(at)
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString()
    : date.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
}

interface ResponseStatusProps {
  response: HttpResponse
}

export function ResponseStatus({ response }: ResponseStatusProps) {
  const status = response.status

  const statusVariant =
    status >= 200 && status < 300
      ? 'bg-emerald-900/50 text-emerald-400 light:bg-emerald-100 light:text-emerald-800'
      : status >= 300 && status < 400
      ? 'bg-amber-900/50 text-amber-400 light:bg-amber-100 light:text-amber-900'
      : status >= 400
      ? 'bg-rose-900/50 text-rose-400 light:bg-rose-100 light:text-rose-800'
      : 'bg-th-surface-raised text-th-text-muted'

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <span className={cn('rounded-sm px-2 py-0.5 text-xs font-medium', statusVariant)}>
        {status} {response.statusText}
      </span>
      <span className="text-xs text-th-text-subtle">{response.duration} ms</span>
      <span className="text-xs text-th-text-subtle">{formatSize(response.size)}</span>
      {response.receivedAt !== undefined && (
        <time
          data-testid="response-time"
          dateTime={new Date(response.receivedAt).toISOString()}
          title={`Received ${new Date(response.receivedAt).toLocaleString()}`}
          className="text-xs text-th-text-subtle"
        >
          {formatReceivedAt(response.receivedAt)}
        </time>
      )}
    </div>
  )
}
