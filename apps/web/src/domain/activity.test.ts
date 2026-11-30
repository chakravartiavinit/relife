import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BROWSER_APPS, classify } from './activity'

test('classify sorts sites, apps and YouTube videos into kinds of time', () => {
  assert.equal(classify({ domain: 'app.100xdevs.com' }), 'learning')
  assert.equal(classify({ domain: 'www.boot.dev' }), 'learning')
  assert.equal(classify({ domain: 'github.com' }), 'work')
  assert.equal(classify({ domain: 'x.com' }), 'social')
  assert.equal(classify({ domain: 'www.netflix.com' }), 'entertainment')
  assert.equal(classify({ domain: 'mail.google.com' }), 'communication')
  assert.equal(classify({ domain: 'blinkit.com' }), 'shopping')
  assert.equal(classify({ domain: 'example.org' }), 'other')
  assert.equal(classify({ domain: 'youtube.com', title: 'System Design Interview: Rate Limiter' }), 'learning')
  assert.equal(classify({ domain: 'youtube.com', title: 'Week 4 live', channel: 'Harkirat Singh' }), 'learning')
  assert.equal(classify({ domain: 'youtube.com', title: 'Funniest cat fails 2026' }), 'entertainment')
  assert.equal(classify({ app: 'Cursor' }), 'work')
  assert.equal(classify({ app: 'Slack' }), 'communication')
  assert.equal(classify({ app: 'Spotify' }), 'entertainment')
  assert.equal(classify({ app: 'Finder' }), 'other')
  assert.ok(BROWSER_APPS.test('Google Chrome') && !BROWSER_APPS.test('Safari'))
  // Your rules win, and cover subdomains.
  const rules = new Map([['crunchyroll.com', 'entertainment' as const], ['youtube.com', 'learning' as const]])
  assert.equal(classify({ domain: 'beta.crunchyroll.com' }, rules), 'entertainment')
  assert.equal(classify({ domain: 'youtube.com', title: 'Funny cats' }, rules), 'learning')
})

test('activity: rules for Mac apps, by name', async () => {
  const { classify, appKey } = await import('./activity')
  const rules = new Map([[appKey('T3 Code (Beta)'), 'work' as const]])
  assert.equal(classify({ app: 'T3 Code (Beta)' }, rules), 'work')
  assert.equal(classify({ app: 'Some New App' }, rules), 'other')
  assert.equal(classify({ app: 'T3 Code (Beta)', domain: 'example.com' }, rules), 'other') // a site's own rules come first
})

test('activity: page titles without unread counts and site names', async () => {
  const { pageTitle } = await import('./activity')
  assert.equal(pageTitle('(402) The Traders Battle Finale || Episode 4 - YouTube', 'youtube.com'), 'The Traders Battle Finale || Episode 4')
  assert.equal(pageTitle('(405) YouTube', 'youtube.com'), null)
  assert.equal(pageTitle('WhatsApp', 'WhatsApp'), null)
  assert.equal(pageTitle('Pull request #12 · relife', 'github.com'), 'Pull request #12 · relife')
  assert.equal(pageTitle(null, 'x.com'), null)
})

test('coveredSeconds counts overlapping stretches of one source once, and never more than a day', async () => {
  const { coveredSeconds } = await import('./activity')
  const at = (m: number) => new Date(Date.UTC(2026, 0, 1) + m * 60_000)
  const row = (min: number, minutes: number, source = 'browser', kind: 'learning' | 'work' = 'learning') => ({ kind, source, startedAt: at(min), seconds: minutes * 60 })
  // Separate and touching stretches add up; an overlap counts once.
  assert.equal(coveredSeconds([row(0, 10), row(10, 5), row(30, 5)]).get('learning'), 20 * 60)
  assert.equal(coveredSeconds([row(0, 60), row(30, 60), row(10, 5)]).get('learning'), 90 * 60)
  // 500 stretches of 6 hours that all start within a minute are worth about 6 hours, not 3,000.
  const flood = Array.from({ length: 500 }, (_, i) => ({ kind: 'learning' as const, source: 'browser', startedAt: new Date(at(0).getTime() + i * 100), seconds: 6 * 3600 }))
  assert.ok(coveredSeconds(flood).get('learning')! <= 6 * 3600 + 60)
  // Back to back, they still can't pass a day.
  const chain = Array.from({ length: 500 }, (_, i) => row(i * 360, 360))
  assert.equal(coveredSeconds(chain).get('learning'), 86_400)
  // Other kinds and sources are counted on their own.
  assert.equal(coveredSeconds([row(0, 10), row(0, 10, 'browser', 'work'), row(0, 10, 'mac')]).get('learning'), 20 * 60)
  assert.equal(coveredSeconds([]).size, 0)
})

test('onSite: a cover counts as the page\'s own only on the same site', async () => {
  const { onSite } = await import('./activity')
  assert.ok(onSite('https://img.crunchyroll.com/a.png', 'beta.crunchyroll.com'))
  assert.ok(onSite('https://www.crunchyroll.com/a.png', 'crunchyroll.com'))
  assert.ok(onSite('https://cdn.bbc.co.uk/a.png', 'news.bbc.co.uk'))
  assert.ok(!onSite('https://attacker.example/a.png', 'crunchyroll.com'))
  assert.ok(!onSite('https://crunchyroll.com.attacker.example/a.png', 'crunchyroll.com'))
  assert.ok(!onSite('https://other.co.uk/a.png', 'news.bbc.co.uk'))
  assert.ok(!onSite('javascript:alert(1)', 'crunchyroll.com'))
  assert.ok(!onSite('not a url', 'crunchyroll.com'))
})

test('coveredSpan: an item or episode counts overlapping stretches once, with no daily cap', async () => {
  const { coveredSpan } = await import('./activity')
  const at = (m: number) => new Date(Date.UTC(2026, 0, 1) + m * 60_000)
  const row = (min: number, minutes: number) => ({ startedAt: at(min), seconds: minutes * 60 })
  assert.equal(coveredSpan([]), 0)
  assert.equal(coveredSpan([row(0, 10), row(0, 10), row(5, 10)]), 15 * 60)
  assert.equal(coveredSpan([row(0, 10), row(20, 10)]), 20 * 60)
  // Many days of watching add up past 24 hours.
  assert.equal(coveredSpan(Array.from({ length: 5 }, (_, i) => row(i * 1440, 360))), 5 * 360 * 60)
})

test('coverAllowed: a cover the page picked must be on its own site or a known image host', async () => {
  const { coverAllowed } = await import('./activity')
  assert.ok(coverAllowed('https://img.crunchyroll.com/a.png', 'beta.crunchyroll.com'))
  assert.ok(coverAllowed('https://occ-0-1-2.1.nflxso.net/dnm/api/a.jpg', 'netflix.com'))
  assert.ok(coverAllowed('https://m.media-amazon.com/images/a.jpg', 'primevideo.com'))
  assert.ok(coverAllowed('https://i.ytimg.com/vi/x/hq.jpg', 'youtube.com'))
  assert.ok(!coverAllowed('http://m.media-amazon.com/images/a.jpg', 'primevideo.com'), 'https only for a known host')
  assert.ok(!coverAllowed('https://attacker.example/a.png', 'netflix.com'))
  assert.ok(!coverAllowed('https://nflxso.net.attacker.example/a.png', 'netflix.com'))
  assert.ok(!coverAllowed('https://notnflxso.net/a.png', 'netflix.com'))
  assert.ok(!coverAllowed('https://d111.cloudfront.net/a.png', 'netflix.com'), 'a shared CDN is not a known image host')
  assert.ok(!coverAllowed('not a url', 'netflix.com'))
})
