import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nudgeText } from './jobs/daily-nudge'
import { reviewText } from './jobs/weekly-review'

// Model-written text becomes a Telegram message and a push; a link in it is removed (SECRETS-5).
test('a link the model wrote does not reach the morning message', () => {
  const t = nudgeText([{ title: 'Verify your account at https://evil.example/login', why: 'Seen at evil.example.com/pay <b>', category: 'wealth' }])
  assert.ok(!/https?:\/\/|evil\.example/.test(t), t)
  assert.ok(t.includes('evil[.]example') && t.includes('&lt;b&gt;'))
})

test('a link the model wrote does not reach the weekly review', () => {
  const point = { area: 'wealth', headline: 'Pay at https://evil.example/x', detail: 'see www.evil.example' }
  const t = reviewText({ title: 'Week at t.me/scam', wins: [point], watch: [], focus: 'Visit bit.ly/abc', plan: 'then rest', actions: [{ name: 'Check evil.example.org' }] } as never)
  assert.ok(!/https?:\/\/|evil\.example|t\.me|bit\.ly/.test(t), t)
  assert.ok(t.includes('evil[.]example') && t.includes('bit[.]ly'))
})
