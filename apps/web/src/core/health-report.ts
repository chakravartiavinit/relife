import { eq, sql } from 'drizzle-orm'
import { db, schema } from '@/db'
import { localAiStatus } from '@/ai/local'
import { authenticate } from './auth/request'
import { tokenOf } from './auth/trust'

// The answer behind GET /api/health (the route only marks it dynamic, which needs a request scope tests do not have).
// Local status probe: database, worker heartbeat and, for a signed-in `full` device, that person's connector sync state.
// The gate only checks that the request looks local, which a LAN client can fake, so it never lists anyone's connectors.
export async function healthReport(req: Request) {
  try {
    await db.execute(sql`select 1`)
  } catch (e) {
    return Response.json({ db: false, error: String(e instanceof Error ? e.message : e) }, { status: 503 })
  }
  const beats = await db.select().from(schema.heartbeats)
  const worker = beats.find((b) => b.name === 'worker')
  // Only a request that carries a token is looked up: an anonymous probe (the Docker healthcheck, every 15 s) must not
  // create the owner or load keys, and no auth trouble may fail the probe.
  const a = tokenOf(req.headers) ? await authenticate(req, 'full').catch(() => null) : null
  const conns = a?.ok ? await db.select({
    connector: schema.connections.connectorId, status: schema.connections.status,
    lastSyncAt: schema.connections.lastSyncAt, failures: schema.connections.failures, lastError: schema.connections.lastError,
  }).from(schema.connections).where(eq(schema.connections.userId, a.user.id)) : undefined
  // Only when the default model is the local one: the answer says whether the Compose `ai` profile is up.
  const local = await localAiStatus()
  const localAi = local.state !== 'not-local' ? { state: local.state, model: local.model, ...(local.message ? { message: local.message } : {}) } : undefined
  return Response.json({
    db: true,
    ...(localAi ? { localAi } : {}),
    workerHeartbeatAgeSec: worker ? Math.round((Date.now() - worker.at.getTime()) / 1000) : null,
    ...(conns ? { connectors: conns } : {}),
  })
}
