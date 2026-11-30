import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { ZodType } from 'zod'
import * as contract from './index'

// Every fixture is <Schema>.<case>.json and must parse with that schema. The Swift tests decode the same files,
// so a schema change that breaks a fixture fails here first, then fails `swift test` until the Swift models match.

const dir = new URL('../fixtures/', import.meta.url)
const schemas: Record<string, ZodType> = {
  TodayView: contract.TodayView, TodayAction: contract.TodayAction, TodayActionResult: contract.TodayActionResult,
  ActivityBatch: contract.ActivityBatch, Hello: contract.Hello, Me: contract.Me, DeviceInfo: contract.DeviceInfo,
  PairRequestStart: contract.PairRequestStart, PairRequestStarted: contract.PairRequestStarted, PairPoll: contract.PairPoll,
  PairRedeem: contract.PairRedeem, DeviceList: contract.DeviceList, DeviceRename: contract.DeviceRename, PairRedeemResult: contract.PairRedeemResult, Event: contract.Event, ApiError: contract.ApiError, Pack: contract.Pack,
  HealthBatch: contract.HealthBatch, HealthIngestResult: contract.HealthIngestResult, PushAction: contract.PushAction, PushActionResult: contract.PushActionResult,
  PairJoin: contract.PairJoin, PairJoinResult: contract.PairJoinResult, PartyMemberView: contract.PartyMemberView, PartyView: contract.PartyView,
}
const files = readdirSync(dir).filter((f) => f.endsWith('.json'))

test('every schema has a fixture', () => {
  const covered = new Set(files.map((f) => f.split('.')[0]))
  for (const name of Object.keys(schemas)) assert.ok(covered.has(name), `no fixture for ${name}`)
})

for (const file of files) {
  test(`fixture ${file}`, () => {
    const name = file.split('.')[0]
    const schema = schemas[name]
    assert.ok(schema, `${file}: unknown schema ${name}`)
    const parsed = schema.safeParse(JSON.parse(readFileSync(new URL(file, dir), 'utf8')))
    assert.ok(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues))
  })
}

test('the schemas reject what they should', () => {
  assert.equal(contract.PairRedeem.safeParse({ kind: 'mac' }).success, false, 'redeem needs a secret or a code')
  assert.equal(contract.PairPoll.safeParse({ status: 'approved' }).success, false, 'approved carries the device')
  assert.equal(contract.TodayAction.safeParse({ action: 'log', text: '  ' }).success, false)
  assert.equal(contract.TodayAction.safeParse({ action: 'add', scheduleId: 'nope', amount: 1 }).success, false)
  assert.equal(contract.Hello.safeParse({ app: 'other' }).success, false)
  assert.equal(contract.ApiError.safeParse({ ok: false, error: { code: 'teapot', message: '' } }).success, false)
  const day = { date: '2026-11-12', steps: 100 }
  assert.equal(contract.HealthBatch.safeParse({ source: 'health-connect', days: [{ ...day, date: '12/11/2026' }] }).success, false, 'a bad date')
  assert.equal(contract.HealthBatch.safeParse({ source: 'health-connect', days: [{ ...day, steps: -1 }] }).success, false, 'steps below 0')
  assert.equal(contract.HealthBatch.safeParse({ source: 'fitbit', days: [] }).success, false, 'only Health Connect')
  assert.equal(contract.HealthBatch.safeParse({ source: 'health-connect', days: Array.from({ length: 61 }, () => day) }).success, false, 'at most 60 days')
  assert.equal(contract.PushAction.safeParse({ id: 'nope', action: 'r:d:1' }).success, false)
  assert.equal(contract.PairRedeem.safeParse({ secret: 's', scopes: [] }).success, false, 'scopes cannot be empty')
})

test('a health day fills in an empty exercise list', () => {
  assert.deepEqual(contract.HealthDay.parse({ date: '2026-11-12' }), { date: '2026-11-12', exercise: [] })
})

test('an empty activity batch fills in empty lists', () => {
  assert.deepEqual(contract.ActivityBatch.parse({}), { segments: [], courses: [], rules: [] })
})

test('an activity batch refuses numbers a database column cannot hold, loose dates and an over-long pairing secret', () => {
  const seg = { id: 'a', source: 'browser', domain: 'example.org', start: 1794474000000, end: '2026-11-12T09:12:30.000Z' }
  const withCourse = (course: object) => ({ segments: [{ ...seg, meta: { course: { title: 'T', ...course } } }] })
  assert.equal(contract.ActivityBatch.safeParse({ segments: [seg] }).success, true)
  assert.equal(contract.ActivityBatch.safeParse(withCourse({ done: 4, total: 12 })).success, true)
  assert.equal(contract.ActivityBatch.safeParse(withCourse({ done: 0, total: 99_999_999_999 })).success, false, 'total past 100,000')
  assert.equal(contract.ActivityBatch.safeParse(withCourse({ done: 0.5, total: 12 })).success, false, 'a fraction')
  assert.equal(contract.ActivityBatch.safeParse(withCourse({ done: -1 })).success, false, 'below 0')
  const popup = { domain: 'example.org', title: 'T', url: 'https://example.org/c' }
  assert.equal(contract.ActivityBatch.safeParse({ courses: [{ ...popup, total: 2_147_483_648 }] }).success, false, 'popup course total')
  assert.equal(contract.ActivityBatch.safeParse({ segments: [{ ...seg, start: 'yesterday' }] }).success, false, 'a word for a date')
  assert.equal(contract.ActivityBatch.safeParse({ segments: [{ ...seg, end: 1.5 }] }).success, false, 'a fractional epoch')
  assert.equal(contract.ActivityBatch.safeParse({ segments: [{ ...seg, end: '2026-11-12T09:12:30+05:30' }] }).success, true, 'an offset is fine')
  assert.equal(contract.PairRedeem.safeParse({ secret: 's'.repeat(201) }).success, false, 'a secret past 200 characters')
  // Episode length and position land in integer columns: a fraction would be a 500 that wedges the queue.
  const episode = (e: object) => withCourse({ episode: { episode: 'E1', number: 1, ...e } })
  assert.equal(contract.ActivityBatch.safeParse(episode({ duration: 3000, position: 1200 })).success, true)
  assert.equal(contract.ActivityBatch.safeParse(episode({ duration: 1500.5 })).success, false, 'a fractional duration')
  assert.equal(contract.ActivityBatch.safeParse(episode({ position: 0.4 })).success, false, 'a fractional position')
  assert.equal(contract.ActivityBatch.safeParse(episode({ position: 86_401 })).success, false, 'past a day')
})

test('a pack refuses a newer version, a money tracker, an http link and too many goals', () => {
  const base = JSON.parse(readFileSync(new URL('Pack.minimal.json', dir), 'utf8'))
  assert.equal(contract.Pack.safeParse(base).success, true)
  const newer = contract.parsePack(JSON.stringify({ ...base, version: 2 }))
  assert.deepEqual(newer, { ok: false, error: 'Made by a newer version' })
  assert.equal(contract.Pack.safeParse({ ...base, trackers: [{ slug: 'spend', name: 'Spend', area: 'wealth', kind: 'money' }] }).success, false)
  assert.equal(contract.Pack.safeParse({ ...base, homepage: 'http://example.com' }).success, false)
  assert.equal(contract.Pack.safeParse({ ...base, homepage: 'https://example.com/pack' }).success, true)
  const goal = { key: 'g', title: 'G', area: 'skills', measure: { checkIn: 'Hours' }, direction: 'up', target: 5, weeks: 6, cadence: 'weekly' }
  assert.equal(contract.Pack.safeParse({ ...base, goals: [goal, goal, goal, goal] }).success, false)
  assert.equal(contract.Pack.safeParse({ ...base, goals: [{ ...goal, weeks: 2 }] }).success, false)
  assert.equal(contract.parsePack('nope').ok, false)
  assert.equal(contract.parsePack(' '.repeat(70_000)).ok, false)
})

test('a party view lists only what a member ticked, and rejects extra shapes', () => {
  const none = { id: 'm1', you: false, status: 'active', name: null, level: null, streak: null, today: null, quests: null, achievements: null, week: { onTrack: false, days: null } }
  assert.equal(contract.PartyMemberView.safeParse(none).success, true, 'a member who shares nothing')
  assert.equal(contract.PartyMemberView.safeParse({ ...none, quests: [120] }).success, false, 'a quest is a percentage')
  assert.equal(contract.PartyMemberView.safeParse({ ...none, today: { done: -1, total: 2 } }).success, false)
  // Unknown keys are stripped, so a loader that adds a private field never lets it through the schema.
  assert.deepEqual(Object.keys(contract.PartyMemberView.parse({ ...none, notes: 'private', email: 'a@b.c' })).sort(), Object.keys(none).sort())
  assert.equal(contract.PartyShare.safeParse({ name: true }).success, false, 'every tick is explicit')
  assert.equal(contract.PairJoin.safeParse({ secret: 'short', name: 'A' }).success, false)
  assert.equal(contract.PairJoin.safeParse({ secret: 'x'.repeat(43), name: '  ' }).success, false, 'a name is needed')
})
