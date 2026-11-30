import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mask, maskCall, maskValue } from './mask'

delete process.env.LLM_MASK

test('long account and phone numbers are masked, amounts are not', () => {
  assert.equal(mask('A/c 123456789012 debited'), 'A/c XXXX9012 debited')
  assert.equal(mask('call 9876543210'), 'call XXXX3210')
  assert.equal(mask('paid 10000000 and 1234567 and 1234.5678'), 'paid 10000000 and 1234567 and 1234.5678')
  assert.equal(mask('A/c No.012345678901 is debited'), 'A/c No.XXXX8901 is debited')
  assert.equal(mask('A/c:123456789012, debited'), 'A/c:XXXX9012, debited')
})

test('a bare JSON number is a value, a string of digits is an identifier', () => {
  assert.equal(mask('{"netWorth":100000000,"total":12345678901.5}', true), '{"netWorth":100000000,"total":12345678901.5}')
  assert.equal(mask('{"acct":"123456789012"}'), '{"acct":"XXXX9012"}')
  assert.deepEqual(maskValue({ n: 100000000, upi: 'ravikumar@okhdfc' }), { n: 100000000, upi: 'ra…@okhdfc' })
})

test('ids glued to letters are left alone', () => {
  assert.equal(mask('Order OD123456789012345678'), 'Order OD123456789012345678')
})

test('LLM_MASK=false turns it off', () => {
  process.env.LLM_MASK = 'false'
  assert.equal(mask('A/c 123456789012 x@upi'), 'A/c 123456789012 x@upi')
  delete process.env.LLM_MASK
})

test('grouped card numbers, spaced phone numbers and letter-prefixed account numbers are masked (SECRETS-3)', () => {
  assert.equal(mask('Card 4111 1111 1111 1111 used at SHOP'), 'Card XXXX1111 used at SHOP')
  assert.equal(mask('Card 4111-1111-1111-1111'), 'Card XXXX1111')
  assert.equal(mask('Amex 3782 822463 10005'), 'Amex XXXX0005')
  assert.equal(mask('Call +91 98765 43210 or mobile: 98765 43210'), 'Call XXXX3210 or mobile: XXXX3210')
  assert.equal(mask('Call +1-415-555-0132'), 'Call XXXX0132')
  assert.equal(mask('AC123456789012 debited'), 'ACXXXX9012 debited')
  assert.equal(mask('a/c SBI123456789 debited'), 'a/c SBIXXXX6789 debited')
})

test('things that look like numbers but are not stay as they are', () => {
  assert.equal(mask('on 2026-11-30 and 2025 2026 2027, prices 120 250 300 450'), 'on 2026-11-30 and 2025 2026 2027, prices 120 250 300 450')
  assert.equal(mask('Amazon 171-1234567-1234567'), 'Amazon 171-1234567-1234567') // order ids of 17+ digits are copied back by the model
  assert.equal(mask('SKU AB12345 and XXXX9012 ACXXXX9012'), 'SKU AB12345 and XXXX9012 ACXXXX9012')
  assert.equal(mask(mask('Card 4111 1111 1111 1111, +91 98765 43210, AC123456789012')), 'Card XXXX1111, XXXX3210, ACXXXX9012') // masking twice changes nothing more
})

test('maskCall masks the system text, a string prompt, and the content of messages, and keeps JSON values', () => {
  const digest = '{"netWorth":100000000,"memo":"Card 4111 1111 1111 1111"}'
  const out = maskCall({
    system: `Digest: ${digest}`,
    prompt: 'About me: call +91 98765 43210',
    messages: [{ role: 'user' as const, content: 'A/c:123456789012, ok' }, { role: 'user' as const, content: [{ type: 'text' as const, text: 'AC123456789012' }] }],
    maxRetries: 0,
  })
  assert.equal(out.system, 'Digest: {"netWorth":100000000,"memo":"Card XXXX1111"}')
  assert.equal(out.prompt, 'About me: call XXXX3210')
  assert.deepEqual(out.messages, [{ role: 'user', content: 'A/c:XXXX9012, ok' }, { role: 'user', content: [{ type: 'text', text: 'ACXXXX9012' }] }])
  assert.equal(out.maxRetries, 0)
  assert.deepEqual(maskCall({ prompt: [{ role: 'user' as const, content: 'AC123456789012' }] }).prompt, [{ role: 'user', content: 'ACXXXX9012' }])
  process.env.LLM_MASK = 'false'
  assert.equal(maskCall({ prompt: 'AC123456789012' }).prompt, 'AC123456789012')
  delete process.env.LLM_MASK
})

test('number lists, step counts, weights and ranges survive masking; real cards and phones do not (review)', () => {
  const plain = [
    'Steps 12000 12500 13000 12800', 'weights 1000 1200 1400 1500', 'range 10000-15000', 'run 5000 5500 6000 6500 7000',
    'sleep 7 8 6 7', 'steps +12000 12500 13000', 'prices 4500 4600 4700 4800', 'saved 20000 25000 30000',
    '4111 1111 1111 1112', // not a card: fails the Luhn check
    '1234 5678 9012 3456', // starts like no card
  ]
  for (const t of plain) {
    assert.equal(mask(t), t, t)
    assert.equal(maskCall({ system: t, prompt: t, messages: [{ role: 'user' as const, content: t }] }).prompt, t, t)
    assert.equal(mask(JSON.stringify({ steps: t }), true), JSON.stringify({ steps: t }), t)
  }
  assert.equal(mask('98765 43210'), '98765 43210') // two groups of 5 alone are not a phone
  assert.equal(maskCall({ prompt: 'Card 5555 5555 5555 4444 and 4111-1111-1111-1111, call 98765 43210, +91 98765 43210' }).prompt,
    'Card XXXX4444 and XXXX1111, call XXXX3210, XXXX3210')
  assert.equal(mask('Phone: 98765-43210'), 'Phone: XXXX3210')
  assert.equal(mask('Diners 3056 930902 5904'), 'Diners XXXX5904')
})
