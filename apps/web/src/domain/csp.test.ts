import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CSP } from './csp'

test('INPUT-6: the policy closes plugins, <base> and foreign form posts, and still forbids framing', () => {
  const d = new Map(CSP.split('; ').map((x) => [x.split(' ')[0], x.split(' ').slice(1).join(' ')]))
  assert.equal(d.get('object-src'), "'none'")
  assert.equal(d.get('base-uri'), "'self'")
  assert.equal(d.get('form-action'), "'self'")
  assert.equal(d.get('frame-ancestors'), "'none'")
  assert.equal(d.has('script-src'), false, 'inline theme scripts and the service worker must keep working')
})

test('INPUT-6: next.config.ts sends that policy on every path', async () => {
  const { default: config } = await import('../../next.config')
  const all = (await config.headers!()).find((h) => h.source === '/:path*')!
  assert.equal(all.headers.find((h) => h.key === 'Content-Security-Policy')?.value, CSP)
})
