import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const scratchRoot = path.join(__dirname, '.scratch-git-local')
const userDataRoot = path.join(scratchRoot, 'user-data')
const remoteRoot = path.join(scratchRoot, 'remote.git')
const seedRoot = path.join(scratchRoot, 'seed')

vi.mock('electron', () => ({ app: { getPath: () => userDataRoot } }))
vi.mock('../../database', () => ({ queryAll: vi.fn(), queryOne: vi.fn(), run: vi.fn() }))

import {
  cloneOrPull,
  commitAndPush,
  createAndPushBranch,
  deleteCollectionFile,
  discoverAndImport,
  getCurrentBranch,
  getDiff,
  listBranches,
  switchBranch,
  testConnectivity,
} from '../git-local'
import { queryOne, run } from '../../database'

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'user.name=Postly Tests', '-c', 'user.email=tests@example.com', '-c', 'init.defaultBranch=main', ...args],
    { cwd, stdio: 'pipe' },
  ).toString('utf8')

const configureRepoUser = (repoName: string) => {
  const repoPath = path.join(userDataRoot, 'repos', repoName)
  git(repoPath, 'config', 'user.name', 'Postly Tests')
  git(repoPath, 'config', 'user.email', 'tests@example.com')
}

beforeAll(() => {
  fs.rmSync(scratchRoot, { recursive: true, force: true })
  fs.mkdirSync(scratchRoot, { recursive: true })
  fs.mkdirSync(userDataRoot, { recursive: true })
  git(scratchRoot, 'init', '--bare', remoteRoot)

  fs.mkdirSync(seedRoot, { recursive: true })
  git(seedRoot, 'init')
  fs.writeFileSync(path.join(seedRoot, 'README.md'), 'hello\n')
  fs.writeFileSync(path.join(seedRoot, 'sample.postly.json'), '{"name":"seed"}\n')
  git(seedRoot, 'add', '.')
  git(seedRoot, 'commit', '-m', 'init')
  git(seedRoot, 'push', remoteRoot, 'HEAD:main')
  git(seedRoot, 'push', remoteRoot, 'HEAD:develop')
}, 30_000)

afterAll(() => {
  fs.rmSync(scratchRoot, { recursive: true, force: true })
})

describe('git-local with a real git repository', () => {
  it('detects the default branch of a reachable repository', async () => {
    const info = await testConnectivity(remoteRoot)
    expect(info.defaultBranch).toBe('main')
  })

  it('clones, then lists branches and reports the current one', async () => {
    await cloneOrPull('it-repo', remoteRoot, 'main')
    expect(fs.existsSync(path.join(userDataRoot, 'repos', 'it-repo', 'README.md'))).toBe(true)
    expect((await listBranches('it-repo')).sort()).toEqual(['develop', 'main'])
    expect(await getCurrentBranch('it-repo')).toBe('main')
    await cloneOrPull('it-repo', remoteRoot, 'main')
  })

  it('writes, commits, and pushes a collection export', async () => {
    await cloneOrPull('push-repo', remoteRoot, 'main')
    configureRepoUser('push-repo')

    await commitAndPush(
      'push-repo',
      'collections/api.postly.json',
      '{"hello":"world"}\n',
      'Save exported collection',
      'main',
    )

    const clonePath = path.join(userDataRoot, 'repos', 'push-repo')
    expect(fs.readFileSync(path.join(clonePath, 'collections', 'api.postly.json'), 'utf8')).toContain('"hello":"world"')
    expect(git(clonePath, 'log', '-1', '--pretty=%s').trim()).toBe('Save exported collection')

    const verifyRoot = path.join(scratchRoot, 'verify-push')
    fs.rmSync(verifyRoot, { recursive: true, force: true })
    git(scratchRoot, 'clone', remoteRoot, verifyRoot)
    expect(fs.readFileSync(path.join(verifyRoot, 'collections', 'api.postly.json'), 'utf8')).toContain('"hello":"world"')
  })

  it('rejects commit paths outside the repository', async () => {
    await cloneOrPull('safe-repo', remoteRoot, 'main')
    configureRepoUser('safe-repo')
    await expect(
      commitAndPush('safe-repo', '../outside.json', '{}', 'unsafe', 'main'),
    ).rejects.toThrow('Invalid file path: must be within the repository directory')
  })

  it('returns the HEAD file content for diffs and reports when content changed', async () => {
    await cloneOrPull('diff-repo', remoteRoot, 'main')
    const diff = await getDiff('diff-repo', 'README.md', 'changed\n')
    expect(diff).toEqual({
      localContent: 'changed\n',
      remoteContent: 'hello\n',
      hasChanges: true,
    })
  })

  it('deletes a committed collection file and pushes the removal', async () => {
    await cloneOrPull('delete-repo', remoteRoot, 'main')
    configureRepoUser('delete-repo')
    await commitAndPush('delete-repo', 'remove-me.postly.json', '{"remove":true}\n', 'Add removable file', 'main')

    await deleteCollectionFile('delete-repo', 'remove-me.postly.json', 'main', 'Delete removable file')

    const clonePath = path.join(userDataRoot, 'repos', 'delete-repo')
    expect(fs.existsSync(path.join(clonePath, 'remove-me.postly.json'))).toBe(false)

    const verifyRoot = path.join(scratchRoot, 'verify-delete')
    fs.rmSync(verifyRoot, { recursive: true, force: true })
    git(scratchRoot, 'clone', remoteRoot, verifyRoot)
    expect(fs.existsSync(path.join(verifyRoot, 'remove-me.postly.json'))).toBe(false)
    expect(git(verifyRoot, 'log', '-1', '--pretty=%s').trim()).toBe('Delete removable file')
  })

  it('creates a branch, pushes it, and switches between branches', async () => {
    await cloneOrPull('branch-repo', remoteRoot, 'main')
    await createAndPushBranch('branch-repo', 'feature/new', 'develop')
    expect(await getCurrentBranch('branch-repo')).toBe('feature/new')
    expect(git(scratchRoot, `--git-dir=${remoteRoot}`, 'rev-parse', 'feature/new'))
      .toBe(git(scratchRoot, `--git-dir=${remoteRoot}`, 'rev-parse', 'develop'))

    await switchBranch('branch-repo', 'main')
    expect(await getCurrentBranch('branch-repo')).toBe('main')
    await expect(switchBranch('branch-repo', 'does-not-exist')).rejects.toThrow()
  })

  it('switches to a branch that only exists on the remote', async () => {
    await cloneOrPull('remote-branch-repo', remoteRoot, 'main')
    await switchBranch('remote-branch-repo', 'develop')
    expect(await getCurrentBranch('remote-branch-repo')).toBe('develop')
  })

  it('lets SSH URLs through simple-git’s guard (they fail on the connection, not on the environment)', async () => {
    const err = await testConnectivity('git@127.0.0.1:nobody/nothing.git').catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).not.toMatch(/not permitted|environment guard/)
  })
})

describe('discoverAndImport', () => {
  /** Rows written to a table, keyed by column. */
  const inserted = (table: string) => vi.mocked(run).mock.calls.flatMap(([sql, params]) => {
    const match = new RegExp(`INSERT INTO ${table}\\s*\\(([^)]+)\\)\\s*VALUES \\(([^)]+)\\)`).exec(sql)
    if (!match) return []
    const values = [...(params ?? [])]
    const placeholders = match[2].split(',').map((v) => v.trim())
    return [Object.fromEntries(match[1].split(',').map((c, i) => [c.trim(), placeholders[i] === '?' ? values.shift() : placeholders[i]]))]
  })

  function createRemote(name: string, files: Record<string, string>): string {
    const remote = path.join(scratchRoot, `${name}.git`)
    const seed = path.join(scratchRoot, `${name}-seed`)
    git(scratchRoot, 'init', '--bare', remote)
    fs.mkdirSync(seed)
    git(seed, 'init')
    for (const [file, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(seed, file)), { recursive: true })
      fs.writeFileSync(path.join(seed, file), content)
    }
    git(seed, 'add', '.')
    git(seed, 'commit', '-m', 'init')
    git(seed, 'push', remote, 'HEAD:main')
    return remote
  }

  beforeEach(() => {
    vi.mocked(run).mockClear()
    vi.mocked(queryOne).mockReset()
  })

  it('imports every Postly collection in the repository and skips invalid files', async () => {
    const collection = (name: string, request: string) => JSON.stringify({
      $schema: 'postly/v1',
      collections: [{ name, requests: [], folders: [{ name: 'Folder', requests: [{ name: request, method: 'POST', url: 'https://x.test' }] }] }],
    })
    const remote = createRemote('postly-files', {
      'a.postly.json': collection('Orders', 'Create order'),
      'b.postly.json': collection('Users', 'Create user'),
      'broken.postly.json': '{ not json',
      'other.postly.json': '{"$schema":"something-else"}',
    })
    const id = await discoverAndImport('postly-files', remote, 'main')

    const roots = inserted('folders').filter((f) => f.parent_id === 'NULL')
    expect(roots.map((f) => f.name).sort()).toEqual(['Orders', 'Users'])
    expect(roots.map((f) => f.id)).toContain(id)
    expect(inserted('requests').map((r) => [r.name, r.method, r.scm_path]).sort()).toEqual([
      ['Create order', 'POST', 'a.postly.json'],
      ['Create user', 'POST', 'b.postly.json'],
    ])
  })

  it('falls back to an OpenAPI file when there are no Postly files', async () => {
    const remote = createRemote('openapi-repo', {
      'docs/openapi.yaml': [
        'openapi: 3.0.0', 'info: { title: Pets, version: "1" }', 'servers: [{ url: https://pets.test }]',
        'paths:', '  /pets:', '    get: { tags: [pets], summary: List pets, responses: { "200": { description: ok } } }', '',
      ].join('\n'),
    })
    const id = await discoverAndImport('openapi-repo', remote, 'main')

    expect(inserted('folders').find((f) => f.id === id)).toMatchObject({ source: "'git'", integration_id: 'openapi-repo' })
    expect(inserted('requests')).toEqual([expect.objectContaining({ name: 'List pets', method: 'GET', scm_path: 'docs/openapi.yaml' })])
  })

  it('updates the chosen collection instead of creating another one', async () => {
    const remote = createRemote('existing', { 'a.postly.json': '{"$schema":"postly/v1","collections":[{"name":"Orders","requests":[{"name":"Ping"}]}]}' })
    vi.mocked(queryOne).mockReturnValue({ id: 'col-1' })
    expect(await discoverAndImport('existing', remote, 'main', { collectionId: 'col-1' })).toBe('col-1')
    expect(inserted('folders')).toEqual([])
    expect(inserted('requests')).toEqual([expect.objectContaining({ name: 'Ping', folder_id: 'col-1' })])
  })
})
