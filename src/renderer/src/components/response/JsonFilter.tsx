import { Variable, X } from 'lucide-react'
import React from 'react'

interface JsonFilterProps {
  value: string
  error: string | null
  onChange: (value: string) => void
  /** Missing when the request cannot have Extract rules. */
  onExtract?: () => void
}

export function JsonFilter({ value, error, onChange, onExtract }: JsonFilterProps) {
  const active = value.trim() !== ''
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <input
            data-testid="json-filter"
            aria-label="Filter by JSON path"
            aria-invalid={!!error}
            aria-describedby={error ? 'json-filter-error' : undefined}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Filter, for example $.items[*].id"
            spellCheck={false}
            className="h-7 w-full rounded-sm border border-th-border bg-th-surface pl-2 pr-7 font-mono text-xs text-th-text-primary placeholder:text-th-text-subtle focus:border-th-border-strong focus:outline-hidden"
          />
          {active && (
            <button
              type="button"
              aria-label="Clear filter"
              onClick={() => onChange('')}
              className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-sm text-th-text-subtle hover:text-th-text-secondary focus:outline-hidden focus-visible:ring-1 focus-visible:ring-th-border-strong"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        {active && !error && onExtract && (
          <button
            type="button"
            onClick={onExtract}
            title="Save this value in a variable after each response"
            className="flex h-7 shrink-0 items-center gap-1.5 rounded-sm px-2 text-xs text-th-text-subtle hover:bg-th-surface-raised hover:text-th-text-secondary focus:outline-hidden focus-visible:ring-1 focus-visible:ring-th-border-strong"
          >
            <Variable className="h-3.5 w-3.5" /> Extract to variable
          </button>
        )}
      </div>
      {error && <p id="json-filter-error" role="status" className="text-xs text-amber-400 light:text-amber-800">{error}. Showing the whole response.</p>}
    </div>
  )
}
