/** GitLab repository calls over real HTTP against Mockly. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../../database', () => ({ queryOne: vi.fn(), run: vi.fn() }))

import { commitFile, createBranch, getFileContent, getFileSha, listBranches } from '../gitlab'
import { ensureMocklyServer, type MocklyServer } from './helpers/mockly-driver'

const TOKEN = 'glpat-test'
const repo = '/api/v4/projects/42/repository'
const json = { 'Content-Type': 'application/json' }
let server: MocklyServer

beforeAll(async () => { server = await ensureMocklyServer() })
afterAll(() => server?.stop())
beforeEach(() => server.reset())

/** Only answers requests that carry the token. */
const mock = (id: string, method: string, path: string, body: unknown, contentType = json) => server.addMock({
  id,
  request: { method, path, headers: { 'PRIVATE-TOKEN': TOKEN } },
  response: { status: 200, headers: contentType, body: typeof body === 'string' ? body : JSON.stringify(body) },
})
const sentBody = async (id: string) => JSON.parse((await server.waitForCalls(id, 1)).calls[0].body ?? '') as unknown

describe('GitLab repository API', () => {
  it('lists and creates branches', async () => {
    await mock('list', 'GET', `${repo}/branches`, [{ name: 'main' }, { name: 'feature/x' }])
    await mock('create', 'POST', `${repo}/branches`, {})
    // a trailing slash on the configured URL must not end up in the path
    expect(await listBranches(TOKEN, `${server.httpBase}/`, '42')).toEqual(['main', 'feature/x'])
    await createBranch(TOKEN, server.httpBase, '42', 'feature/y', 'main')
    expect(await sentBody('create')).toEqual({ branch: 'feature/y', ref: 'main' })
  })

  it('reads a file and commits a change on top of the version it read', async () => {
    await mock('sha', 'GET', `${repo}/files/openapi.yaml`, { last_commit_id: 'abc123' })
    await mock('raw', 'GET', `${repo}/files/openapi.yaml/raw`, 'openapi: 3.0.0\n', { 'Content-Type': 'text/plain' })
    await mock('commit', 'PUT', `${repo}/files/openapi.yaml`, {})

    expect(await getFileContent(TOKEN, server.httpBase, '42', 'openapi.yaml', 'main')).toBe('openapi: 3.0.0\n')
    const sha = await getFileSha(TOKEN, server.httpBase, '42', 'openapi.yaml', 'main')
    await commitFile(TOKEN, server.httpBase, '42', 'openapi.yaml', 'new', sha, 'Update spec', 'main')
    expect(await sentBody('commit')).toEqual({ branch: 'main', content: 'new', commit_message: 'Update spec', last_commit_id: 'abc123' })
  })

  it('returns JSON files as text', async () => {
    await mock('raw', 'GET', `${repo}/files/openapi.json/raw`, { openapi: '3.0.0' })
    expect(await getFileContent(TOKEN, server.httpBase, '42', 'openapi.json', 'main')).toBe('{"openapi":"3.0.0"}')
  })

  it('fails when the token is rejected', async () => {
    await mock('list', 'GET', `${repo}/branches`, [])
    await expect(listBranches('wrong', server.httpBase, '42')).rejects.toThrow()
  })
})
