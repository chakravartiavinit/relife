import { and, eq, getTableColumns, lte, sql } from 'drizzle-orm'
import { db, isMock, schema } from '@/db'
import { connectors } from '@/connectors'
import { emitRawMany } from '@/core/ingest'
import { getUser, type User } from '@/core/user'
import type { Connector, RawEvent } from '@/core/types'
import { env } from '@/core/env'
import { connectorUnavailable } from '@/core/platform'

// Safe to import from the web app: no timers start here.

export function missingEnv(c: Connector) {
  return c.env.filter((k) => !env(k))
}

/**
 * Run one connected connector now: fetch → raw_events. Never throws. Parsing is the `parse` job's, so an event
 * is never parsed twice at once. Call it through the `sync:<id>` job (src/jobs), which keeps one run at a time.
 */
export async function runConnector(connectorId: string): Promise<{ ok: boolean; events: number; error?: string }> {
  const c = connectors.find((x) => x.id === connectorId)
  if (!c) return { ok: false, events: 0, error: `Unknown connector "${connectorId}"` }
  // Shopping apps can't run in Docker: say so, and leave the connection alone (not a failure to count).
  const user = await getUser()
  const unavailable = connectorUnavailable(c, process.env, user.role !== 'owner')
  if (unavailable) return { ok: false, events: 0, error: unavailable }
  const missing = missingEnv(c)
  if (missing.length) return { ok: false, events: 0, error: `Missing env: ${missing.join(', ')}` }

  const [conn] = await db.select().from(schema.connections)
    .where(and(eq(schema.connections.userId, user.id), eq(schema.connections.connectorId, c.id)))
  if (!conn?.enabled) return { ok: false, events: 0, error: `${c.name} isn’t connected` }
  // Not signed in yet: wait quietly, like a missing key, instead of piling up failures.
  if (c.oauth && !(await (await import('@/core/oauth')).canAuthorize(user, c))) return { ok: false, events: 0, error: `Sign in with ${c.name} to finish connecting` }

  const [run] = await db.insert(schema.syncRuns).values({ userId: user.id, connectorId: c.id }).returning()
  let cursor = conn.cursor
  let events = 0
  // Raw events are written in batches of 250 (one statement each) rather than one by one.
  const buffer: RawEvent[] = []
  const flush = async () => { events += await emitRawMany(user.id, buffer.splice(0)) }
  try {
    await c.sync({
      user,
      cursor,
      setCursor: (next) => { cursor = next },
      emit: async (e) => { buffer.push(e); if (buffer.length >= 250) await flush() },
      log: (msg) => console.log(`[${c.id}] ${msg}`),
    })
    await flush()
    await db.update(schema.connections)
      .set({ cursor: cursor ?? null, lastSyncAt: new Date(), status: 'ok', failures: 0, lastError: null })
      .where(eq(schema.connections.id, conn.id))
    await db.update(schema.syncRuns).set({ finishedAt: new Date(), ok: true, eventsCount: events }).where(eq(schema.syncRuns.id, run.id))
    return { ok: true, events }
  } catch (err) {
    await flush().catch(() => {}) // keep what was read before the failure; the next run skips it
    const raw = String(err instanceof Error ? err.message : err)
    // Chrome closing under a browser sync (the app restarting or reloading) is not the app's fault.
    const error = (/Target page, context or browser has been closed/i.test(raw) ? 'The sync was cut short because ReLife restarted or Chrome closed. It runs again on the next sync.' : raw).slice(0, 1000)
    // Keep the cursor from before the failed run so nothing is skipped on retry.
    await db.update(schema.connections)
      .set({ lastSyncAt: new Date(), status: 'error', failures: conn.failures + 1, lastError: error })
      .where(eq(schema.connections.id, conn.id))
    await db.update(schema.syncRuns).set({ finishedAt: new Date(), ok: false, error, eventsCount: events }).where(eq(schema.syncRuns.id, run.id))
    return { ok: false, events, error }
  }
}

/**
 * The last `perConnector` runs of every connector. Ranked per connector, so one that syncs every minute (the
 * iCloud inbox) can't push the hourly and daily ones out of a shared "latest N" list.
 */
export async function recentSyncRuns(perConnector = 4, userId?: string) {
  const r = schema.syncRuns
  const ranked = db.select({ ...getTableColumns(r), n: sql<number>`row_number() over (partition by ${r.connectorId} order by ${r.startedAt} desc)::int`.as('n') })
    .from(r).where(userId ? eq(r.userId, userId) : undefined).as('ranked')
  return db.select().from(ranked).where(lte(ranked.n, perConnector)).orderBy(ranked.connectorId, ranked.n)
}

/** Status of every connector for the Connections page. */
export async function connectorStatus(who?: User) {
  const user = who ?? await getUser()
  const rows = await db.select().from(schema.connections).where(eq(schema.connections.userId, user.id))
  return connectors.map((c) => ({
    id: c.id,
    name: c.name,
    category: c.category,
    description: c.description,
    provides: c.provides,
    env: c.env,
    everyMinutes: c.everyMinutes,
    login: c.login,
    unavailable: connectorUnavailable(c, process.env, user.role !== 'owner'),
    oauth: c.oauth,
    // Mock mode shows seeded connection states (connected, failing) instead of "key missing".
    missingEnv: isMock ? [] : missingEnv(c),
    fields: c.fields,
    connection: rows.find((r) => r.connectorId === c.id) ?? null,
  }))
}
