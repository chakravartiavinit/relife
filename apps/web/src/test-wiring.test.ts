import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

// An integration test that is not wired into `test:integration` never fails: without its RELIFE_*_INTEGRATION flag it
// reports "skipped", and a file outside the script's globs is not even loaded. These checks keep the script complete.
// (The test-gate in CI also fails the integration job on any skip; this catches it before a push.)
const scripts: Record<string, string> = JSON.parse(readFileSync('package.json', 'utf8')).scripts
const integration = scripts['test:integration']
const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .map((f) => `src/${f.replaceAll('\\', '/')}`)
  .filter((f) => f.endsWith('.integration.test.ts'))
  .sort()

/** `src/core/*.integration.test.ts` as a regex (`*` stays inside one folder, like the shell). */
const globs = (integration.match(/src\/\S+\.integration\.test\.ts/g) ?? []).map(
  (g) => new RegExp(`^${g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*')}$`),
)

test('every *.integration.test.ts is loaded by test:integration', () => {
  assert.ok(files.length > 0, 'found no integration tests: the folder scan is broken')
  const missed = files.filter((f) => !globs.some((g) => g.test(f)))
  assert.deepEqual(missed, [], `add their folder to "test:integration" in apps/web/package.json`)
})

test('every RELIFE_*_INTEGRATION flag an integration test reads is set by test:integration', () => {
  const read = new Set(files.flatMap((f) => readFileSync(f, 'utf8').match(/RELIFE_[A-Z_]+_INTEGRATION/g) ?? []))
  const set = new Set(integration.match(/RELIFE_[A-Z_]+_INTEGRATION(?==1\b)/g) ?? [])
  assert.deepEqual([...read].filter((flag) => !set.has(flag)).sort(), [], `add FLAG=1 to "test:integration" in apps/web/package.json`)
})

test('the unit test script finds test files by search, not by a folder list', () => {
  assert.match(scripts.test, /\$\(find src /, 'a fixed folder list silently drops tests in new folders')
})
