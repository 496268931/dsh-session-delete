import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve } from 'node:path'

export const name = 'session-delete'
export const inject = ['webServer', 'sessionPersistence', 'workspaceRegistry', 'sessions']

const QUEUE_FILE = '.dsh-session-delete.json'
const API_PATH = '/api/session-delete/queue'

function queuePath(persistence) {
  return resolve(persistence.root, QUEUE_FILE)
}

function sessionDirectory(root, transcript) {
  const base = resolve(root)
  const path = resolve(transcript)
  const rel = relative(base, path)
  if (rel === '' || isAbsolute(rel) || rel === '..' || rel.startsWith(`..\\`) || rel.startsWith('../')) {
    throw new Error('session transcript is outside the persistence root')
  }
  const directory = dirname(path)
  if (directory === base) throw new Error('refusing to remove the persistence root')
  return directory
}

async function readQueue(path) {
  try {
    const value = JSON.parse(await readFile(path, 'utf8'))
    return Array.isArray(value) ? value.filter(item => typeof item?.id === 'string' && typeof item?.path === 'string') : []
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
}

async function writeQueue(path, queue) {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.tmp`
  await writeFile(temporary, JSON.stringify(queue), 'utf8')
  await rename(temporary, path)
}

async function detachFromWorkspaces(registry, sessionId) {
  for (const workspace of registry.list()) await workspace.detachSession(sessionId)
}

export async function deleteQueuedSessions(ctx, queue) {
  const remaining = []
  for (const item of queue) {
    const sessions = ctx.sessions ?? ctx.get?.('sessions')
    if (sessions?.get(item.id) !== undefined) {
      remaining.push(item)
      continue
    }
    try {
      await rm(sessionDirectory(ctx.sessionPersistence.root, item.path), { recursive: true, force: true })
      await detachFromWorkspaces(ctx.workspaceRegistry, item.id)
    } catch (error) {
      ctx.logger?.warn(`session-delete: could not delete ${item.id}: ${String(error)}`)
      remaining.push(item)
    }
  }
  return remaining
}

async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 1024) throw new Error('request body too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'referrer-policy': 'no-referrer' })
  res.end(JSON.stringify(body))
}

export function apply(ctx) {
  const path = queuePath(ctx.sessionPersistence)
  let queueOperation = Promise.resolve()

  const withQueueLock = task => {
    const operation = queueOperation.then(task, task)
    queueOperation = operation.catch(() => {})
    return operation
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: API_PATH,
    handler: async (req, res) => {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method not allowed' })
      try {
        const body = await readJson(req)
        const sessionId = body?.sessionId
        if (typeof sessionId !== 'string' || sessionId.length === 0) return send(res, 400, { ok: false, error: 'invalid session id' })

        const queued = await withQueueLock(async () => {
          const session = ctx.sessions.get(sessionId)
          const header = session?.header ?? (await ctx.sessionPersistence.list()).find(item => item.id === sessionId)
          if (header === undefined) return false

          const transcript = ctx.sessionPersistence.locate(header).path
          sessionDirectory(ctx.sessionPersistence.root, transcript)
          const queue = await readQueue(path)
          if (!queue.some(item => item.id === sessionId)) queue.push({ id: sessionId, path: transcript })
          await writeQueue(path, queue)
          await ctx.workspaceRegistry.archiveSession(sessionId)
          return true
        })
        if (!queued) return send(res, 404, { ok: false, error: 'session not found' })
        send(res, 200, { ok: true })
      } catch (error) {
        ctx.logger?.warn(`session-delete: queue request failed: ${String(error)}`)
        send(res, 500, { ok: false, error: 'could not queue session deletion' })
      }
    }
  }), 'session-delete: queue route')

  ctx.effect(async () => {
    try {
      const runtime = {
        ...ctx,
        sessionPersistence: ctx.sessionPersistence,
        workspaceRegistry: ctx.workspaceRegistry,
        sessions: ctx.sessions
      }
      await withQueueLock(async () => {
        const pending = await deleteQueuedSessions(runtime, await readQueue(path))
        await writeQueue(path, pending)
      })
    } catch (error) {
      ctx.logger?.warn(`session-delete: startup cleanup failed: ${String(error)}`)
    }
  }, 'session-delete: startup cleanup')
}
