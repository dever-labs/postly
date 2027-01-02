import { Plus, Trash2 } from 'lucide-react'
import React from 'react'
import type { KeyValuePair } from '@/types'
import { Button } from '@/components/ui/Button'
import { EnvInput } from '@/components/editor/EnvInput'
import { cn } from '@/lib/utils'

interface ParamsTabProps {
  params: KeyValuePair[]
  onChange: (params: KeyValuePair[]) => void
  /** The `:name` segments of the URL. */
  pathNames: string[]
  pathValues: Record<string, string>
  onPathChange: (values: Record<string, string>) => void
}

const field = 'w-full rounded-sm border border-th-border-strong bg-th-surface px-3 py-1.5 text-sm text-th-text-primary placeholder:text-th-text-subtle focus:border-th-border-strong focus:outline-hidden focus:ring-1 focus:ring-th-border-strong'

export const ParamsTab = React.memo(function ParamsTab({ params, onChange, pathNames, pathValues, onPathChange }: ParamsTabProps) {
  const addRow = () => {
    onChange([...params, { id: crypto.randomUUID(), key: '', value: '', enabled: true }])
  }

  const updateRow = (id: string, name: keyof KeyValuePair, value: unknown) => {
    onChange(params.map((p) => (p.id === id ? { ...p, [name]: value } : p)))
  }

  const deleteRow = (id: string) => {
    onChange(params.filter((p) => p.id !== id))
  }

  const setPathValue = (name: string, value: string) =>
    onPathChange(Object.fromEntries(pathNames.map((n) => [n, n === name ? value : pathValues[n] ?? ''])))

  return (
    <div className="flex flex-col gap-1 p-3">
      {pathNames.length > 0 && (
        <div data-testid="path-params" className="mb-3 flex flex-col gap-1">
          <p className="px-1 text-xs text-th-text-subtle">Path parameters</p>
          {pathNames.map((name) => (
            <div key={name} className="grid grid-cols-[24px_1fr_1fr_28px] items-center gap-1">
              <span />
              <span className="truncate px-3 font-mono text-sm text-th-text-secondary" title={name}>{name}</span>
              <EnvInput
                aria-label={`Value of ${name}`}
                value={pathValues[name] ?? ''}
                onChange={(v) => setPathValue(name, v)}
                placeholder="Value"
                className={field}
              />
            </div>
          ))}
          <p className="mt-2 px-1 text-xs text-th-text-subtle">Query parameters</p>
        </div>
      )}
      {params.length > 0 && (
        <div className="mb-1 grid grid-cols-[24px_1fr_1fr_28px] gap-1 px-1 text-xs text-th-text-subtle">
          <span />
          <span>Key</span>
          <span>Value</span>
          <span />
        </div>
      )}

      {params.map((param, index) => (
        // By position: a row from the URL gets a new id on its first edit, which should not take the focus away
        <div
          key={index}
          className={cn('grid grid-cols-[24px_1fr_1fr_28px] items-center gap-1', !param.enabled && 'opacity-50')}
        >
          <input
            type="checkbox"
            checked={param.enabled}
            onChange={(e) => updateRow(param.id, 'enabled', e.target.checked)}
            className="h-4 w-4 cursor-pointer accent-th-text-subtle"
          />
          <EnvInput
            value={param.key}
            onChange={(v) => updateRow(param.id, 'key', v)}
            placeholder="Key"
            className={field}
          />
          <EnvInput
            value={param.value}
            onChange={(v) => updateRow(param.id, 'value', v)}
            placeholder="Value"
            className={field}
          />
          <button
            onClick={() => deleteRow(param.id)}
            className="flex h-8 w-7 items-center justify-center rounded-sm text-th-text-faint hover:bg-th-surface-raised hover:text-rose-400 focus:outline-hidden"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}

      <Button variant="ghost" size="sm" className="mt-1 w-fit gap-1.5 text-th-text-muted" onClick={addRow}>
        <Plus className="h-3.5 w-3.5" /> Add row
      </Button>
    </div>
  )
})
