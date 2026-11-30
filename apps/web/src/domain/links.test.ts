import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LINK_REMOVED, stripLinks } from './links'

test('URLs and bare web addresses in model text are removed (SECRETS-5)', () => {
  for (const text of [
    'Verify your account at https://evil.example/login now',
    'Open http://192.168.0.1/x',
    'Visit www.evil.example today',
    'Sign in again at evil.example.com/verify',
    'Message t.me/scammer or bit.ly/abc',
    'tg://resolve?domain=x',
    'mailto:a@b.co',
  ]) {
    const out = stripLinks(text)
    assert.ok(out.includes(LINK_REMOVED), text)
    assert.ok(!/evil|scammer|bit\.ly|192\.168|tg:|mailto/.test(out), `${text} -> ${out}`)
  }
})

test('ordinary text is left alone', () => {
  for (const text of ['Walk 20 minutes today, e.g. after lunch.', 'You spent ₹1,299.50 on Swiggy (3.5% more).', 'Sleep 7.5 h; Node.js tutorial at 6 pm', 'Open the app → Coach']) {
    assert.equal(stripLinks(text), text)
  }
})
