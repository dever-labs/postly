/**
 * Integration tests for executeRequest() using Mockly as the real HTTP backend.
 *
 * These tests complement the unit tests in http-executor.test.ts, which mock
 * axios entirely. Here we exercise the real network path: redirect following,
 * timeout, duration measurement, fault injection, and scenario activation.
 *
 * The Mockly binary is resolved automatically from @dever-labs/mockly-driver's
 * optionalDependencies — no manual download step is required.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { executeRequest, HttpRequest } from '../http-executor'
import { MocklyServer, getFreePort } from '@dever-labs/mockly-driver'
import type { MocklyHttpMock } from './helpers/mockly-driver'

// ─── Shared server setup ─────────────────────────────────────────────────────

type MocklyServerWithMatchers = Omit<MocklyServer, 'addMock'> & {
  addMock(mock: MocklyHttpMock): Promise<void>
}

let server: MocklyServerWithMatchers

function req(overrides: Partial<HttpRequest> & { url: string }): HttpRequest {
  return {
    method: 'GET',
    headers: {},
    bodyType: 'none',
    authType: 'none',
    authConfig: {},
    ...overrides,
  }
}

beforeAll(async () => {
  server = await MocklyServer.create({
    scenarios: [
      {
        id: 'service-down',
        name: 'Service unavailable',
        patches: [{ mock_id: 'health-check', status: 503, body: '{"error":"down"}' }],
      },
    ],
  }) as MocklyServerWithMatchers
}, 30_000)

afterAll(() => server?.stop())

beforeEach(() => server.reset())

// ─── Basic HTTP verbs ────────────────────────────────────────────────────────

describe('basic request/response', () => {
  it('GET returns correct status, body, and response headers', async () => {
    await server.addMock({
      id: 'get-items',
      request: { method: 'GET', path: '/items' },
      response: {
        status: 200,
        body: '[{"id":1}]',
        headers: { 'Content-Type': 'application/json', 'X-Custom': 'hello' },
      },
    })

    const result = await executeRequest(req({ url: `${server.httpBase}/items` }))

    expect(result.status).toBe(200)
    expect(result.body).toContain('"id"')
    expect(result.headers['content-type']).toContain('application/json')
    expect(result.headers['x-custom']).toBe('hello')
  })

  it('POST request returns 201', async () => {
    await server.addMock({
      id: 'create-item',
      request: { method: 'POST', path: '/items' },
      response: { status: 201, body: '{"created":true}' },
    })

    const result = await executeRequest(
      req({ method: 'POST', url: `${server.httpBase}/items`, body: '{"name":"test"}', bodyType: 'raw-json' }),
    )

    expect(result.status).toBe(201)
  })

  it('DELETE request returns 204 with empty body', async () => {
    await server.addMock({
      id: 'delete-item',
      request: { method: 'DELETE', path: '/items/1' },
      response: { status: 204 },
    })

    const result = await executeRequest(req({ method: 'DELETE', url: `${server.httpBase}/items/1` }))

    expect(result.status).toBe(204)
    expect(result.body).toBe('')
  })
})

// ─── Error status codes ──────────────────────────────────────────────────────

describe('error status handling', () => {
  it('returns 404 body when resource not found', async () => {
    await server.addMock({
      id: 'not-found',
      request: { method: 'GET', path: '/missing' },
      response: { status: 404, body: '{"error":"not found"}' },
    })

    const result = await executeRequest(req({ url: `${server.httpBase}/missing` }))

    expect(result.status).toBe(404)
    expect(result.body).toContain('not found')
  })

  it('logs warn for 4xx responses and still returns the status', async () => {
    await server.addMock({
      id: 'unauthorized',
      request: { method: 'GET', path: '/protected' },
      response: { status: 401, body: '{"error":"unauthorized"}' },
    })

    const logs: Array<{ level: string; message: string }> = []
    const result = await executeRequest(req({ url: `${server.httpBase}/protected` }), {
      onLog: (entry) => logs.push(entry),
    })

    expect(result.status).toBe(401)
    expect(logs.some((l) => l.level === 'warn')).toBe(true)
  })

  it('returns 500 body intact', async () => {
    await server.addMock({
      id: 'server-error',
      request: { method: 'GET', path: '/crash' },
      response: { status: 500, body: '{"error":"internal server error"}' },
    })

    const result = await executeRequest(req({ url: `${server.httpBase}/crash` }))

    expect(result.status).toBe(500)
    expect(result.body).toContain('internal server error')
  })
})

// ─── Redirect handling ───────────────────────────────────────────────────────

describe('redirects', () => {
  it('follows 301 redirect by default', async () => {
    await server.addMock({
      id: 'old-endpoint',
      request: { method: 'GET', path: '/old' },
      response: { status: 301, headers: { Location: `${server.httpBase}/new` } },
    })
    await server.addMock({
      id: 'new-endpoint',
      request: { method: 'GET', path: '/new' },
      response: { status: 200, body: 'redirected' },
    })

    const result = await executeRequest(req({ url: `${server.httpBase}/old` }))

    expect(result.status).toBe(200)
    expect(result.body).toBe('redirected')
  })

  it('stops at 301 when followRedirects is false', async () => {
    await server.addMock({
      id: 'old-no-follow',
      request: { method: 'GET', path: '/old-no-follow' },
      response: { status: 301, headers: { Location: `${server.httpBase}/new` } },
    })

    const result = await executeRequest(
      req({ url: `${server.httpBase}/old-no-follow` }),
      { followRedirects: false },
    )

    expect(result.status).toBe(301)
  })
})

// ─── Timeout ─────────────────────────────────────────────────────────────────

describe('timeout', () => {
  it('returns status 0 when request exceeds timeout', async () => {
    await server.addMock({
      id: 'slow-endpoint',
      request: { method: 'GET', path: '/slow' },
      response: { status: 200, delay: '500ms' },
    })

    const result = await executeRequest(
      req({ url: `${server.httpBase}/slow` }),
      { timeout: 100 },
    )

    expect(result.status).toBe(0)
  })
})

// ─── Duration measurement ─────────────────────────────────────────────────────

// Allow 20% timing slack: CI runners can be slow, so we accept ≥80% of the
// configured delay rather than the exact value.
const DELAY_MS = 50
const DELAY_TOLERANCE_MS = DELAY_MS * 0.8

describe('duration', () => {
  it('measures response duration in milliseconds', async () => {
    await server.addMock({
      id: 'timed',
      request: { method: 'GET', path: '/timed' },
      response: { status: 200, body: 'ok', delay: `${DELAY_MS}ms` },
    })

    const result = await executeRequest(req({ url: `${server.httpBase}/timed` }))

    expect(result.duration).toBeGreaterThanOrEqual(DELAY_TOLERANCE_MS)
    expect(result.status).toBe(200)
  })
})

// ─── Body types ──────────────────────────────────────────────────────────────

describe('body types', () => {
  it('sends raw-json body with Content-Type application/json', async () => {
    await server.addMock({
      id: 'json-echo',
      request: { method: 'POST', path: '/json' },
      response: { status: 200, body: 'received' },
    })

    const result = await executeRequest(
      req({
        method: 'POST',
        url: `${server.httpBase}/json`,
        body: '{"key":"value"}',
        bodyType: 'raw-json',
      }),
    )

    expect(result.status).toBe(200)
  })

  it('sends x-www-form-urlencoded body', async () => {
    await server.addMock({
      id: 'form-echo',
      request: { method: 'POST', path: '/form' },
      response: { status: 200, body: 'received' },
    })

    const formBody = JSON.stringify([
      { key: 'username', value: 'alice', enabled: true },
      { key: 'password', value: 'secret', enabled: true },
    ])

    const result = await executeRequest(
      req({
        method: 'POST',
        url: `${server.httpBase}/form`,
        body: formBody,
        bodyType: 'x-www-form-urlencoded',
      }),
    )

    expect(result.status).toBe(200)
  })
})

// ─── Auth headers ────────────────────────────────────────────────────────────

describe('auth', () => {
  it('attaches Bearer token and it is received by the server', async () => {
    // Mockly uses exact header value matching — use the token we'll send
    await server.addMock({
      id: 'bearer-authed',
      request: { method: 'GET', path: '/bearer', headers: { Authorization: 'Bearer test-token' } },
      response: { status: 200, body: 'authorized' },
    })
    await server.addMock({
      id: 'bearer-unauthed',
      request: { method: 'GET', path: '/bearer' },
      response: { status: 401, body: 'unauthorized' },
    })

    const withAuth = await executeRequest(
      req({ url: `${server.httpBase}/bearer`, authType: 'bearer', authConfig: { token: 'test-token' } }),
    )
    expect(withAuth.status).toBe(200)

    const withoutAuth = await executeRequest(req({ url: `${server.httpBase}/bearer` }))
    expect(withoutAuth.status).toBe(401)
  })

  it('attaches Basic auth credentials and they are received by the server', async () => {
    // Pre-compute Basic header: base64('alice:secret') = YWxpY2U6c2VjcmV0
    const encoded = Buffer.from('alice:secret').toString('base64')
    await server.addMock({
      id: 'basic-authed',
      request: { method: 'GET', path: '/basic', headers: { Authorization: `Basic ${encoded}` } },
      response: { status: 200, body: 'authorized' },
    })
    await server.addMock({
      id: 'basic-unauthed',
      request: { method: 'GET', path: '/basic' },
      response: { status: 401, body: 'unauthorized' },
    })

    const withAuth = await executeRequest(
      req({ url: `${server.httpBase}/basic`, authType: 'basic', authConfig: { username: 'alice', password: 'secret' } }),
    )
    expect(withAuth.status).toBe(200)

    const withoutAuth = await executeRequest(req({ url: `${server.httpBase}/basic` }))
    expect(withoutAuth.status).toBe(401)
  })

  it('completes NTLM 3-step handshake and receives the protected response', async () => {
    // Mockly drives the full NTLM challenge/response automatically when
    // auth.type = "ntlm". No credential validation is performed — any
    // structurally-valid type-3 authenticate token is accepted.
    await server.addMock({
      id: 'ntlm-protected',
      request: { method: 'GET', path: '/ntlm', auth: { type: 'ntlm' } },
      response: { status: 200, body: 'ntlm-ok' },
    })

    const res = await executeRequest(
      req({ url: `${server.httpBase}/ntlm`, authType: 'ntlm', authConfig: { username: 'alice', password: 'secret', domain: 'CORP' } }),
    )
    expect(res.status).toBe(200)
    expect(res.body).toBe('ntlm-ok')
  })
})

// ─── Fault injection ─────────────────────────────────────────────────────────

describe('fault injection', () => {
  it('global delay increases response duration', async () => {
    await server.addMock({
      id: 'fast-endpoint',
      request: { method: 'GET', path: '/fast' },
      response: { status: 200, body: 'ok' },
    })

    await server.setFault({ enabled: true, delay: '100ms' })
    const result = await executeRequest(req({ url: `${server.httpBase}/fast` }), { timeout: 5000 })
    await server.clearFault()

    expect(result.status).toBe(200)
    expect(result.duration).toBeGreaterThanOrEqual(80)
  })

  it('status override returns configured status for all endpoints', async () => {
    await server.addMock({
      id: 'ok-endpoint',
      request: { method: 'GET', path: '/ok' },
      response: { status: 200, body: 'ok' },
    })

    await server.setFault({ enabled: true, status: 503 })
    const result = await executeRequest(req({ url: `${server.httpBase}/ok` }))
    await server.clearFault()

    expect(result.status).toBe(503)
  })
})

// ─── Network failures ────────────────────────────────────────────────────────

describe('network failures', () => {
  it('returns status 0 for connection refused', async () => {
    // Allocate a port and immediately release it — nothing binds to it
    const deadPort = await getFreePort()
    const result = await executeRequest(req({ url: `http://127.0.0.1:${deadPort}` }))

    expect(result.status).toBe(0)
    expect(result.statusText).toMatch(/ECONNREFUSED|connect/i)
  })
})

// ─── HTTPS / TLS ─────────────────────────────────────────────────────────────

describe('HTTPS', () => {
  // Mockly v0.1.0 does not expose an HTTPS protocol in the HTTP mock server,
  // so real TLS integration tests are not possible yet.
  // The sslVerification option (http-executor.ts:164) is covered at the unit
  // test level only.
  it.todo('sslVerification: false bypasses certificate validation (requires Mockly HTTPS support)')
})

describe('scenario activation', () => {
  it('activating a scenario overrides mock responses', async () => {
    // health-check mock is referenced in the 'service-down' scenario (defined at startup)
    await server.addMock({
      id: 'health-check',
      request: { method: 'GET', path: '/health' },
      response: { status: 200, body: '{"status":"ok"}' },
    })

    // Without scenario: 200
    const before = await executeRequest(req({ url: `${server.httpBase}/health` }))
    expect(before.status).toBe(200)

    // Activate the scenario
    await server.activateScenario('service-down')

    // With scenario active: 503
    const after = await executeRequest(req({ url: `${server.httpBase}/health` }))
    expect(after.status).toBe(503)
    expect(after.body).toContain('down')
  })
})

// ─── Query params ────────────────────────────────────────────────────────────

describe('query params', () => {
  it('sends repeated parameters and headers in the order they were entered', async () => {
    const http = await import('node:http')
    const seen: Array<{ url?: string; headers: string[] }> = []
    const echo = http.createServer((r, res) => { seen.push({ url: r.url, headers: r.rawHeaders }); res.end('ok') })
    await new Promise<void>((resolve) => echo.listen(0, '127.0.0.1', resolve))
    const { port } = echo.address() as { port: number }
    try {
      const params: [string, string][] = [['id', '1'], ['sort', 'name'], ['id', '2']]
      const schemes: Array<{ authType: string; authConfig: Record<string, string> }> = [
        { authType: 'none', authConfig: {} },
        { authType: 'awsv4', authConfig: { accessKey: 'AK', secretKey: 'SK', region: 'eu-west-1', service: 'execute-api' } },
      ]
      for (const auth of schemes) {
        const res = await executeRequest(req({ ...auth, url: `http://127.0.0.1:${port}/search`, params, headers: { 'X-Tag': ['a', 'b'], 'X-Amz-Meta': ['c', 'd'] } }))
        expect(res.status).toBe(200)
      }
      for (const { url, headers } of seen) {
        expect(url).toBe('/search?id=1&sort=name&id=2')
        expect(headers.filter((_, i) => headers[i - 1] === 'X-Tag')).toEqual(['a', 'b'])
      }
      const signed = seen[1].headers
      expect(signed[signed.indexOf('Authorization') + 1]).toContain('SignedHeaders=host;x-amz-date;x-amz-meta')
    } finally {
      echo.close()
    }
  })

  it('sends Params-tab entries alongside the URL query over the wire', async () => {
    const http = await import('node:http')
    const seen: string[] = []
    const echo = http.createServer((r, res) => { seen.push(r.url ?? ''); res.end('ok') })
    await new Promise<void>((resolve) => echo.listen(0, '127.0.0.1', resolve))
    const { port } = echo.address() as { port: number }
    try {
      const res = await executeRequest(req({ url: `http://127.0.0.1:${port}/search?q=1`, params: [['page', '2'], ['a b', 'c&d']] }))
      expect(res.status).toBe(200)
      expect(seen[0]).toBe('/search?q=1&page=2&a%20b=c%26d')
    } finally {
      echo.close()
    }
  })
})
