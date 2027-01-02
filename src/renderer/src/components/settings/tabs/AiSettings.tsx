import React, { useEffect, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { useSettingsStore } from '@/store/settings'
import { AI_DEFAULTS, sameAiTarget, type AiProvider } from '../../../../../shared/ai'

export function AiSettings() {
  const aiSettings = useSettingsStore((s) => s.ai)
  const save = useSettingsStore((s) => s.save)
  const load = useSettingsStore((s) => s.load)
  const [provider, setProvider] = useState<AiProvider>(aiSettings?.provider ?? 'openai')
  const [baseUrl, setBaseUrl] = useState(aiSettings?.baseUrl ?? '')
  const [models, setModels] = useState<string[]>([])
  const [modelsNote, setModelsNote] = useState<string | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [keepKey, setKeepKey] = useState(true)
  // A key belongs to one provider and address and must not be sent to another; the main process checks this too
  const hasApiKey = keepKey && Boolean(aiSettings?.hasApiKey) && sameAiTarget(aiSettings, { provider, baseUrl })
  const [model, setModel] = useState<string>(aiSettings?.model ?? '')
  const [showKey, setShowKey] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (aiSettings) {
      setProvider(aiSettings.provider ?? 'openai')
      setApiKey('')
      setKeepKey(true)
      setBaseUrl(aiSettings.baseUrl ?? '')
      setModel(aiSettings.model ?? '')
    }
  }, [aiSettings])

  const handleSave = async () => {
    await save('ai', { provider, apiKey: apiKey.trim(), hasApiKey, model: model.trim(), baseUrl: baseUrl.trim() })
    // Reads back what is stored, which never includes the key itself
    await load()
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const loadModels = async () => {
    setModelsNote('Loading…')
    const { data, error } = await window.api.ai.models({ provider, baseUrl: baseUrl.trim(), apiKey: apiKey.trim() }) as { data?: string[]; error?: string }
    setModels(data ?? [])
    setModelsNote(error ?? `Models found: ${data?.length ?? 0}. Pick one from the list in the field.`)
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-base font-semibold text-th-text-primary mb-1">AI Integration</h2>
        <p className="text-sm text-th-text-muted">Configure an AI provider to help design and generate API endpoints.</p>
      </div>

      {/* Provider */}
      <div className="flex flex-col gap-2">
        <label className="text-sm font-medium text-th-text-secondary">Provider</label>
        <div className="flex gap-2">
          {(['openai', 'anthropic'] as const).map((p) => (
            <button
              key={p}
              onClick={() => {
                if (p === provider) return
                setProvider(p)
                setModel('')
                setApiKey('')
                setBaseUrl(p === aiSettings?.provider ? aiSettings.baseUrl ?? '' : '')
                setModels([])
                setModelsNote(null)
              }}
              className={`flex-1 rounded-md border px-4 py-2 text-sm transition-colors focus:outline-hidden ${
                provider === p
                  ? 'border-blue-500 bg-blue-500/10 text-blue-400 light:text-blue-800'
                  : 'border-th-border text-th-text-muted hover:border-th-border-strong hover:text-th-text-primary'
              }`}
            >
              {p === 'openai' ? 'OpenAI' : 'Anthropic'}
            </button>
          ))}
        </div>
      </div>

      {/* API Key */}
      <div className="flex flex-col gap-2">
        <label className="text-sm font-medium text-th-text-secondary">
          API Key <span className="text-th-text-faint font-normal">({provider === 'openai' ? 'sk-...' : 'sk-ant-...'})</span>
        </label>
        <div className="relative">
          <input
            type={showKey ? 'text' : 'password'}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            aria-label="API key"
            placeholder={hasApiKey ? 'A key is saved. Type to replace it.' : `Enter your ${provider === 'openai' ? 'OpenAI' : 'Anthropic'} API key`}
            className="w-full rounded-md border border-th-border bg-th-surface px-3 py-2 pr-10 text-sm text-th-text-primary placeholder:text-th-text-faint focus:border-th-border-strong focus:outline-hidden"
          />
          <button aria-label={showKey ? 'Hide API key' : 'Show API key'}
            onClick={() => setShowKey(!showKey)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-th-text-subtle hover:text-th-text-secondary focus:outline-hidden"
          >
            {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {hasApiKey && (
          <button
            onClick={() => { setApiKey(''); setKeepKey(false) }}
            className="self-start text-xs text-th-text-subtle underline hover:text-th-text-primary"
          >
            Remove saved key
          </button>
        )}
        <p className="text-xs text-th-text-faint">Stored locally. Only sent to the selected provider, or to the address below.</p>
      </div>

      {/* Model */}
      <div className="flex flex-col gap-2">
        <label htmlFor="ai-model-optional-leave-blank-for" className="text-sm font-medium text-th-text-secondary">Model <span className="text-th-text-faint font-normal">(optional — leave blank for default)</span></label>
        <div className="flex gap-2">
          <input
            id="ai-model-optional-leave-blank-for"
            list="ai-models"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={AI_DEFAULTS[provider].model}
            spellCheck={false}
            className="min-w-0 flex-1 rounded-md border border-th-border bg-th-surface px-3 py-2 text-sm text-th-text-primary placeholder:text-th-text-faint focus:border-th-border-strong focus:outline-hidden"
          />
          <datalist id="ai-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
          <button onClick={() => void loadModels()} className="shrink-0 rounded-md border border-th-border px-3 py-2 text-sm text-th-text-secondary hover:border-th-border-strong hover:text-th-text-primary">
            Load models
          </button>
        </div>
        {modelsNote && <p role="status" className="whitespace-pre-wrap break-words text-xs text-th-text-muted">{modelsNote}</p>}
      </div>

      {/* Address */}
      <div className="flex flex-col gap-2">
        <label htmlFor="ai-base-url" className="text-sm font-medium text-th-text-secondary">Address <span className="text-th-text-faint font-normal">(optional, for a company gateway or a local model)</span></label>
        <input
          id="ai-base-url"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          placeholder={AI_DEFAULTS[provider].baseUrl}
          spellCheck={false}
          className="w-full rounded-md border border-th-border bg-th-surface px-3 py-2 text-sm text-th-text-primary placeholder:text-th-text-faint focus:border-th-border-strong focus:outline-hidden"
        />
        <p className="text-xs text-th-text-faint">It must offer the same API as {AI_DEFAULTS[provider].label}. A saved key is only used for the address it was saved for, so enter it again after changing this.</p>
      </div>

      <button
        onClick={handleSave}
        className={`self-start rounded-md px-4 py-2 text-sm font-medium transition-colors focus:outline-hidden ${
          saved
            ? 'bg-emerald-600 text-white'
            : 'bg-blue-600 text-white hover:bg-blue-500'
        }`}
      >
        {saved ? '✓ Saved' : 'Save'}
      </button>
    </div>
  )
}
