import { Monitor, Moon, Sun } from 'lucide-react'
import React from 'react'
import { useUIStore } from '@/store/ui'
import type { ThemePreference } from '@/lib/theme'
import { EDITOR_FONT_SIZES, ZOOM_LEVELS } from '@/lib/textSize'
import { withShortcut } from '@/lib/shortcutHint'
import { cn } from '@/lib/utils'

const THEMES: { id: ThemePreference; label: string; icon: React.ReactNode; description: string }[] = [
  { id: 'dark',   label: 'Dark',   icon: <Moon className="h-5 w-5" />,    description: 'Easy on the eyes' },
  { id: 'light',  label: 'Light',  icon: <Sun className="h-5 w-5" />,     description: 'High contrast' },
  { id: 'system', label: 'System', icon: <Monitor className="h-5 w-5" />, description: 'Follow OS setting' },
]

export function AppearanceSettings() {
  const activeId = useUIStore((s) => s.themePreference)
  const setTheme = useUIStore((s) => s.setTheme)
  const { zoom, setZoom, editorFontSize, setEditorFontSize } = useUIStore()
  const sizes = [
    { id: 'zoom', label: 'Zoom', hint: `${withShortcut('Zoom in', 'zoom-in')}, ${withShortcut('Zoom out', 'zoom-out')}, ${withShortcut('Normal size', 'zoom-reset')}`, value: zoom, values: ZOOM_LEVELS, unit: '%', set: setZoom },
    { id: 'editor-font-size', label: 'Text size in editors', hint: 'For request bodies, GraphQL queries and formatted responses', value: editorFontSize, values: EDITOR_FONT_SIZES, unit: ' px', set: setEditorFontSize },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-th-text-primary">Appearance</h2>
        <p className="mt-1 text-sm text-th-text-muted">Choose how Postly looks to you.</p>
      </div>

      <div>
        <label className="mb-3 block text-xs font-medium uppercase tracking-wide text-th-text-subtle">
          Theme
        </label>
        <div className="grid grid-cols-3 gap-3">
          {THEMES.map(({ id, label, icon, description }) => (
            <button
              key={id}
              onClick={() => setTheme(id)}
              className={cn(
                'flex flex-col items-center gap-2.5 rounded-lg border px-4 py-4 text-center transition-colors focus:outline-hidden',
                activeId === id
                  ? 'border-blue-500 bg-blue-500/10 text-th-text-primary'
                  : 'border-th-border bg-th-surface-raised text-th-text-muted hover:border-th-border-strong hover:text-th-text-secondary'
              )}
            >
              <span className={cn(activeId === id ? 'text-blue-400 light:text-blue-800' : '')}>{icon}</span>
              <div>
                <div className="text-sm font-medium">{label}</div>
                <div className="mt-0.5 text-xs text-th-text-subtle">{description}</div>
              </div>
              {activeId === id && (
                <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
              )}
            </button>
          ))}
        </div>
      </div>

      {sizes.map(({ id, label, hint, value, values, unit, set }) => (
        <div key={id} className="flex items-center justify-between gap-6">
          <div>
            <label htmlFor={id} className="text-sm font-medium text-th-text-secondary">{label}</label>
            <p className="mt-0.5 text-xs text-th-text-subtle">{hint}</p>
          </div>
          <select id={id} value={value} onChange={(e) => set(Number(e.target.value))} className="shrink-0 rounded-md border border-th-border bg-th-surface px-3 py-2 text-sm text-th-text-primary focus:border-th-border-strong focus:outline-hidden">
            {values.map((v) => <option key={v} value={v}>{v}{unit}</option>)}
          </select>
        </div>
      ))}
    </div>
  )
}
