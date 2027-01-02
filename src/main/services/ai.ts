import axios from 'axios'
import type { Readable } from 'stream'
import { StringDecoder } from 'string_decoder'
import { AI_DEFAULTS, aiBaseUrl, type AiProvider } from '../../shared/ai'

export interface AiChatMessage {
  role: 'user' | 'assistant' | 'system'
  content: string
}

export interface AiConnection {
  provider: AiProvider
  apiKey: string
  /** Empty for the provider itself; otherwise a gateway or a local server with the same API. */
  baseUrl?: string
}

export interface AiStreamRequest extends AiConnection {
  requestId: string
  model: string
  messages: AiChatMessage[]
}

// Thinking counts towards this too, so a low limit would cut answers off
const MAX_TOKENS = 32_000
const MAX_ERROR_BYTES = 64 * 1024
const CONNECT_TIMEOUT_MS = 60_000
const activeRequests = new Map<string, AbortController>()

export function cancelAiStream(requestId: string): void {
  activeRequests.get(requestId)?.abort()
  activeRequests.delete(requestId)
}

function headersFor({ provider, apiKey }: AiConnection): Record<string, string> {
  if (provider === 'anthropic') return { 'anthropic-version': '2023-06-01', ...(apiKey && { 'x-api-key': apiKey }) }
  return apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
}

type Json = { error?: { message?: string } | string; message?: string }
const messageIn = (json: Json | null): string | undefined =>
  (typeof json?.error === 'string' ? json.error : json?.error?.message) ?? json?.message

function parse(text: string): Json | null {
  try { return JSON.parse(text) as Json } catch { return null }
}

const ADVICE: Record<number, string> = {
  401: 'Check the API key in Settings → AI.',
  403: 'The API key may not have access to this model.',
  404: 'The model or address may not exist. Check both in Settings → AI.',
  429: 'The limit or the credit of the account is used up.',
}

function describeStatus(status: number, body: string): string {
  const detail = messageIn(parse(body)) ?? (/^\s*</.test(body) ? '' : body.trim().slice(0, 300))
  return [`The provider answered with status ${status}${detail ? `: ${detail}` : '.'}`, ADVICE[status]].filter(Boolean).join('\n')
}

async function readText(stream: Readable): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of stream) {
    chunks.push(chunk as Buffer)
    size += (chunk as Buffer).length
    if (size > MAX_ERROR_BYTES) break
  }
  return Buffer.concat(chunks).toString('utf8')
}

const describeError = (err: unknown): string => {
  const { message, code } = err as { message?: string; code?: string }
  return `Could not reach the provider: ${message || code || String(err)}`
}

// No agents or proxy here: the interceptor from installAxiosProxy adds the proxy and certificates from the settings
const requestOptions = (connection: AiConnection) => ({
  headers: headersFor(connection),
  validateStatus: () => true,
  // A redirect would carry the key to another address
  maxRedirects: 0,
})

type StreamEvent = Json & {
  type?: string
  choices?: { delta?: { content?: string; refusal?: string }; finish_reason?: string | null }[]
  delta?: { type?: string; text?: string; stop_reason?: string | null }
}

/** Why an answer that arrived without an error is still not complete. */
function describeEnd(reason: string | undefined, hasText: boolean): string | undefined {
  if (reason === 'refusal' || reason === 'content_filter') return 'The provider declined to answer this.'
  if (reason === 'max_tokens' || reason === 'length') return 'The answer was cut off because it became too long. Ask for less at a time.'
  return hasText ? undefined : 'The provider sent an empty answer. Check the address and the model in Settings → AI.'
}

/** Streams an answer. `onDone` is called once, with a message for the user when it failed, and not at all after cancelling. */
export async function streamAiResponse(params: AiStreamRequest, onChunk: (text: string) => void, onDone: (error?: string) => void): Promise<void> {
  const { requestId, provider, messages } = params
  const model = params.model || AI_DEFAULTS[provider].model
  const system = messages.find((m) => m.role === 'system')?.content
  const [path, body] = provider === 'openai'
    ? ['/chat/completions', { model, messages, stream: true }]
    : ['/messages', { model, max_tokens: MAX_TOKENS, ...(system && { system }), messages: messages.filter((m) => m.role !== 'system'), stream: true }]

  const controller = new AbortController()
  activeRequests.set(requestId, controller)
  const done = (error?: string) => {
    if (controller.signal.aborted) return
    if (activeRequests.get(requestId) === controller) activeRequests.delete(requestId)
    clearTimeout(timer)
    onDone(error)
  }
  // Only for the first answer: a long reply may take its time
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; done(`The provider did not answer within ${CONNECT_TIMEOUT_MS / 1000} seconds.`); controller.abort() }, CONNECT_TIMEOUT_MS)

  let hasText = false
  let endReason: string | undefined
  /** Handles one line of the stream; returns an error reported inside it. */
  const readLine = (line: string): string | undefined => {
    if (!line.startsWith('data:')) return
    const event = parse(line.slice(5).trim()) as StreamEvent | null
    if (!event) return
    if (event.error || event.type === 'error') return messageIn(event) ?? 'The provider stopped with an error.'
    const text = provider === 'openai' ? event.choices?.[0]?.delta?.content : event.delta?.type === 'text_delta' ? event.delta.text : undefined
    const choice = event.choices?.[0]
    // OpenAI ends a refusal with an ordinary "stop"
    if (endReason !== 'refusal') endReason = (choice?.delta?.refusal ? 'refusal' : choice?.finish_reason ?? event.delta?.stop_reason) ?? endReason
    if (text) { hasText = true; onChunk(text) }
    return undefined
  }

  try {
    const response = await axios.post<Readable>(aiBaseUrl(provider, params.baseUrl) + path, body, { ...requestOptions(params), responseType: 'stream', signal: controller.signal })
    clearTimeout(timer)
    if (response.status < 200 || response.status >= 300) { done(describeStatus(response.status, await readText(response.data))); return }
    const decoder = new StringDecoder('utf8')
    let buffer = ''
    for await (const chunk of response.data) {
      const lines = (buffer + decoder.write(chunk as Buffer)).split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        const error = readLine(line.trim())
        if (error) { response.data.destroy(); done(error); return }
      }
    }
    done(readLine(buffer.trim()) ?? describeEnd(endReason, hasText))
  } catch (err) {
    if (!timedOut) done(describeError(err))
  } finally {
    clearTimeout(timer)
  }
}

/** The models this key can use, newest first as the provider lists them. */
export async function listAiModels(connection: AiConnection): Promise<string[]> {
  let response
  try {
    response = await axios.get<string>(`${aiBaseUrl(connection.provider, connection.baseUrl)}/models`, {
      ...requestOptions(connection), timeout: 20_000, responseType: 'text', transformResponse: (data: string) => data,
      ...(connection.provider === 'anthropic' && { params: { limit: 1000 } }),
    })
  } catch (err) { throw new Error(describeError(err), { cause: err }) }
  if (response.status !== 200) throw new Error(describeStatus(response.status, String(response.data)))
  const list = (parse(response.data) as { data?: { id?: string; created?: number }[] } | null)?.data
  if (!Array.isArray(list)) throw new Error('The address did not answer with a list of models.')
  return list.filter((m) => m.id).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)).map((m) => m.id as string)
}
