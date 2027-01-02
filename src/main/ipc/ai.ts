import { ipcMain } from 'electron'
import { queryOne } from '../database'
import { cancelAiStream, listAiModels, streamAiResponse, type AiChatMessage, type AiConnection } from '../services/ai'
import { sameAiTarget, type AiProvider } from '../../shared/ai'

type StoredAi = { provider?: string; apiKey?: string; model?: string; baseUrl?: string }

const toProvider = (value: unknown): AiProvider => (value === 'anthropic' ? 'anthropic' : 'openai')

function storedSettings(): AiConnection & { model: string } {
  const row = queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', ['ai'])
  const stored = row ? (JSON.parse(row.value) as StoredAi) : {}
  return { provider: toProvider(stored.provider), apiKey: stored.apiKey ?? '', model: stored.model ?? '', baseUrl: stored.baseUrl ?? '' }
}

export function registerAiHandlers(): void {
  ipcMain.handle('postly:ai:chat', async (event, args: { requestId: string; messages: AiChatMessage[] }) => {
    const send = (payload: { text: string; done: boolean; error?: string }) => {
      if (!event.sender.isDestroyed()) event.sender.send('postly:ai:chunk', { requestId: args.requestId, ...payload })
    }
    // Provider, address and key always come from the saved settings together
    void streamAiResponse(
      { ...storedSettings(), requestId: args.requestId, messages: args.messages },
      (text) => send({ text, done: false }),
      (error) => send({ text: '', done: true, error })
    )
    return { data: true }
  })

  ipcMain.handle('postly:ai:cancel', async (_, args: { requestId: string }) => {
    cancelAiStream(args.requestId)
    return { data: true }
  })

  /** Lists models for settings that may not be saved yet. The saved key is only used for the address it was saved for. */
  ipcMain.handle('postly:ai:models', async (_, args: { provider: string; baseUrl?: string; apiKey?: string }) => {
    try {
      const stored = storedSettings()
      const apiKey = args.apiKey || (sameAiTarget(args, stored) ? stored.apiKey : '')
      return { data: await listAiModels({ provider: toProvider(args.provider), baseUrl: args.baseUrl, apiKey }) }
    } catch (err) { return { error: err instanceof Error ? err.message : String(err) } }
  })
}
