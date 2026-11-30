import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createECDH, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

// The real VAPID key file and the real web-push transport, with nothing mocked: the keys go to a temporary data folder, and
// the transport talks to a local https server standing in for a push service (a self-signed certificate made by openssl).
// '@/db' only connects on its first query, so a placeholder URL is enough to import src/core/push.ts here.
process.env.DATABASE_URL ??= 'postgres://relife:relife@127.0.0.1:1/relife'
delete process.env.RELIFE_VAPID_PUBLIC_KEY
delete process.env.RELIFE_VAPID_PRIVATE_KEY

const dir = mkdtempSync(join(tmpdir(), 'relife-push-'))
process.env.RELIFE_DATA_DIR = dir
const tlsWas = process.env.NODE_TLS_REJECT_UNAUTHORIZED
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'

let push: typeof import('./push')
test.before(async () => { push = await import('./push') })
test.after(() => {
  rmSync(dir, { recursive: true, force: true })
  if (tlsWas === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED
  else process.env.NODE_TLS_REJECT_UNAUTHORIZED = tlsWas
})

test('vapidKeys makes a P-256 key pair on first use, keeps it in data/vapid.json (0600) and gives the same pair again', () => {
  const k = push.vapidKeys()
  assert.equal(Buffer.from(k.publicKey, 'base64url').length, 65, 'an uncompressed P-256 point')
  assert.equal(Buffer.from(k.privateKey, 'base64url').length, 32)
  const file = join(dir, 'vapid.json')
  assert.ok(existsSync(file))
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), k)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.deepEqual(push.vapidKeys(), k)
})

test('the transport sends an encrypted, VAPID-signed message: a 201 resolves, a 410 rejects with its status, a 500 too', async () => {
  const cert = join(dir, 'c.pem'), key = join(dir, 'k.pem')
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=127.0.0.1'], { stdio: 'ignore' })
  const seen: { path: string; headers: Record<string, string | string[] | undefined>; bytes: number }[] = []
  const server = createServer({ cert: readFileSync(cert), key: readFileSync(key) }, (req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      seen.push({ path: req.url ?? '', headers: req.headers, bytes: Buffer.concat(chunks).length })
      res.statusCode = req.url?.endsWith('/gone') ? 410 : req.url?.endsWith('/busy') ? 500 : 201
      res.end(res.statusCode === 201 ? '' : 'no')
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const publicOnly = push.pushNet.lookup
  push.pushNet.lookup = undefined // the stand-in push service is on loopback; the next test puts the guard back
  try {
    const base = `https://127.0.0.1:${(server.address() as AddressInfo).port}`
    const ecdh = createECDH('prime256v1'); ecdh.generateKeys()
    const sub = (path: string) => ({ endpoint: `${base}${path}`, p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') }) as never

    await push.webPushTransport(sub('/ok'), JSON.stringify({ title: 'Vitamin D' }), { ttl: 3600, urgency: 'high' })
    const h = seen[0].headers
    assert.equal(h.ttl, '3600')
    assert.equal(h.urgency, 'high')
    assert.match(String(h.authorization), /^vapid /)
    assert.equal(h['content-encoding'], 'aes128gcm')
    assert.ok(seen[0].bytes > 30, 'the body is the encrypted payload')

    await assert.rejects(push.webPushTransport(sub('/gone'), '{}', { ttl: 60, urgency: 'normal' }), (e: { statusCode?: number }) => e.statusCode === 410)
    await assert.rejects(push.webPushTransport(sub('/busy'), '{}', { ttl: 60, urgency: 'normal' }), (e: { statusCode?: number }) => e.statusCode === 500)
  } finally {
    push.pushNet.lookup = publicOnly
    await new Promise((r) => server.close(r))
  }
})

test('INPUT-3: a subscription may only point at a public https host; the real push services pass', () => {
  const keys = { p256dh: 'x'.repeat(20), auth: 'y'.repeat(12) }
  const ok = (endpoint: string) => push.SubscriptionInput.safeParse({ endpoint, keys }).success
  for (const e of ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://web.push.apple.com/QAbc', 'https://wns2-par02p.notify.windows.com/w/?token=abc', 'https://8.8.8.8/x']) assert.ok(ok(e), e)
  for (const e of ['https://localhost./', 'https://metadata./', 'https://127.0.0.1./', 'https://x.internal./', 'https://127.0.0.1:8765/', 'https://192.168.1.1/cgi-bin/x', 'https://[::1]:5442/', 'https://[::ffff:10.0.0.1]/', 'https://localhost/', 'https://metadata/', 'https://box.local/', 'https://x.internal/',
    'https://100.101.102.103/', 'https://u:p@fcm.googleapis.com/', 'http://fcm.googleapis.com/x']) assert.ok(!ok(e), e)
})

test('INPUT-3: the transport refuses a loopback endpoint even when a row was saved before the check', async () => {
  const sub = { endpoint: 'https://127.0.0.1:1/x', p256dh: 'x', auth: 'y' } as never
  await assert.rejects(push.webPushTransport(sub, '{}', { ttl: 60, urgency: 'normal' }), /not a public https host/)
  await assert.rejects(push.webPushTransport(sub, '{}', { ttl: 60, urgency: 'normal' }), push.PushEndpointRefused)
})

test('INPUT-3: a name that resolves to a local address at send time is refused without connecting', async () => {
  const { makePublicLookup } = await import('./safe-fetch')
  const was = push.pushNet.lookup
  const ecdh = createECDH('prime256v1'); ecdh.generateKeys()
  const sub = { endpoint: 'https://rebind.example.com/x', p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } as never
  try {
    assert.ok(push.isPublicPushEndpoint('https://rebind.example.com/x'), 'a name passes the save-time check')
    for (const address of ['127.0.0.1', '10.0.0.7', '::1', '100.101.102.103']) {
      push.pushNet.lookup = makePublicLookup(async () => [{ address, family: address.includes(':') ? 6 : 4 }])
      await assert.rejects(push.webPushTransport(sub, '{}', { ttl: 60, urgency: 'normal' }), (e) => e instanceof push.PushEndpointRefused && /local address/.test(e.message), address)
    }
  } finally { push.pushNet.lookup = was }
})
