import '@/lib/monaco-setup'
import Editor from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import { Search } from 'lucide-react'
import React, { useMemo, useRef } from 'react'
import { useUIStore } from '@/store/ui'
import { isJsonType, prettyBody } from '@/lib/responseBody'

function getLanguage(contentType: string): string {
  if (isJsonType(contentType)) return 'json'
  if (contentType.includes('text/html')) return 'html'
  if (contentType.includes('application/xml') || contentType.includes('text/xml')) return 'xml'
  return 'plaintext'
}

interface PrettyTabProps {
  body: string
  contentType: string
  /** Shown above the text, beside the search button. */
  children?: React.ReactNode
}

export function PrettyTab({ body, contentType, children }: PrettyTabProps) {
  const language = getLanguage(contentType)
  const value = useMemo(() => prettyBody(body, contentType), [body, contentType])
  const fontSize = useUIStore((s) => s.editorFontSize)
  const theme = useUIStore((s) => s.theme)

  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null)
  const search = () => {
    editorRef.current?.focus()
    void editorRef.current?.getAction('actions.find')?.run()
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start gap-2 border-b border-th-border px-3 py-1.5">
        <div className="min-w-0 flex-1">{children}</div>
        <button
          type="button"
          onClick={search}
          aria-label="Search in the response"
          title={`Search in the response (${window.api.platform === 'darwin' ? '⌘F' : 'Ctrl+F'})`}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-th-text-subtle hover:bg-th-surface-raised hover:text-th-text-secondary focus:outline-hidden focus-visible:ring-1 focus-visible:ring-th-border-strong"
        >
          <Search className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <Editor
          height="100%"
          language={language}
          theme={theme === 'light' ? 'vs' : 'vs-dark'}
          value={value}
          onMount={(mounted) => { editorRef.current = mounted }}
          options={{
            readOnly: true,
            minimap: { enabled: false },
            fontSize,
            lineNumbers: 'off',
            scrollBeyondLastLine: false,
            wordWrap: 'on',
            padding: { top: 8 },
          }}
        />
      </div>
    </div>
  )
}
