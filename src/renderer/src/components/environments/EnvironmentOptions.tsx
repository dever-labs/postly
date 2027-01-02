import React from 'react'
import { DOT_CLASSES, ENVIRONMENT_COLORS } from '@/lib/environmentColors'
import { cn } from '@/lib/utils'
import { useEnvironmentsStore } from '@/store/environments'
import type { Environment } from '@/types'

/** Colour and protection of an environment. Saved right away, unlike its variables. */
export function EnvironmentOptions({ environment }: { environment: Environment }) {
  const updateEnvironment = useEnvironmentsStore((s) => s.updateEnvironment)
  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-8 gap-y-3 text-sm text-th-text-secondary">
      <div role="radiogroup" aria-label="Colour" className="flex items-center gap-2">
        <span className="mr-1">Colour</span>
        {[null, ...ENVIRONMENT_COLORS].map((color) => (
          <button
            key={color ?? 'none'}
            role="radio"
            aria-checked={environment.color === color}
            aria-label={color ?? 'none'}
            title={color ?? 'none'}
            onClick={() => void updateEnvironment(environment.id, { color })}
            className={cn(
              'h-5 w-5 rounded-full ring-offset-2 ring-offset-th-bg focus:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500',
              color ? DOT_CLASSES[color] : 'border border-th-text-subtle',
              environment.color === color && 'ring-2 ring-th-text-secondary'
            )}
          />
        ))}
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={environment.isProtected} onChange={(e) => void updateEnvironment(environment.id, { isProtected: e.target.checked })} />
        Ask before sending POST, PUT, PATCH and DELETE requests
      </label>
    </div>
  )
}
