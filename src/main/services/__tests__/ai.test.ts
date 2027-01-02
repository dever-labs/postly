import http from 'http'
import type { AddressInfo } from 'net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { cancelAiStream, listAiModels, streamAiResponse, type AiStreamRequest } from '../ai'

type Seen = { url: string; headers: http.IncomingHttpHeaders; body: Record<string, unknown> }
let base = ''
let seen: Seen[] = []
let respond: (res: http.ServerResponse, req: http.IncomingMessage) => void = (res) => res.end()

const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', () => {
    seen.push({ url: req.url ?? '', headers: req.headers, body: body ? JSON.parse(body) as Record<string, unknown> : {} })
    respond(res, req)
  })
})
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
})
afterAll(() => { server.closeAllConnections(); server.close() })
beforeEach(() => { seen = [] })

const sse = (...events: unknown[]) => events.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join('')
const delta = (content: string) => ({ choices: [{ delta: { content } }] })
const fail = (status: number, body: unknown) => (res: http.ServerResponse) => { res.writeHead(status); res.end(typeof body === 'string' ? body : JSON.stringify(body)) }

async function ask(over: Partial<AiStreamRequest> = {}) {
  const chunks: string[] = []
  const ends: (string | undefined)[] = []
  await streamAiResponse(
    { requestId: 'r', provider: 'openai', apiKey: 'sk-test', model: '', baseUrl: base, messages: [{ role: 'system', content: 'be brief' }, { role: 'user', content: 'hi' }], ...over },
    (t) => chunks.push(t), (e) => ends.push(e))
  return { text: chunks.join(''), chunks, ends }
}

describe('streamAiResponse', () => {
  it('asks OpenAI and streams the answer, also when events and characters are split', async () => {
    respond = (res) => {
      const bytes = Buffer.from(sse({ choices: [{ delta: {} }] }, delta('Hé'), '{broken', delta('llo 🌍'), '[DONE]'))
      const cut = bytes.indexOf(0xc3) + 1
      res.write(bytes.subarray(0, cut))
      setTimeout(() => res.end(bytes.subarray(cut)), 20)
    }
    expect(await ask()).toMatchObject({ text: 'Héllo 🌍', ends: [undefined] })
    expect(seen[0]).toMatchObject({ url: '/v1/chat/completions', headers: { authorization: 'Bearer sk-test' }, body: { stream: true, messages: [{ role: 'system' }, { role: 'user' }] } })
    expect(seen[0].body.model).toBeTruthy()
  })

  it('asks Anthropic with the system prompt apart from the messages', async () => {
    respond = (res) => res.end(sse({ type: 'message_start' }, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'A' } }, { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{}' } }, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'B' } }))
    expect(await ask({ provider: 'anthropic', model: 'mine' })).toMatchObject({ chunks: ['A', 'B'], ends: [undefined] })
    expect(seen[0]).toMatchObject({ url: '/v1/messages', headers: { 'x-api-key': 'sk-test', 'anthropic-version': '2023-06-01' }, body: { model: 'mine', system: 'be brief', messages: [{ role: 'user', content: 'hi' }] } })
  })

  it('sends no key when there is none, for local models', async () => {
    respond = (res) => res.end(sse(delta('ok')))
    await ask({ apiKey: '' })
    expect(seen[0].headers).not.toHaveProperty('authorization')
  })

  it.each([
    [401, { error: { message: 'Incorrect API key provided' } }, /401: Incorrect API key provided\nCheck the API key/],
    [404, { type: 'error', error: { type: 'not_found_error', message: 'model: old-model' } }, /404: model: old-model\n.*model/],
    [429, { error: { message: 'You exceeded your current quota' } }, /429: You exceeded your current quota/],
    [502, '<html>bad gateway</html>', /^The provider answered with status 502\.$/],
    [302, '', /status 302/],
  ])('reports status %i with the message of the provider', async (status, body, expected) => {
    respond = fail(status, body)
    const { text, ends } = await ask()
    expect(text).toBe('')
    expect(ends).toHaveLength(1)
    expect(ends[0]).toMatch(expected)
  })

  it('reports an error in the middle of an answer once, and keeps what came before', async () => {
    respond = (res) => res.end(sse({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Half' } }, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }))
    expect(await ask({ provider: 'anthropic' })).toMatchObject({ text: 'Half', ends: ['Overloaded'] })
  })

  const claude = (stop_reason: string, text = '') => [...(text ? [{ type: 'content_block_delta', delta: { type: 'text_delta', text } }] : []), { type: 'message_delta', delta: { stop_reason } }]
  const gpt = (finish_reason: string, text = '') => [...(text ? [delta(text)] : []), { choices: [{ delta: {}, finish_reason }] }]
  it.each([
    ['anthropic', claude('end_turn', 'Hi'), undefined],
    ['anthropic', claude('refusal'), /declined/],
    ['anthropic', claude('max_tokens', 'Half'), /cut off/],
    ['openai', gpt('stop', 'Hi'), undefined],
    ['openai', gpt('length', 'Half'), /cut off/],
    ['openai', gpt('content_filter'), /declined/],
    ['openai', [{ choices: [{ delta: { refusal: 'No' } }] }, ...gpt('stop')], /declined/],
    ['openai', gpt('stop'), /empty answer/],
  ] as const)('%s: says when an answer is refused, cut off or empty (%#)', async (provider, events, expected) => {
    respond = (res) => res.end(sse(...events))
    const { ends } = await ask({ provider })
    expect(ends).toHaveLength(1)
    if (expected) expect(ends[0]).toMatch(expected)
    else expect(ends[0]).toBeUndefined()
  })

  it('does not take a web page for an answer', async () => {
    respond = (res) => res.end('<html>login</html>')
    expect((await ask()).ends[0]).toMatch(/empty answer.*address/)
  })

  it('reports a broken and a refused connection', async () => {
    respond = (res) => { res.write(sse(delta('Half'))); setTimeout(() => res.destroy(), 20) }
    expect((await ask()).ends[0]).toMatch(/Could not reach the provider/)
    expect((await ask({ baseUrl: 'http://127.0.0.1:9' })).ends[0]).toMatch(/ECONNREFUSED/)
  })

  it('stops quietly when cancelled', async () => {
    respond = (res) => { res.write(sse(delta('Half'))); setTimeout(() => cancelAiStream('r'), 20) }
    expect(await ask()).toMatchObject({ text: 'Half', ends: [] })
  })
})

describe('listAiModels', () => {
  it('lists the models of the address, newest first', async () => {
    respond = (res) => res.end(JSON.stringify({ data: [{ id: 'old', created: 1 }, { id: 'new', created: 2 }] }))
    expect(await listAiModels({ provider: 'openai', apiKey: 'k', baseUrl: `${base}/` })).toEqual(['new', 'old'])
    expect(seen[0].url).toBe('/v1/models')
  })

  it('says why it could not', async () => {
    respond = fail(401, { error: { message: 'bad key' } })
    await expect(listAiModels({ provider: 'openai', apiKey: 'k', baseUrl: base })).rejects.toThrow(/401: bad key/)
    respond = (res) => res.end('<html>')
    await expect(listAiModels({ provider: 'openai', apiKey: 'k', baseUrl: base })).rejects.toThrow(/did not answer with a list/)
  })
})
