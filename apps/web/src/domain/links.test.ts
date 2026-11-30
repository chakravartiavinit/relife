import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stripLinks } from './links'

test('URLs and web addresses in model text are made inert, and the result is idempotent (SECRETS-5)', () => {
  const cases: [string, string][] = [
    ['Verify your account at https://evil.example/login now', 'Verify your account at https[:]//evil[.]example/login now'],
    ['Open http://192.168.0.1/x', 'Open http[:]//192[.]168[.]0[.]1/x'],
    ['Visit www.evil.example today', 'Visit www[.]evil[.]example today'],
    ['Sign in again at evil.example.com/verify', 'Sign in again at evil[.]example[.]com/verify'],
    ['Message t.me/scammer or bit.ly/abc', 'Message t[.]me/scammer or bit[.]ly/abc'],
    ['tg://resolve?domain=x', 'tg[:]//resolve?domain=x'],
    ['mailto:a@b.co', 'mailto[:]a[@]b[.]co'],
    ['Write to help@evil.example.', 'Write to help[@]evil[.]example.'],
    ['See (https://evil.example/x).', 'See (https[:]//evil[.]example/x).'],
  ]
  for (const [text, want] of cases) {
    assert.equal(stripLinks(text), want, text)
    assert.equal(stripLinks(want), want, `not idempotent: ${want}`)
    assert.ok(!/:\/\/|\w\.\w/.test(want.replace(/\.$/, '').replace(/\)\.$/, ')')), `still tappable: ${want}`)
  }
})

test('merchant names stay readable: a domain is defanged, not deleted (review)', () => {
  assert.equal(stripLinks('Spent ₹499 at Amazon.in and Booking.com refund'), 'Spent ₹499 at Amazon[.]in and Booking[.]com refund')
  assert.equal(stripLinks('NETFLIX.COM renews tomorrow'), 'NETFLIX[.]COM renews tomorrow')
  assert.equal(stripLinks('Swiggy.in, Zomato.com'), 'Swiggy[.]in, Zomato[.]com')
})

test('ordinary text is left alone', () => {
  for (const text of ['Walk 20 minutes today, e.g. after lunch.', 'You spent ₹1,299.50 on Swiggy (3.5% more).', 'Sleep 7.5 h; Node.js tutorial at 6 pm', 'Open the app → Coach']) {
    assert.equal(stripLinks(text), text)
  }
})
