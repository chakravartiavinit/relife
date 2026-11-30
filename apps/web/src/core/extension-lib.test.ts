import { test } from 'node:test'
import assert from 'node:assert/strict'

// extension/lib.js is a plain browser script shared by the extension's worker, popup and options page. It hangs its
// helpers off `self`, so give Node one before loading it.
;(globalThis as { self?: unknown }).self = globalThis
const RL = require('../../../extension/lib.js') as {
  keyOf: (url: string) => string | null
  under: (a: string, k: string) => boolean
  domainOf: (url: string) => string | null
  hm: (sec: number) => string
  num: (v: number | null) => string
  esc: (t: string) => string
  progressOf: (done: unknown, total: unknown) => { done: number; total: number } | null
  rejects: (status: number) => boolean
  serverOf: (text: string) => string | null
  connect: (server: string, token: string) => Promise<{ ok: boolean; status: number; moved?: boolean; error?: string }>
}

test('keyOf: a YouTube playlist, else the site and the first two parts of the path', () => {
  assert.equal(RL.keyOf('https://www.youtube.com/watch?v=abc&list=PL123'), 'youtube.com/list/PL123')
  assert.equal(RL.keyOf('https://app.100xdevs.com/new-courses/13/lesson/4?x=1'), 'app.100xdevs.com/new-courses/13')
  assert.equal(RL.keyOf('not a url'), null)
})

test('under: a page under an item, but not a sibling that shares a prefix', () => {
  assert.ok(RL.under('site/course/13/lesson', 'site/course/13'))
  assert.ok(RL.under('site/course/13', 'site/course/13'))
  assert.ok(!RL.under('site/course/130', 'site/course/13'))
  assert.ok(!RL.under('site/course/1', 'site/course/13'))
})

test('domainOf drops www and ignores non-web pages', () => {
  assert.equal(RL.domainOf('https://www.example.com/a'), 'example.com')
  assert.equal(RL.domainOf('chrome://extensions'), null)
})

test('formatters: hm, num and esc', () => {
  assert.equal(RL.hm(0), '0m')
  assert.equal(RL.hm(20), '<1m')
  assert.equal(RL.hm(45 * 60), '45m')
  assert.equal(RL.hm(125 * 60), '2h 05m')
  assert.equal(RL.num(1234.5), '1,235')
  assert.equal(RL.num(2.5), '2.5')
  assert.equal(RL.num(null), '–')
  assert.equal(RL.esc('<b a="x">\'&'), '&lt;b a=&quot;x&quot;&gt;&#39;&amp;')
})

test('progressOf keeps a lesson count and drops fractional players and loaders', () => {
  assert.deepEqual(RL.progressOf(7, 42), { done: 7, total: 42 })
  assert.equal(RL.progressOf(0.4658385093167702, 1), null)
  assert.equal(RL.progressOf(1, 1), null)
  assert.equal(RL.progressOf(43, 42), null)
  assert.equal(RL.progressOf(undefined, 42), null)
})

test('progressOf refuses a count too big for the server to store', () => {
  assert.deepEqual(RL.progressOf(0, 100_000), { done: 0, total: 100_000 })
  assert.equal(RL.progressOf(0, 99_999_999_999), null)
  assert.equal(RL.progressOf(5, 100_001), null)
})

test('rejects: only a batch the server will never read is dropped; every failure that can pass is kept and retried', () => {
  for (const status of [400, 413, 422]) assert.equal(RL.rejects(status), true, String(status))
  // 421 is a Host not yet in RELIFE_ALLOWED_HOSTS and 404/405 a misrouted proxy: config problems that get fixed.
  for (const status of [200, 401, 403, 404, 405, 408, 409, 421, 429, 500, 502, 503, 0]) assert.equal(RL.rejects(status), false, String(status))
})

test('serverOf: https unless the host is this computer or a private network; http only when typed', () => {
  assert.equal(RL.serverOf(''), 'http://127.0.0.1:3030')
  assert.equal(RL.serverOf('relife.example.com'), 'https://relife.example.com')
  assert.equal(RL.serverOf('mymac.tail1234.ts.net'), 'https://mymac.tail1234.ts.net')
  assert.equal(RL.serverOf('127.0.0.1:3030'), 'http://127.0.0.1:3030')
  assert.equal(RL.serverOf('localhost:3030/'), 'http://localhost:3030')
  assert.equal(RL.serverOf('192.168.1.5:3030'), 'http://192.168.1.5:3030')
  assert.equal(RL.serverOf('10.0.0.2'), 'http://10.0.0.2')
  assert.equal(RL.serverOf('100.101.102.103:3030'), 'http://100.101.102.103:3030')
  assert.equal(RL.serverOf('mac.local:3030'), 'http://mac.local:3030')
  assert.equal(RL.serverOf('172.32.0.1'), 'https://172.32.0.1')
  assert.equal(RL.serverOf('192.168.1.5.example.com'), 'https://192.168.1.5.example.com')
  assert.equal(RL.serverOf('http://relife.example.com'), 'http://relife.example.com')
  // IPv6 literals, home-network suffixes and single-word names are private too.
  assert.equal(RL.serverOf('[::1]:3030'), 'http://[::1]:3030')
  assert.equal(RL.serverOf('[fd00::5]:3030'), 'http://[fd00::5]:3030')
  assert.equal(RL.serverOf('[fd7a:115c:a1e0::1]'), 'http://[fd7a:115c:a1e0::1]')
  assert.equal(RL.serverOf('[fe80::1]:3030'), 'http://[fe80::1]:3030')
  assert.equal(RL.serverOf('[2001:db8::1]:3030'), 'https://[2001:db8::1]:3030')
  assert.equal(RL.serverOf('[fec0::1]'), 'https://[fec0::1]')
  assert.equal(RL.serverOf('nas:3030'), 'http://nas:3030')
  assert.equal(RL.serverOf('relife.lan'), 'http://relife.lan')
  assert.equal(RL.serverOf('relife.home.arpa:3030'), 'http://relife.home.arpa:3030')
  assert.equal(RL.serverOf('relife.internal'), 'http://relife.internal')
  assert.equal(RL.serverOf('lan.example.com'), 'https://lan.example.com')
  assert.equal(RL.serverOf('example.com.internal.evil.com'), 'https://example.com.internal.evil.com')
  assert.equal(RL.serverOf('HTTPS://Relife.Example.com/x?y#z'), 'https://relife.example.com')
})

test('connect never sends the saved token to a new address', async () => {
  const stored: Record<string, unknown> = { server: 'http://127.0.0.1:3030', token: 'rlf_companion_saved' }
  const calls: { url: string; auth: string | undefined }[] = []
  const g = globalThis as unknown as { chrome?: unknown; fetch: typeof fetch }
  const real = { chrome: g.chrome, fetch: g.fetch }
  g.chrome = { storage: { local: {
    get: async (keys: string[]) => Object.fromEntries(keys.filter((k) => k in stored).map((k) => [k, stored[k]])),
    set: async (o: Record<string, unknown>) => { Object.assign(stored, o) },
  } } }
  g.fetch = (async (url: string, init?: { headers?: Record<string, string> }) => { calls.push({ url, auth: init?.headers?.Authorization }); return { ok: true, status: 200 } }) as unknown as typeof fetch
  try {
    // A typo or another address in Settings, with the saved token still in the field: the token stays home.
    const moved = await RL.connect('https://other.example.com', 'rlf_companion_saved')
    assert.equal(moved.moved, true)
    assert.equal(moved.ok, false)
    assert.deepEqual(calls, [])
    assert.deepEqual({ server: stored.server, token: stored.token }, { server: 'https://other.example.com', token: '' })
    // A token typed or paired for the new address is used as before.
    assert.equal((await RL.connect('https://other.example.com', 'rlf_companion_new')).ok, true)
    assert.deepEqual(calls, [{ url: 'https://other.example.com/api/activity', auth: 'Bearer rlf_companion_new' }])
    // Only the scheme changed (http to https for the same host): still a new address, so the token is cleared too.
    stored.server = 'http://relife.lan:3030'
    stored.token = 'rlf_companion_lan'
    calls.length = 0
    assert.equal((await RL.connect('https://relife.lan:3030', 'rlf_companion_lan')).moved, true)
    assert.deepEqual(calls, [])
    assert.equal(stored.token, '')
    stored.server = 'https://other.example.com'
    stored.token = 'rlf_companion_new'
    calls.length = 0
    assert.equal((await RL.connect('https://other.example.com', 'rlf_companion_new')).ok, true)
    calls.length = 0
    // The same address with the same token is still just a test.
    assert.equal((await RL.connect('https://other.example.com', 'rlf_companion_new')).ok, true)
  } finally {
    g.chrome = real.chrome
    g.fetch = real.fetch
  }
})
