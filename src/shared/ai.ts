export type AiProvider = 'openai' | 'anthropic'

export const AI_DEFAULTS: Record<AiProvider, { label: string; baseUrl: string; model: string }> = {
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-6.2-sol' },
  anthropic: { label: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-6' },
}

export const aiBaseUrl = (provider: AiProvider, baseUrl: string | undefined): string =>
  (baseUrl?.trim() || AI_DEFAULTS[provider].baseUrl).replace(/\/+$/, '')

/** A key belongs to one provider at one address, and must not be sent to another. */
export const sameAiTarget = (a: { provider?: string; baseUrl?: string }, b: { provider?: string; baseUrl?: string }): boolean => {
  const target = (s: typeof a) => { const provider = s.provider === 'anthropic' ? 'anthropic' : 'openai'; return `${provider} ${aiBaseUrl(provider, s.baseUrl)}` }
  return target(a) === target(b)
}

/** Local models and some gateways need no key, the providers themselves do. */
export const aiConfigured = (settings: { provider: AiProvider; baseUrl?: string; hasApiKey?: boolean } | null | undefined): boolean =>
  !!settings && (!!settings.hasApiKey || aiBaseUrl(settings.provider, settings.baseUrl) !== AI_DEFAULTS[settings.provider].baseUrl)
