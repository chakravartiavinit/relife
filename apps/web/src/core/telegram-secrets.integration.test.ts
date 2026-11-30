import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Opt-in (RELIFE_MULTI_INTEGRATION=1, RELIFE_MOCK=1): the Telegram link refuses groups (SECRETS-1), and saved connector keys are
 * bound to their row, with old unbound rows saved again bound on first use (SECRETS-7). Adds a member and removes them again.
 *
 * set -a; . ./.env; set +a
 * RELIFE_MOCK=1 RELIFE_MULTI_INTEGRATION=1 tsx --test src/core/telegram-secrets.integration.test.ts
 */
const enabled = process.env.RELIFE_MULTI_INTEGRATION === '1'
after(async () => { if (enabled) await (await import('@/db')).sql.end() })

test('a group is never linked, and a group already linked stops counting', { skip: !enabled }, async (t) => {
  assert.equal(process.env.RELIFE_MOCK, '1', 'integration tests require RELIFE_MOCK=1')
  process.env.RELIFE_DATA_DIR = mkdtempSync(join(tmpdir(), 'relife-tgsec-'))
  process.env.RELIFE_SECRET_KEY = randomBytes(32).toString('base64')
  delete process.env.RELIFE_DEMO
  const { sql, databaseUrl } = await import('@/db')
  assert.ok(new URL(databaseUrl).pathname.endsWith('_mock'), 'must run on the _mock database')
  const { clearUserCache } = await import('./user')
  const { clearUsersCache, ownerUser } = await import('./multi-user')
  const { createLinkCode, redeemLinkCode, userForChat } = await import('./telegram-link')
  const { chatIdOf } = await import('./notify')
  const { connect } = await import('./secrets')

  const group = '-1001234567890'
  const [B] = await sql`insert into users (name, role, timezone, base_currency, profile) values ('Gia', 'member', 'Asia/Kolkata', 'INR', ${JSON.stringify({ telegram: { chatId: group, linkedAt: new Date().toISOString() } })}::jsonb) returning *`
  t.after(async () => { await sql`delete from users where id = ${B.id}`; clearUserCache(); clearUsersCache() })
  clearUserCache(); clearUsersCache()

  // Linked before the fix: the bot no longer finds anyone for it, and notifications no longer go to it.
  assert.equal(await userForChat(group), null)
  assert.equal(chatIdOf({ id: B.id, role: 'member', profile: { telegram: { chatId: group } } } as never), undefined)

  // A valid code typed in a group is refused and stays usable in the private chat.
  const { code } = await createLinkCode({ id: B.id })
  assert.deepEqual(await redeemLinkCode(code, '-1009876543210'), { ok: false, reason: 'not_private' })
  const ok = await redeemLinkCode(code, '4242424242')
  assert.ok(ok.ok)
  assert.equal((await userForChat('4242424242'))?.id, B.id)

  // The owner cannot type a group id as their chat.
  const owner = await ownerUser()
  assert.ok(owner, 'seed the mock database first: npm run mock:seed')
  const r = await connect(owner.id, 'telegram', { TELEGRAM_ALLOWED_CHAT_ID: group })
  assert.deepEqual(r.ok ? null : r.error.includes('positive number'), true)
})

test('saved keys are bound to their row; an unbound row is saved again bound on first use', { skip: !enabled }, async (t) => {
  assert.equal(process.env.RELIFE_MOCK, '1', 'integration tests require RELIFE_MOCK=1')
  process.env.RELIFE_DATA_DIR = mkdtempSync(join(tmpdir(), 'relife-bind-'))
  process.env.RELIFE_SECRET_KEY = randomBytes(32).toString('base64')
  delete process.env.RELIFE_DEMO
  const { sql } = await import('@/db')
  const { clearUserCache } = await import('./user')
  const { clearUsersCache } = await import('./multi-user')
  const { applySecrets, decrypt, decryptRow, encrypt, rowAad } = await import('./secrets')
  const { env } = await import('./env')
  const { runAs } = await import('./context')

  const [B] = await sql`insert into users (name, role, timezone, base_currency, profile) values ('Hal', 'member', 'Asia/Kolkata', 'INR', '{}'::jsonb) returning *`
  const [C] = await sql`insert into users (name, role, timezone, base_currency, profile) values ('Ivy', 'member', 'Asia/Kolkata', 'INR', '{}'::jsonb) returning *`
  t.after(async () => { await sql`delete from users where id in (${B.id}, ${C.id})`; clearUserCache(); clearUsersCache() })
  const values = { BINANCE_API_KEY: 'hal-key', BINANCE_API_SECRET: 'hal-secret' }

  // Saved before keys were bound: still read, then saved again bound, with updated_at left alone.
  const [row] = await sql`insert into connections (user_id, connector_id, secrets_encrypted) values (${B.id}, 'binance', ${encrypt(values)}) returning id, updated_at`
  await applySecrets(B.id)
  assert.equal(runAs({ ...B, id: B.id } as never, () => env('BINANCE_API_KEY')), 'hal-key')
  const [after] = await sql`select secrets_encrypted, updated_at from connections where id = ${row.id}`
  assert.deepEqual(decryptRow({ userId: B.id, connectorId: 'binance', secretsEncrypted: after.secrets_encrypted }), { values, legacy: false })
  assert.throws(() => decrypt(after.secrets_encrypted))
  assert.deepEqual(after.updated_at, row.updated_at)

  // A bound blob copied into someone else's row reads as not saved.
  await sql`insert into connections (user_id, connector_id, secrets_encrypted) values (${C.id}, 'binance', ${after.secrets_encrypted})`
  await applySecrets(C.id)
  assert.equal(runAs({ ...C, id: C.id } as never, () => env('BINANCE_API_KEY')), undefined)
  assert.equal(rowAad({ userId: B.id, connectorId: 'binance' }), `${B.id}:binance`)
})
