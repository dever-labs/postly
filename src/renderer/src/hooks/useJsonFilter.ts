import { useDeferredValue, useMemo } from 'react'
import { isJsonType } from '@/lib/responseBody'
import { useRequestsStore } from '@/store/requests'
import { useUIStore } from '@/store/ui'
import { EXTRACT_RULES_KEY, parseRules, selectJson, serializeRules, suggestVariable } from '../../../shared/extract'

/** The JSON path filter of the open request, applied to the response body. */
export function useJsonFilter(body: string, contentType: string) {
  const filter = useRequestsStore((s) => s.responseFilters[s.activeRequestId ?? ''] ?? '')
  const setFilter = useRequestsStore((s) => s.setResponseFilter)
  const canExtract = useRequestsStore((s) => ['http', 'graphql'].includes(s.editingRequest?.protocol ?? 'http'))
  // Large responses take a moment to filter; typing should not wait for it
  const applied = useDeferredValue(filter.trim())
  const active = applied !== '' && isJsonType(contentType)

  const parsed = useMemo(() => {
    if (!active) return null
    try { return { value: JSON.parse(body) as unknown } } catch { return { error: 'The response is not valid JSON' } }
  }, [active, body])
  const result = useMemo((): { text?: string; error?: string } => {
    if (!parsed) return {}
    if ('error' in parsed) return { error: parsed.error }
    const hit = selectJson(parsed.value, applied)
    return 'error' in hit ? { error: hit.error } : { text: JSON.stringify(hit.value, null, 2) }
  }, [parsed, applied])

  const extract = () => {
    const { editingRequest, updateField } = useRequestsStore.getState()
    if (!editingRequest) return
    const expression = filter.trim()
    const config = editingRequest.protocolConfig ?? {}
    const rules = parseRules(config[EXTRACT_RULES_KEY])
    if (!rules.some((r) => r.source === 'json' && r.expression.trim() === expression)) {
      const rule = { id: crypto.randomUUID(), source: 'json' as const, expression, variable: suggestVariable(expression), scope: 'environment' as const, enabled: true }
      updateField('protocolConfig', { ...config, [EXTRACT_RULES_KEY]: serializeRules([...rules, rule]) })
    }
    useUIStore.getState().setEditorTab('extract')
  }

  return {
    filter,
    setFilter,
    /** The matching part, or null to show the whole response. */
    text: result.text ?? null,
    error: result.error ?? null,
    extract: canExtract ? extract : undefined,
  }
}
