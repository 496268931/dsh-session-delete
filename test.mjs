import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'
import { apply, deleteQueuedSessions } from './index.js'

const root = await mkdtemp(join(tmpdir(), 'dsh-session-delete-'))
const transcript = join(root, '--workspace--', 'session-1', 'session.jsonl.zstd')
await mkdir(join(root, '--workspace--', 'session-1'), { recursive: true })
await writeFile(transcript, 'test')

try {
  const header = { id: 'session-1', cwd: 'workspace' }
  let archived = false
  let detached = false
  let route
  const sessions = { get: () => ({ header }) }
  const persistence = { root, list: async () => [header], locate: () => ({ path: transcript }) }
  const registry = {
    archiveSession: async () => { archived = true },
    list: () => [{ detachSession: async () => { detached = true } }]
  }
  const ctx = {
    sessions,
    sessionPersistence: persistence,
    workspaceRegistry: registry,
    webServer: { register: value => { route = value; return () => {} } },
    get: key => ({ sessions, sessionPersistence: persistence, workspaceRegistry: registry }[key]),
    effect: callback => callback(),
    logger: { warn: () => {} }
  }

  await apply(ctx)
  const req = Readable.from([Buffer.from(JSON.stringify({ sessionId: 'session-1' }))])
  req.method = 'POST'
  let status = 0
  let body = ''
  await route.handler(req, { writeHead: value => { status = value }, end: value => { body = value } })

  assert.equal(status, 200)
  assert.deepEqual(JSON.parse(body), { ok: true })
  assert.equal(archived, true)
  const queue = JSON.parse(await readFile(join(root, '.dsh-session-delete.json'), 'utf8'))
  const remaining = await deleteQueuedSessions({
    sessionPersistence: persistence,
    sessions: { get: () => undefined },
    workspaceRegistry: registry,
    logger: { warn: () => {} }
  }, queue)

  assert.deepEqual(remaining, [])
  assert.equal(detached, true)
  assert.equal(existsSync(transcript), false)
} finally {
  await rm(root, { recursive: true, force: true })
}
