import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindIsLoopback, clientIp, cookieName, hasProxyHeaders, isPageNavigation, warnCloudProxy, limitKey, isPublicPath, loopbackTrusted, trustPossible, scopeAllows, scopesFor, narrowScopes, tokenOf } from './trust'

process.env.RELIFE_BIND = '127.0.0.1' // what `npm run web` sets; without it nothing is trusted (see the bind test)

const h = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null })

test('loopback trust: a loopback Host with no proxy headers, self-host only', () => {
  for (const host of ['127.0.0.1:3030', 'localhost:3001', '[::1]:3030']) assert.ok(loopbackTrusted(h({ host }), { mode: 'self-host' }), host)
  assert.ok(!loopbackTrusted(h({ host: 'mac.tail1234.ts.net' }), { mode: 'self-host' }))
  assert.ok(!loopbackTrusted(h({ host: '127.0.0.1:3030' }), { mode: 'cloud' }), 'cloud never trusts')
  assert.ok(!loopbackTrusted(h({ host: '127.0.0.1:3030' }), { mode: 'self-host', requireSignIn: true }), 'the setting turns it off')
})

test('loopback trust: any proxy header refuses, even with a loopback Host', () => {
  for (const name of ['x-forwarded-for', 'forwarded', 'tailscale-user-login', 'cf-connecting-ip', 'x-real-ip']) {
    assert.ok(!loopbackTrusted(h({ host: 'localhost:3030', [name]: '1.2.3.4' }), { mode: 'self-host' }), name)
  }
  assert.ok(!loopbackTrusted(h({ host: 'localhost:3030', 'x-forwarded-for': '127.0.0.1, 100.64.0.7' }), { mode: 'self-host' }), 'a non-loopback hop anywhere in the chain')
  assert.ok(!loopbackTrusted(h({ host: 'localhost:3030', 'x-forwarded-host': 'evil.example' }), { mode: 'self-host' }), 'a different forwarded host')
})

test('loopback trust: what Next itself adds to a direct request does not count', () => {
  const direct = h({ host: '127.0.0.1:3030', 'x-forwarded-for': '127.0.0.1', 'x-forwarded-host': '127.0.0.1:3030', 'x-forwarded-port': '3030', 'x-forwarded-proto': 'http' })
  assert.ok(loopbackTrusted(direct, { mode: 'self-host' }))
  assert.ok(loopbackTrusted(h({ host: '[::1]:3030', 'x-forwarded-for': '::1' }), { mode: 'self-host' }))
})

test('client ip comes from X-Forwarded-For only behind a known proxy', () => {
  assert.equal(clientIp(h({ host: 'mac.tail1.ts.net', 'x-forwarded-for': '100.64.0.7' }), { mode: 'self-host' }), '100.64.0.7')
  assert.equal(clientIp(h({ host: 'mac.tail1.ts.net', 'x-forwarded-for': '9.9.9.9, 100.64.0.7' }), { mode: 'self-host' }), '100.64.0.7', 'the hop our proxy wrote, not one the client made up')
  assert.equal(clientIp(h({ host: 'mac.tail1.ts.net', 'x-forwarded-for': '9.9.9.9, 100.64.0.7, 127.0.0.1' }), { mode: 'self-host' }), '100.64.0.7', 'this machine is skipped')
  assert.equal(clientIp(h({ host: '127.0.0.1:3030', 'x-forwarded-for': '9.9.9.9' }), { mode: 'self-host' }), 'local')
  assert.equal(clientIp(h({ host: 'relife.example.com', 'x-forwarded-for': '9.9.9.9' }), { mode: 'cloud', env: { RELIFE_TRUST_PROXY: '1' } }), '9.9.9.9')
  assert.equal(clientIp(h({ host: 'mac.tail1.ts.net', 'x-forwarded-for': '<script>' }), { mode: 'self-host' }), 'local')
})

test('AUTH-3/11: X-Forwarded-For is believed only when a proxy of ours is the only way in', () => {
  const ts = h({ host: 'evil.ts.net', 'x-forwarded-for': '198.51.100.1' })
  assert.equal(clientIp(ts, { mode: 'self-host', env: { RELIFE_BIND: '127.0.0.1' } }), '198.51.100.1', 'loopback bind: tailscale serve is the only way in')
  assert.equal(clientIp(ts, { mode: 'self-host', env: { RELIFE_BIND: '0.0.0.0' } }), 'local', 'a wide bind: a LAN client wrote the header')
  assert.equal(clientIp(ts, { mode: 'self-host', env: {} }), 'local', 'bind unknown')
  assert.equal(clientIp(ts, { mode: 'self-host', env: { RELIFE_BIND: '0.0.0.0', RELIFE_CONTAINER: '1', RELIFE_LISTEN: '127.0.0.1' } }), '198.51.100.1', 'Docker published on 127.0.0.1 only')
  assert.equal(clientIp(ts, { mode: 'self-host', env: { RELIFE_BIND: '0.0.0.0', RELIFE_CONTAINER: '1', RELIFE_LISTEN: '0.0.0.0' } }), 'local', 'Docker published to the network')
  assert.equal(clientIp(ts, { mode: 'self-host', env: { RELIFE_BIND: '0.0.0.0', RELIFE_LISTEN: '127.0.0.1' } }), 'local', 'RELIFE_LISTEN counts only inside the container')
  const cloud = h({ host: 'relife.example.com', 'x-forwarded-for': '9.9.9.9' })
  assert.equal(clientIp(cloud, { mode: 'cloud', env: {} }), 'local', 'cloud mode names no proxy: the header is the client’s')
  assert.equal(clientIp(cloud, { mode: 'cloud', env: { RELIFE_TRUST_PROXY: '1' } }), '9.9.9.9')
})

test('INFRA-1 residual gap, pinned: an nginx with keep-alive upstream and Host left at 127.0.0.1 is still trusted', () => {
  // `proxy_http_version 1.1; proxy_set_header Connection "";` with Host rewritten to the upstream (nginx's default) and no
  // X-Forwarded-For. The proxy sends no `Connection: close`, and Next adds `X-Forwarded-For: 127.0.0.1` and
  // `X-Forwarded-Host` itself, exactly as it does for a browser on this Mac, so the request is byte for byte what a local
  // browser sends and nothing in it can tell them apart. This is deliberately NOT refused (it would also refuse the real
  // Mac). The defence is the operator's: the proxy must set Host and X-Forwarded-For, or RELIFE_ALLOWED_HOSTS /
  // a public RELIFE_PUBLIC_URL turns trust off (docs/SELF_HOSTING.md). If this test starts failing, update that section.
  const keepAliveNginx = h({ host: '127.0.0.1:3030', 'x-forwarded-for': '127.0.0.1', 'x-forwarded-host': '127.0.0.1:3030', 'x-forwarded-port': '3030', 'x-forwarded-proto': 'http' })
  const env = { RELIFE_BIND: '127.0.0.1' }
  assert.ok(loopbackTrusted(keepAliveNginx, { mode: 'self-host', env }), 'still trusted: indistinguishable from this Mac')
  assert.ok(!loopbackTrusted(keepAliveNginx, { mode: 'self-host', env: { ...env, RELIFE_ALLOWED_HOSTS: 'relife.example.com' } }), 'the documented fix turns trust off')
  assert.ok(!loopbackTrusted(h({ host: 'relife.example.com', 'x-forwarded-for': '203.0.113.9' }), { mode: 'self-host', env }), 'with Host and X-Forwarded-For set, as documented, it is not')
})

test('AUTH-5: only a typed address, bookmark or same-origin link mints; another port of this host does not', () => {
  const nav = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }
  for (const site of ['none', 'same-origin']) assert.ok(isPageNavigation('GET', h({ ...nav, 'sec-fetch-site': site })), site)
  for (const site of ['same-site', 'cross-site']) assert.ok(!isPageNavigation('GET', h({ ...nav, 'sec-fetch-site': site })), site)
  assert.ok(isPageNavigation('GET', h({ accept: 'text/html' })), 'no Sec-Fetch at all: an old browser')
})

test('INFRA-1: a reverse proxy in front of a source install is not this Mac', () => {
  const opts = { mode: 'self-host' as const, env: { RELIFE_BIND: '127.0.0.1' } }
  const direct = h({ host: '127.0.0.1:3030', connection: 'keep-alive', 'x-forwarded-for': '127.0.0.1', 'x-forwarded-host': '127.0.0.1:3030', 'x-forwarded-proto': 'http' })
  assert.ok(loopbackTrusted(direct, opts), 'a browser on this Mac')
  assert.ok(loopbackTrusted(h({ host: 'localhost:3030' }), opts), 'no Connection header at all')
  // nginx's default `proxy_pass http://127.0.0.1:3030;`: Host is the upstream's, HTTP/1.0 so Connection: close, no X-Forwarded-*
  // (Next adds X-Forwarded-For: 127.0.0.1 itself, as for a browser).
  const nginx = h({ host: '127.0.0.1:3030', connection: 'close', 'x-forwarded-for': '127.0.0.1', 'x-forwarded-host': '127.0.0.1:3030', 'x-forwarded-proto': 'http' })
  assert.ok(!loopbackTrusted(nginx, opts), 'default nginx')
  assert.ok(!loopbackTrusted(h({ host: 'localhost:3030', connection: 'Keep-Alive, Close' }), opts))
  // Other proxies that say so: TLS ended in front, or they name themselves.
  for (const extra of <Record<string, string>[]>[{ 'x-forwarded-proto': 'https' }, { via: '1.1 proxy' }, { 'x-forwarded-server': 'apache' }, { 'cf-ray': 'abc' }, { 'true-client-ip': '1.2.3.4' }]) {
    assert.ok(!loopbackTrusted(h({ host: '127.0.0.1:3030', ...extra }), opts), JSON.stringify(extra))
    assert.ok(hasProxyHeaders(h({ host: '127.0.0.1:3030', ...extra })))
  }
  // An operator who names a public URL says a proxy exists.
  const other = { ...opts, env: { ...opts.env, RELIFE_PUBLIC_URL: 'https://relife.example.com' } }
  assert.ok(!loopbackTrusted(direct, other))
  assert.ok(!trustPossible(other.env))
  assert.ok(loopbackTrusted(direct, { ...opts, env: { ...opts.env, RELIFE_PUBLIC_URL: 'https://mac.tail1.ts.net' } }), 'a Tailscale name is not a proxy that rewrites Host')
  assert.ok(loopbackTrusted(direct, { ...opts, env: { ...opts.env, RELIFE_PUBLIC_URL: 'http://127.0.0.1:3030' } }))
  assert.ok(!trustPossible({ RELIFE_BIND: '127.0.0.1', RELIFE_PUBLIC_URL: 'not a url' }), 'unreadable: fail safe')
})

test('cookie names: __Host- only over HTTPS, mock mode apart', () => {
  assert.equal(cookieName(false, false), 'relife')
  assert.equal(cookieName(true, false), '__Host-relife')
  assert.equal(cookieName(false, true), 'relife-mock')
})

test('the token is the bearer first, else the cookie', () => {
  assert.deepEqual(tokenOf(h({ authorization: 'Bearer rlf_m_abc', cookie: 'relife=zzz' })), { token: 'rlf_m_abc', via: 'bearer' })
  assert.deepEqual(tokenOf(h({ cookie: 'a=1; relife=rlf_b_x; b=2' })), { token: 'rlf_b_x', via: 'cookie' })
  assert.deepEqual(tokenOf(h({ host: 'mac.tail1.ts.net', 'x-forwarded-proto': 'https', cookie: '__Host-relife=rlf_b_y' })), { token: 'rlf_b_y', via: 'cookie' })
  assert.equal(tokenOf(h({})), null)
  assert.equal(tokenOf(h({ authorization: 'Basic abc' })), null)
})

test('scopes: full opens everything, the others only themselves', () => {
  assert.ok(scopeAllows(['full'], 'companion') && scopeAllows(['full'], 'ingest'))
  assert.ok(scopeAllows(['companion'], 'companion'))
  assert.ok(!scopeAllows(['companion'], 'full') && !scopeAllows(['companion'], 'ingest'))
  assert.ok(!scopeAllows(['ingest'], 'companion'))
})

test('public paths', () => {
  for (const p of ['/signin', '/pair', '/api/v1/hello', '/api/v1/pair/redeem', '/api/v1/pair/requests/abc/poll', '/_next/static/x.js', '/brand/logo.png', '/manifest.webmanifest']) assert.ok(isPublicPath(p), p)
  for (const p of ['/', '/pair/approve', '/api/v1/today', '/api/v1/devices', '/api/companion', '/you/settings/devices', '/api/health']) assert.ok(!isPublicPath(p), p)
})

test('loopback trust is off once other hosts are allowed or the server listens beyond loopback', () => {
  const direct = h({ host: '127.0.0.1:3030' })
  assert.ok(loopbackTrusted(direct, { mode: 'self-host', env: { RELIFE_BIND: '127.0.0.1' } }))
  assert.ok(!loopbackTrusted(direct, { mode: 'self-host', env: {} }), 'a server whose bind is unknown (next start -H 0.0.0.0, no RELIFE_BIND) trusts no one: X-Forwarded-For: 127.0.0.1 is client-writable')
  assert.ok(!loopbackTrusted(h({ host: '127.0.0.1:3030', 'x-forwarded-for': '127.0.0.1' }), { mode: 'self-host', env: {} }))
  assert.ok(!bindIsLoopback({}) && !bindIsLoopback({ RELIFE_BIND: '  ' }))
  assert.ok(loopbackTrusted(direct, { mode: 'self-host', env: { RELIFE_BIND: 'localhost', RELIFE_ALLOWED_HOSTS: '  ', HOSTNAME: 'macbook' } }), 'blank list, a machine name')
  assert.ok(!loopbackTrusted(direct, { mode: 'self-host', env: { RELIFE_ALLOWED_HOSTS: 'relife.example.com' } }), 'a tunnel name is listed')
  for (const bind of ['0.0.0.0', '192.168.1.20', '::']) assert.ok(!loopbackTrusted(direct, { mode: 'self-host', env: { RELIFE_BIND: bind } }), `RELIFE_BIND=${bind}`)
  assert.ok(!loopbackTrusted(direct, { mode: 'self-host', env: { HOSTNAME: '0.0.0.0' } }), 'a container that binds every address')
  assert.ok(!bindIsLoopback({ RELIFE_BIND: '127.0.0.1', HOSTNAME: '0.0.0.0' }), 'a wide HOSTNAME overrides')
  for (const bind of ['127.0.0.1', 'localhost', '::1', '[::1]', '127.0.0.2']) assert.ok(bindIsLoopback({ RELIFE_BIND: bind }), bind)
  assert.ok(trustPossible({ RELIFE_BIND: '127.0.0.1' }) && !trustPossible({}) && !trustPossible({ RELIFE_BIND: '127.0.0.1', RELIFE_ALLOWED_HOSTS: 'x.example' }))
})

test('rate limits are kept per address, per Mac, or per tunnel name: never one shared bucket', () => {
  assert.equal(limitKey(h({ host: 'mac.tail1.ts.net', 'x-forwarded-for': '100.64.0.7' }), { mode: 'self-host' }), '100.64.0.7')
  assert.equal(limitKey(h({ host: '127.0.0.1:3030' }), { mode: 'self-host' }), 'local')
  assert.equal(limitKey(h({ host: 'relife.example.com', 'x-forwarded-for': '9.9.9.9' }), { mode: 'self-host' }), 'host:relife.example.com', 'an untrusted tunnel is its own bucket, whatever it claims')
  assert.notEqual(limitKey(h({ host: 'a.example.com' }), { mode: 'self-host' }), limitKey(h({ host: 'b.example.com' }), { mode: 'self-host' }))
  assert.equal(limitKey(h({ host: 'relife.example.com', 'x-forwarded-for': '9.9.9.9' }), { mode: 'cloud', env: { RELIFE_TRUST_PROXY: '1' } }), '9.9.9.9')
})

test('narrowScopes: a request can ask for less than the kind gets, never more', () => {
  assert.deepEqual(narrowScopes(undefined, 'phone'), scopesFor('phone'), 'no request means the default')
  assert.deepEqual(narrowScopes([], 'phone'), ['full'])
  assert.deepEqual(narrowScopes(['ingest'], 'phone'), ['ingest'], 'the Android app: health data only')
  assert.deepEqual(narrowScopes(['ingest', 'ingest'], 'phone'), ['ingest'])
  assert.deepEqual(narrowScopes(['companion'], 'extension'), ['companion'])
  assert.deepEqual(narrowScopes(['full'], 'extension'), ['companion'], 'an extension cannot widen itself')
  assert.deepEqual(narrowScopes(['ingest'], 'extension'), ['companion'], 'nor swap to a scope its kind never had')
})

test('cloud mode says once that X-Forwarded-For is ignored until RELIFE_TRUST_PROXY=1', () => {
  const lines: string[] = []
  const log = (m: string) => lines.push(m)
  assert.equal(warnCloudProxy({}, log), false, 'self-host: nothing to say')
  assert.equal(warnCloudProxy({ RELIFE_MODE: 'cloud', RELIFE_TRUST_PROXY: '1' }, log), false, 'a proxy is declared')
  assert.equal(lines.length, 0)
  assert.equal(warnCloudProxy({ RELIFE_MODE: ' Cloud ' }, log), true)
  assert.equal(warnCloudProxy({ RELIFE_MODE: 'cloud' }, log), false, 'only once')
  assert.equal(lines.length, 1)
  assert.match(lines[0], /RELIFE_TRUST_PROXY=1/)
})
