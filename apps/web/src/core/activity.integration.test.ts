import assert from 'node:assert/strict'
import test from 'node:test'
import { and, eq, like } from 'drizzle-orm'

/**
 * Opt-in (needs PostgreSQL): normal `npm test` never imports the DB client. Runs against the mock database. It posts
 * stretches the way the extension does and checks what one post can and cannot do:
 *
 *   RELIFE_MOCK=1 RELIFE_ACTIVITY_INTEGRATION=1 npx tsx --env-file=../../.env --test src/core/activity.integration.test.ts
 */
const enabled = process.env.RELIFE_ACTIVITY_INTEGRATION === '1'
const DAY = '2001-02-03'
const PREFIX = 'sec-clients-test'

test('one activity post cannot poison the queue, stretch a day or flood the library', { skip: !enabled }, async (t) => {
  assert.equal(process.env.RELIFE_MOCK, '1', 'these tests need RELIFE_MOCK=1')
  const { db, databaseUrl, schema } = await import('@/db')
  assert.ok(new URL(databaseUrl).pathname.endsWith('_mock'), 'the effective database must be a _mock one')
  const { createDevice } = await import('./auth/devices')
  const { getUser } = await import('./user')
  const { postActivity } = await import('./v1/activity')

  const user = await getUser()
  const { device, token } = await createDevice({ userId: user.id, kind: 'extension', name: 'Chrome test · activity', scopes: ['companion'], meta: {} })
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  const post = (body: unknown) => postActivity(new Request('http://127.0.0.1:3030/api/v1/activity', { method: 'POST', headers, body: JSON.stringify(body) }))
  const at = (min: number) => new Date(Date.parse(`${DAY}T06:00:00Z`) + min * 60_000).toISOString()
  const minutes = async (slug: string) => {
    const [e] = await db.select({ value: schema.entries.value }).from(schema.entries)
      .innerJoin(schema.trackers, eq(schema.trackers.id, schema.entries.trackerId))
      .where(and(eq(schema.entries.userId, user.id), eq(schema.trackers.slug, slug), eq(schema.entries.localDate, DAY), eq(schema.entries.source, 'activity')))
    return e ? Number(e.value) : 0
  }
  const added = () => db.select().from(schema.learningItems).where(and(eq(schema.learningItems.userId, user.id), like(schema.learningItems.title, `${PREFIX}%`)))
  t.after(async () => {
    await db.delete(schema.activity).where(and(eq(schema.activity.userId, user.id), eq(schema.activity.localDate, DAY)))
    await db.delete(schema.entries).where(and(eq(schema.entries.userId, user.id), eq(schema.entries.localDate, DAY), eq(schema.entries.source, 'activity')))
    await db.delete(schema.learningItems).where(and(eq(schema.learningItems.userId, user.id), like(schema.learningItems.title, `${PREFIX}%`)))
    await db.delete(schema.devices).where(eq(schema.devices.id, device.id))
    await db.$client.end({ timeout: 2 })
  })

  await t.test('a progress count too big for the database is a 400, not a 500', async () => {
    const seg = (total: number) => ({ id: `${PREFIX}-big-${total}`, source: 'browser', domain: 'example.org', path: '/x', title: 'x', start: at(0), end: at(2), meta: { course: { title: `${PREFIX} big`, track: true, auto: true, done: 0, total } } })
    assert.equal((await post({ segments: [seg(99_999_999_999)] })).status, 400)
    assert.equal((await post({ courses: [{ domain: 'example.org', path: '/x', title: `${PREFIX} big`, url: 'https://example.org/x', total: 2_147_483_648 }] })).status, 400)
    assert.equal((await post({ segments: [{ ...seg(12), start: 'not a date' }] })).status, 400)
    const withEpisode = (episode: object) => ({ ...seg(12), meta: { course: { title: `${PREFIX} big`, track: true, auto: true, episode: { episode: 'E1', number: 1, ...episode } } } })
    assert.equal((await post({ segments: [withEpisode({ duration: 1500.5 })] })).status, 400, 'a fractional length is not a 500')
    assert.equal((await post({ segments: [withEpisode({ position: 12.25 })] })).status, 400)
    assert.equal((await post({ segments: [seg(12)] })).status, 200)
  })

  await t.test('overlapping stretches of one source count once in the day total', async () => {
    const flood = Array.from({ length: 300 }, (_, i) => ({ id: `${PREFIX}-flood-${i}`, source: 'browser', domain: 'udemy.com', path: '/c', title: 'a lesson', start: at(0), end: at(360 + (i % 3)) }))
    assert.equal((await post({ segments: flood })).status, 200)
    const learning = await minutes('learning.minutes')
    assert.ok(learning >= 360 && learning <= 364, `learning.minutes was ${learning}, expected about 360`)
  })

  await t.test('only a few series are added on their own in a day', async () => {
    const auto = (i: number) => ({
      id: `${PREFIX}-auto-${i}`, source: 'browser', domain: 'example.org', path: `/watch/${i}`, title: 'ep', start: at(400 + i * 10), end: at(405 + i * 10),
      meta: { playing: true, course: { title: `${PREFIX} series ${i}`, url: `https://example.org/series/${i}`, track: true, auto: true, kind: 'show', image: 'https://127.0.0.1/cover.png' } },
    })
    assert.equal((await post({ segments: Array.from({ length: 8 }, (_, i) => auto(i)) })).status, 200)
    const items = await added()
    assert.equal(items.length, 5)
    assert.ok(items.every((i) => i.image == null))
    // Pressing "Track this" is not limited.
    assert.equal((await post({ courses: [{ domain: 'example.org', path: '/mine', title: `${PREFIX} mine`, url: 'https://example.org/mine', kind: 'course' }] })).status, 200)
    assert.equal((await added()).length, 6)
  })

  await t.test('time on a library item and on an episode counts overlapping stretches once', async () => {
    const url = 'https://example.org/series/overlap'
    const seg = (i: number) => ({
      id: `${PREFIX}-ov-${i}`, source: 'browser', domain: 'example.org', path: '/watch/1', title: 'ep', start: at(900), end: at(910),
      meta: { playing: true, course: { title: `${PREFIX} overlap`, url, track: true, kind: 'show', episode: { episode: 'E1', number: 1, season: 1, duration: 1500, position: 600 } } },
    })
    assert.equal((await post({ segments: Array.from({ length: 5 }, (_, i) => seg(i)) })).status, 200)
    const [item] = await db.select().from(schema.learningItems).where(and(eq(schema.learningItems.userId, user.id), eq(schema.learningItems.title, `${PREFIX} overlap`)))
    assert.equal(item.minutesLogged, 10, `minutesLogged was ${item.minutesLogged}, five copies of one 10-minute stretch are 10`)
    const [ep] = await db.select().from(schema.libraryEpisodes).where(eq(schema.libraryEpisodes.itemId, item.id))
    assert.equal(ep.watchedSec, 600, `watchedSec was ${ep.watchedSec}`)
    await db.delete(schema.libraryEpisodes).where(eq(schema.libraryEpisodes.itemId, item.id))
  })
})
