import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shownOnPage } from './orders'

const page = `Your orders
Order # 408-1234567-7654321  placed 2 Nov  Total ₹1,299.00  Delivered
Order OD123456789012345678 placed 5 Nov  Total ₹ 12,34,567  Cancelled
Hotel Sea View  €1.299,50`
const order = (total: number, orderId?: string) => ({ total, orderId, date: '2026-11-02' })

test('an order the page shows is kept, in any number format (SECRETS-5)', () => {
  assert.equal(shownOnPage([order(1299, '408-1234567-7654321')], page).length, 1)
  assert.equal(shownOnPage([order(1234567)], page).length, 1) // lakh grouping, no id given
  assert.equal(shownOnPage([order(1299.5)], page).length, 1) // decimal comma
  assert.equal(shownOnPage([order(1299.0, 'od123456789012345678')], page).length, 1)
})

test('an order the page does not show is dropped: an invented total or an invented id (SECRETS-5)', () => {
  assert.deepEqual(shownOnPage([order(49999, 'FAKE-1')], page), [])
  assert.deepEqual(shownOnPage([order(49999)], page), [])
  assert.deepEqual(shownOnPage([order(1299, 'FAKE-1')], page), []) // right total, id not on the page
  assert.equal(shownOnPage([order(1299, '408-1234567-7654321'), order(7777, 'OD1')], page).length, 1)
})
