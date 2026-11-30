import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { and, eq, gt, sql } from 'drizzle-orm'

const enabled = process.env.RELIFE_RUN_INTEGRATION === '1'
after(async () => { if (enabled) await (await import('@/db')).sql.end() })

function assertLocalMockBase() {
  assert.equal(process.env.RELIFE_MOCK, '1', 'run integration requires RELIFE_MOCK=1')
  const raw = process.env.DATABASE_URL
  assert.ok(raw, 'run integration requires DATABASE_URL')
  const url = new URL(raw)
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(url.hostname), 'run integration requires a loopback database host')
  assert.equal(url.port, '5442', 'run integration requires local Docker PostgreSQL')
  assert.ok(url.pathname.length > 1 && !url.pathname.endsWith('_mock'), 'run integration requires the local mock base URL')
}

test('generate wrapper logs safe metadata only with MockLanguageModelV3', { skip: !enabled }, async () => {
  assertLocalMockBase()
  const { db, databaseUrl, schema } = await import('@/db')
  assert.ok(new URL(databaseUrl).pathname.endsWith('_mock'))
  const { generate } = await import('./run')
  const { MockLanguageModelV3 } = await import('ai/test')
  const label = `integration.run.${crypto.randomUUID()}`
  const promptSecret = 'DO-NOT-PERSIST-THIS-PROMPT'
  const errorSecret = 'DO-NOT-PERSIST-THIS-ERROR'
  try {
    const successModel = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'DO-NOT-PERSIST-THIS-RESPONSE' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: { inputTokens: { total: 3, noCache: 3, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 4, text: 4, reasoning: undefined } },
        warnings: [],
      }),
    })
    await generate('chat', label, { model: successModel, prompt: promptSecret, maxRetries: 0 })

    const errorModel = new MockLanguageModelV3({
      doGenerate: async () => { throw new Error(errorSecret) },
    })
    await assert.rejects(() => generate('chat', label, { model: errorModel, prompt: promptSecret, maxRetries: 0 }))

    const rows = await db.select().from(schema.llmRuns).where(eq(schema.llmRuns.task, label))
    assert.equal(rows.length, 2)
    const ok = rows.find((row) => row.ok)
    const failed = rows.find((row) => !row.ok)
    assert.ok(ok && failed)
    assert.equal(ok.inputTokens, 3)
    assert.equal(ok.outputTokens, 4)
    assert.deepEqual(ok.response, { finishReason: 'stop' })
    assert.equal(ok.request, null)
    assert.equal(ok.error, null)
    assert.equal(failed.request, null)
    assert.equal(failed.error, 'unknown')
    assert.equal(failed.response, null)
    const persisted = JSON.stringify(rows)
    assert.ok(!persisted.includes(promptSecret))
    assert.ok(!persisted.includes(errorSecret))
    assert.ok(!persisted.includes('DO-NOT-PERSIST-THIS-RESPONSE'))
  } finally {
    await db.delete(schema.llmRuns).where(eq(schema.llmRuns.task, label))
  }
})

const okReply = (seen: { prompt?: unknown; system?: unknown }) => async (o: { prompt: unknown }) => {
  seen.prompt = JSON.stringify(o.prompt)
  return {
    content: [{ type: 'text' as const, text: 'ok' }],
    finishReason: { unified: 'stop' as const, raw: undefined },
    usage: { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } },
    warnings: [],
  }
}

test('generate masks what any call site sends, even one that forgot (SECRETS-3)', { skip: !enabled }, async () => {
  assertLocalMockBase()
  const { db, schema } = await import('@/db')
  const { generate } = await import('./run')
  const { MockLanguageModelV3 } = await import('ai/test')
  const label = `integration.mask.${crypto.randomUUID()}`
  const seen: { prompt?: unknown } = {}
  try {
    const model = new MockLanguageModelV3({ doGenerate: okReply(seen) as never })
    await generate('chat', label, { model, system: 'About me: card 4111 1111 1111 1111', prompt: 'call +91 98765 43210, account AC123456789012', maxRetries: 0 })
    const sent = String(seen.prompt)
    for (const secret of ['4111 1111 1111 1111', '98765 43210', 'AC123456789012']) assert.ok(!sent.includes(secret), `${secret} reached the model`)
    for (const kept of ['XXXX1111', 'XXXX3210', 'ACXXXX9012']) assert.ok(sent.includes(kept), `${kept} missing`)
  } finally {
    await db.delete(schema.llmRuns).where(eq(schema.llmRuns.task, label))
  }
})

test('a person over the daily cap is refused before the model is called (SECRETS-4)', { skip: !enabled }, async () => {
  assertLocalMockBase()
  const { db, schema } = await import('@/db')
  const { generate, AI_CAP_MESSAGE } = await import('./run')
  const { getUser } = await import('@/core/user')
  const { MockLanguageModelV3 } = await import('ai/test')
  const user = await getUser()
  const label = `integration.cap.${crypto.randomUUID()}`
  const before = process.env.LLM_DAILY_CALLS
  let called = 0
  const model = new MockLanguageModelV3({ doGenerate: (async (o: { prompt: unknown }) => { called++; return okReply({})(o) }) as never })
  try {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.llmRuns).where(and(eq(schema.llmRuns.userId, user.id), gt(schema.llmRuns.createdAt, new Date(Date.now() - 86_400_000))))
    // Fill the person's last 24 hours up to the cap, whatever they have already, then one more call.
    process.env.LLM_DAILY_CALLS = String(n + 2)
    await generate('chat', label, { model, prompt: 'one', maxRetries: 0 })
    await generate('chat', label, { model, prompt: 'two', maxRetries: 0 })
    await assert.rejects(() => generate('chat', label, { model, prompt: 'three', maxRetries: 0 }), (e: Error) => e.message === AI_CAP_MESSAGE)
    assert.equal(called, 2)
    process.env.LLM_DAILY_CALLS = '0' // no limit
    await generate('chat', label, { model, prompt: 'four', maxRetries: 0 })
    assert.equal(called, 3)
  } finally {
    if (before === undefined) delete process.env.LLM_DAILY_CALLS; else process.env.LLM_DAILY_CALLS = before
    await db.delete(schema.llmRuns).where(eq(schema.llmRuns.task, label))
  }
})
