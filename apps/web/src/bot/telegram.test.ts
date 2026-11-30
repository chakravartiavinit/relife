import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Update } from 'grammy/types'
import { createBot, oneAtATime, PRIVATE_ONLY } from './telegram'

// The bot trusts a chat, not a sender, so a group would give every member the linked person's data (SECRETS-1):
// nothing said in a group reaches a handler, and a command or button there gets the reason. No database is touched.
const botInfo = { id: 1, is_bot: true as const, first_name: 'ReLife', username: 'relife_test_bot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false, has_topics_enabled: false, allows_users_to_create_topics: false, can_manage_bots: false, supports_join_request_queries: false }

async function send(update: Partial<Update>) {
  const calls: { method: string; payload: Record<string, unknown> }[] = []
  const bot = createBot('123:test', { botInfo })
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> })
    return { ok: true, result: true } as never
  })
  await bot.handleUpdate({ update_id: 1, ...update } as Update)
  return calls
}

const group = { id: -1001234567890, type: 'supergroup' as const, title: 'Family' }
const from = { id: 7, is_bot: false, first_name: 'Member' }
const message = (text: string) => ({ message: { message_id: 5, date: 1_700_000_000, chat: group, from, text, entities: text.startsWith('/') ? [{ type: 'bot_command' as const, offset: 0, length: text.split(' ')[0].length }] : [] } })

test('a command in a group gets the reason and reaches no handler', async () => {
  for (const text of ['/today', '/ask what did I spend', '/spent 5000 x', '/start ABCDEFGH', '/start']) {
    const calls = await send(message(text))
    assert.deepEqual(calls.map((c) => c.method), ['sendMessage'], text)
    assert.equal(calls[0].payload.text, PRIVATE_ONLY, text)
  }
})

test('plain text in a group is ignored, even a question or a quick log', async () => {
  for (const text of ['what did I spend this month', 'spent 120 chai', 'mood 4']) assert.deepEqual(await send(message(text)), [], text)
})

test('a button tapped in a group is refused with the reason', async () => {
  const calls = await send({ callback_query: { id: 'q1', chat_instance: 'x', from, data: 'i:a:11111111-1111-1111-1111-111111111111', message: { message_id: 9, date: 1_700_000_000, chat: group, from: { ...from, is_bot: true } } } as never })
  assert.deepEqual(calls.map((c) => c.method), ['answerCallbackQuery'])
  assert.equal(calls[0].payload.text, PRIVATE_ONLY)
})

test('one /ask runs per chat at a time, so a flood of messages is not a flood of model calls (SECRETS-4)', () => {
  const start = oneAtATime()
  const end = start('chat-1')
  assert.ok(end)
  assert.equal(start('chat-1'), null) // still running
  assert.ok(start('chat-2')) // another chat is not held up
  end()
  assert.ok(start('chat-1')) // free again
})
