// Proves that every check CI and the git hooks run can fail. Each case breaks one thing in a throwaway copy of the
// working tree and asserts that the matching check exits non-zero for that reason (its message), so a check that was
// wired wrong, skipped or weakened shows up here instead of passing quietly on a broken PR.
//   npm run ci:selftest                       the fast cases (CI runs these on every PR)
//   CI_SELFTEST_NATIVE=1 npm run ci:selftest  adds the Swift and Gradle cases (needs Docker; minutes, not seconds)
//   CI_SELFTEST_STRICT=1                      a missing tool (actionlint, Docker) fails the case instead of skipping it
//   CI_SELFTEST_KEEP=1                        keeps the copy and prints where it is
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const repo = resolve(import.meta.dirname, '../..')
const strict = process.env.CI_SELFTEST_STRICT === '1'
const native = process.env.CI_SELFTEST_NATIVE === '1'
const SLOW = { timeout: 15 * 60_000 }
let box = ''

// --- the throwaway copy ------------------------------------------------------------------------------------------

before(() => {
  box = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), 'relife-selftest-'))
  const files = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], { cwd: repo, encoding: 'utf8' }).split('\0')
  for (const f of new Set(files)) {
    if (!f || !existsSync(join(repo, f))) continue
    mkdirSync(dirname(join(box, f)), { recursive: true })
    cpSync(join(repo, f), join(box, f))
  }
  // Installed packages are shared, not copied. Workspace links in node_modules (@relife/contract, ...) still point at
  // the REAL packages, not the copy: a case that breaks a package's exports for the apps that import it would not be
  // seen. Cases that break a package run that package's own script instead.
  for (const d of ['.', ...['apps', 'packages'].flatMap((p) => readdirSync(join(repo, p)).map((n) => `${p}/${n}`))]) {
    if (existsSync(join(repo, d, 'node_modules')) && existsSync(join(box, d))) symlinkSync(join(repo, d, 'node_modules'), join(box, d, 'node_modules'))
  }
  cpSync(join(repo, '.env.example'), join(box, '.env')) // what CI does; the unit tests read ../../.env
  git('init', '-q', '-b', 'work')
  // The node_modules links are symlinks, which the `node_modules/` rule (folders only) does not ignore.
  appendFileSync(join(box, '.git/info/exclude'), 'node_modules\n')
  git('add', '-A')
  git('commit', '-qm', 'base')
  git('tag', 'base')
})

after(() => {
  if (process.env.CI_SELFTEST_KEEP === '1') console.log(`selftest copy kept at ${box}`)
  else if (box) rmSync(box, { recursive: true, force: true })
})

function git(...args) {
  return execFileSync('git', ['-c', 'user.name=selftest', '-c', 'user.email=selftest@example.invalid', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: box, encoding: 'utf8' })
}

/** Back to the copy as it was before any case. */
function fresh() {
  git('checkout', '-q', '-f', 'work') // a case may have left a detached HEAD
  git('reset', '-q', '--hard', 'base')
  git('clean', '-qfd')
}

function write(file, text) {
  mkdirSync(dirname(join(box, file)), { recursive: true })
  writeFileSync(join(box, file), text)
}

function edit(file, change) {
  const before = readFileSync(join(box, file), 'utf8')
  const after = change(before)
  assert.notEqual(after, before, `the mutation did not change ${file}`)
  writeFileSync(join(box, file), after)
}

function commit(...forced) {
  if (forced.length) git('add', '-f', ...forced)
  git('add', '-A')
  git('commit', '-qm', 'change')
}

/** Runs a command in the copy. DATABASE_URL is dropped so .env decides, like on a fresh CI runner. */
function run(cmd, args, { cwd = '.', env = {}, input = '' } = {}) {
  const base = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' }
  delete base.DATABASE_URL
  // Set by this runner; a nested `node --test` that sees it runs no files and passes.
  delete base.NODE_TEST_CONTEXT
  // spawnSync blocks the event loop, so node:test's timeout cannot fire during it: the child gets its own limit.
  const r = spawnSync(cmd, args, { cwd: join(box, cwd), env: { ...base, ...env }, input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 14 * 60_000, killSignal: 'SIGKILL' })
  return { code: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? r.error.message : ''}` }
}

const tail = (out) => out.slice(-4000)

function fails(r, why) {
  assert.notEqual(r.code, 0, `expected a failure, but it passed:\n${tail(r.out)}`)
  for (const re of [why].flat()) assert.match(r.out, re, `it failed, but not for the expected reason:\n${tail(r.out)}`)
}

function passes(r) {
  assert.equal(r.code, 0, `expected a pass:\n${tail(r.out)}`)
}

function hasTool(name) {
  return spawnSync('sh', ['-c', `command -v ${name}`]).status === 0
}

/** Skips a case whose tool is missing, or fails it under CI_SELFTEST_STRICT. */
function need(t, tool, why = `${tool} is not installed`) {
  if (hasTool(tool)) return true
  if (strict) assert.fail(`${why} (CI_SELFTEST_STRICT=1)`)
  t.skip(why)
  return false
}

const brandName = () => JSON.parse(readFileSync(join(repo, 'packages/brand/brand.json'), 'utf8')).legacyNames[0]

// --- hygiene: the pre-commit rules over a PR's commits -----------------------------------------------------------

const precommit = () => run('sh', ['.githooks/pre-commit', 'HEAD~1...HEAD'])

test('pre-commit: a harmless change passes (control)', () => {
  fresh()
  write('docs/selftest-note.md', 'Nothing secret here.\n')
  commit()
  passes(precommit())
})

test('pre-commit: an env file in the diff fails', () => {
  fresh()
  write('apps/web/.env.local', 'DATABASE_URL=postgres://example\n')
  commit('apps/web/.env.local')
  fails(precommit(), /env files hold secrets/)
})

test('pre-commit: a file under data/ fails (by the data/ rule, not the *.key one)', () => {
  fresh()
  write('data/notes.txt', 'not a real key\n')
  commit('data/notes.txt')
  fails(precommit(), /data\/notes\.txt: data\/ holds the encryption key/)
})

test('pre-commit: an iCloud duplicate fails', () => {
  fresh()
  write('apps/web/src/routes 2.ts', 'export {}\n')
  commit('apps/web/src/routes 2.ts') // .gitignore hides these; the hook catches a forced add
  fails(precommit(), /iCloud sync duplicate/)
})

test('pre-commit: a file over 2 MB fails', () => {
  fresh()
  write('docs/huge.txt', 'a'.repeat(3 * 1024 * 1024))
  commit()
  fails(precommit(), /over the 2 MB limit/)
})

test('pre-commit: a token in an added line fails', () => {
  fresh()
  // Built at run time, so this file never holds a string the hook would block.
  write('apps/web/src/leak.ts', `export const token = '${'gh' + 'p_' + 'A1b2C3d4'.repeat(5)}'\n`)
  commit()
  fails(precommit(), /possible secret/)
})

// --- hygiene: generated files and versions -----------------------------------------------------------------------

test('tokens: unchanged passes (control)', () => {
  fresh()
  passes(run('npm', ['run', 'tokens', '--', '--check']))
})

test('tokens: tokens.json changed without `npm run tokens` fails', () => {
  fresh()
  edit('packages/tokens/tokens.json', (s) => s.replace(/oklch\((\d\.\d+)/, (_, l) => `oklch(${(Number(l) > 0.5 ? Number(l) - 0.01 : Number(l) + 0.01).toFixed(3)}`))
  fails(run('npm', ['run', 'tokens', '--', '--check']), /tokens: out of date/)
})

test('tokens: a generated file edited by hand fails', () => {
  fresh()
  appendFileSync(join(box, 'apps/extension/tokens.css'), '/* edited by hand */\n')
  fails(run('npm', ['run', 'tokens', '--', '--check']), /apps\/extension\/tokens\.css/)
})

test('brand: unchanged passes (control)', () => {
  fresh()
  passes(run('npm', ['run', 'brand:check']))
})

test('brand: the product name typed into code fails', () => {
  fresh()
  write('apps/web/src/brand-leak.ts', `export const title = '${brandName()}'\n`)
  commit()
  fails(run('npm', ['run', 'brand:check']), /brand-leak\.ts/)
})

test('brand: a stale generated Brand.swift fails', () => {
  fresh()
  appendFileSync(join(box, 'apps/mac/Sources/ReLifeKit/Brand.swift'), '// edited by hand\n')
  fails(run('npm', ['run', 'brand:check']), /Brand\.swift is out of date/)
})

test('extension: manifest.json and package.json at different versions fails', () => {
  fresh()
  passes(run('node', ['apps/extension/scripts/check-version.mjs']))
  edit('apps/extension/manifest.json', (s) => s.replace(/"version": "[^"]+"/, '"version": "9.9.9"'))
  fails(run('node', ['apps/extension/scripts/check-version.mjs']), /manifest\.json 9\.9\.9 != package\.json/)
})

test('actionlint: a job that needs a missing job fails', (t) => {
  if (!need(t, 'actionlint')) return
  fresh()
  passes(run('actionlint', []))
  appendFileSync(join(box, '.github/workflows/ci.yml'), '\n  orphan:\n    needs: [does-not-exist]\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n')
  fails(run('actionlint', []), /does-not-exist/)
})

test('actionlint: an unquoted shell variable in a run step fails (shellcheck)', (t) => {
  if (!need(t, 'actionlint') || !need(t, 'shellcheck')) return
  fresh()
  appendFileSync(join(box, '.github/workflows/ci.yml'), '\n  orphan:\n    runs-on: ubuntu-latest\n    steps:\n      - run: rm -rf $SOME_DIR/build\n')
  fails(run('actionlint', []), /SC2086/)
})

// --- typecheck ----------------------------------------------------------------------------------------------------

test('typecheck: a type error in a new web folder fails', SLOW, () => {
  fresh()
  write('apps/web/src/zz-selftest/broken.ts', "export const n: number = 'not a number'\n")
  fails(run('npm', ['run', 'typecheck']), [/zz-selftest\/broken\.ts/, /TS2322/])
})

test('typecheck: a type error in a shared package fails the root command', SLOW, () => {
  fresh()
  write('packages/contract/src/zz-broken.ts', "export const n: number = 'not a number'\n")
  fails(run('npm', ['run', 'typecheck']), [/zz-broken\.ts/, /TS2322/])
})

// --- unit tests ---------------------------------------------------------------------------------------------------

test('unit tests: failing tests in a new folder, a .tsx test and a file that throws on import all fail npm test', SLOW, () => {
  fresh()
  const t = "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\n"
  write('apps/web/src/zz-selftest/new-folder.test.ts', `${t}test('selftest new folder', () => assert.equal(1, 2))\n`)
  write('apps/web/src/zz-selftest/view.test.tsx', `${t}test('selftest tsx', () => assert.equal(1 as number, 2))\n`)
  write('apps/web/src/zz-selftest/throws.test.ts', `${t}throw new Error('selftest import crash')\n`)
  fails(run('node', ['.github/ci/test-gate.mjs', '--', 'npm', 'test']), [/selftest new folder/, /selftest tsx/, /selftest import crash/])
})

test('unit tests: a failing test in a shared package fails the root npm test', SLOW, () => {
  fresh()
  write('packages/contract/src/zz-selftest.test.ts', "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\ntest('selftest contract', () => assert.equal(1, 2))\n")
  fails(run('npm', ['test']), /selftest contract/)
})

test('integration wiring: an integration test the script would skip or never load fails npm test', () => {
  fresh()
  passes(run('npx', ['tsx', '--test', 'src/test-wiring.test.ts'], { cwd: 'apps/web' }))
  const body = "import { test } from 'node:test'\ntest('x', { skip: process.env.RELIFE_ZZ_SELFTEST_INTEGRATION !== '1' }, () => {})\n"
  write('apps/web/src/core/zz.integration.test.ts', body)
  write('apps/web/src/zz-newdir/zz.integration.test.ts', body)
  fails(run('npx', ['tsx', '--test', 'src/test-wiring.test.ts'], { cwd: 'apps/web' }), [/RELIFE_ZZ_SELFTEST_INTEGRATION/, /zz-newdir\/zz\.integration\.test\.ts/])
})

// --- the test gate (unit and integration jobs) -------------------------------------------------------------------

test('test gate: failing, skipped and missing tests fail; a clean run passes, colours or not', () => {
  fresh()
  const t = "import { test } from 'node:test'\n"
  write('gate/pass.test.mjs', `${t}test('ok', () => {})\n`)
  write('gate/skip.test.mjs', `${t}test('ok', () => {})\ntest('later', { skip: 'no flag' }, () => {})\n`)
  write('gate/fail.test.mjs', `${t}test('bad', () => { throw new Error('boom') })\n`)
  const gate = (...args) => run('node', ['.github/ci/test-gate.mjs', ...args])
  passes(gate('--', 'node', '--test', 'gate/pass.test.mjs'))
  passes(run('node', ['.github/ci/test-gate.mjs', '--no-skips', '--', 'node', '--test', 'gate/pass.test.mjs'], { env: { FORCE_COLOR: '1', NO_COLOR: '' } }))
  passes(gate('--', 'node', '--test', 'gate/skip.test.mjs'))
  fails(gate('--no-skips', '--', 'node', '--test', 'gate/skip.test.mjs'), /1 test\(s\) skipped/)
  fails(gate('--', 'node', '--test', 'gate/fail.test.mjs'), /the command exited 1/)
  fails(gate('--', 'node', '-e', '0'), /no tests ran/)
  fails(gate('--', 'does-not-exist-selftest'), /test-gate: /)
  fails(gate(), /usage/)
})

// --- build: nothing left behind ----------------------------------------------------------------------------------

test('clean tree: a changed tracked file or a new untracked file fails', () => {
  fresh()
  passes(run('sh', ['.github/ci/assert-clean-tree.sh']))
  appendFileSync(join(box, 'package-lock.json'), '\n')
  fails(run('sh', ['.github/ci/assert-clean-tree.sh']), /package-lock\.json/)
  fresh()
  write('apps/web/src/generated-but-not-committed.ts', 'export {}\n')
  fails(run('sh', ['.github/ci/assert-clean-tree.sh']), /generated-but-not-committed/)
})

// --- the PR range (hygiene) and the Android scope --------------------------------------------------------------

const baseSha = (env) => run('sh', ['.github/ci/base-sha.sh'], { env })

/** main tip B; a PR with c1 (adds a secret) then c2 (harmless); M is GitHub's merge commit of the PR into B. */
function prWithEarlierSecret() {
  fresh()
  const B = git('rev-parse', 'HEAD').trim()
  write('apps/web/.env.local', 'DATABASE_URL=postgres://example\n')
  commit('apps/web/.env.local')
  const c1 = git('rev-parse', 'HEAD').trim()
  write('docs/selftest-note.md', 'unrelated\n')
  commit()
  const c2 = git('rev-parse', 'HEAD').trim()
  git('checkout', '-q', '--detach', B)
  git('merge', '-q', '--no-ff', '-m', 'merge', c2)
  return { B, c1, c2 }
}

test('PR range: a pull_request compares against the base branch, not the previous push', () => {
  const { B, c1 } = prWithEarlierSecret()
  const r = baseSha({ EVENT: 'pull_request', BEFORE: c1 }) // a second push: before is the previous PR head
  passes(r)
  assert.equal(r.out.trim(), B, 'the range starts at the previous push, so the first push is never checked again')
  // So the secret from the first push still fails hygiene after a harmless second push.
  fails(run('sh', ['.githooks/pre-commit', `${r.out.trim()}...HEAD`]), /env files hold secrets/)
})

test('PR range: push uses before; a zero, missing or unknown before falls back to the parent; merge_group its base', () => {
  const { B, c1 } = prWithEarlierSecret()
  const parent = git('rev-parse', 'HEAD^1').trim()
  assert.equal(baseSha({ EVENT: 'push', BEFORE: c1 }).out.trim(), c1)
  assert.equal(baseSha({ EVENT: 'push', BEFORE: '0'.repeat(40) }).out.trim(), parent)
  assert.equal(baseSha({ EVENT: 'push', BEFORE: '' }).out.trim(), parent)
  assert.equal(baseSha({ EVENT: 'push', BEFORE: 'f'.repeat(40) }).out.trim(), parent)
  assert.equal(baseSha({ EVENT: 'merge_group', MERGE_BASE_SHA: B }).out.trim(), B)
})

/** The regex the android job in ci.yml really uses. */
function androidScope() {
  const m = readFileSync(join(box, '.github/workflows/ci.yml'), 'utf8').match(/touches\.sh "\$base" '([^']+)'/)
  assert.ok(m, 'the android job no longer calls touches.sh with a pattern')
  return m[1]
}

test('android scope: app, fixture, token, brand and CI changes run the job; others skip it; a bad base fails', () => {
  const touches = (base) => run('sh', ['.github/ci/touches.sh', base, androidScope()])
  for (const f of ['apps/android/app/src/main/x.kt', 'packages/contract/fixtures/Hello.zz.json', 'packages/tokens/tokens.json', 'packages/brand/brand.json', '.github/ci/zz.sh']) {
    fresh()
    write(f, 'x\n')
    commit()
    const r = touches('HEAD~1')
    assert.equal(r.code, 0, `${f} should run the android job:\n${r.out}`)
  }
  fresh()
  write('docs/zz.md', 'x\n')
  write('packages/contract/src/zz.ts', 'export {}\n')
  commit()
  assert.equal(touches('HEAD~1').code, 1, 'a docs or contract-source change should skip the android job')
  assert.equal(touches('f'.repeat(40)).code, 2, 'an unknown base must fail, not skip')
})

// --- ci-ok: the one required check -------------------------------------------------------------------------------

const ciOk = (needs, ...mayskip) => run('node', ['.github/ci/ci-ok.mjs', ...mayskip], { env: { NEEDS: JSON.stringify(needs) } })
const ok = (...jobs) => Object.fromEntries(jobs.map((j) => [j, { result: 'success' }]))

test('ci-ok: passes only when every job succeeded or skipped where allowed', () => {
  fresh()
  passes(ciOk(ok('typecheck', 'test')))
  passes(ciOk({ ...ok('typecheck'), 'dependency-review': { result: 'skipped' } }, 'dependency-review'))
  fails(ciOk({ ...ok('typecheck'), 'dependency-review': { result: 'skipped' } }, ''), /dependency-review skipped/) // a pull request passes ""
  fails(ciOk({ ...ok('typecheck'), test: { result: 'failure' } }), /test failure/)
  fails(ciOk({ ...ok('typecheck'), build: { result: 'cancelled' } }), /build cancelled/)
  fails(ciOk({ ...ok('test'), typecheck: { result: 'skipped' } }, 'dependency-review'), /typecheck skipped/)
  fails(ciOk({}), /NEEDS is empty/)
  fails(run('node', ['.github/ci/ci-ok.mjs']), /NEEDS is empty/)
})

/** Jobs in a workflow that ci-ok does not wait for: a failure there would not block a merge. */
function ungated(yml) {
  const jobs = [...yml.slice(yml.indexOf('\njobs:')).matchAll(/^ {2}([a-z0-9_-]+):\s*$/gm)].map((m) => m[1])
  const needs = (yml.match(/^ {2}ci-ok:[\s\S]*?^ {4}needs: \[([^\]]*)\]/m)?.[1] ?? '').split(',').map((s) => s.trim())
  return jobs.filter((j) => j !== 'ci-ok' && !needs.includes(j))
}

test('only ci.yml runs on pull requests, so nothing that checks a PR sits outside ci-ok', () => {
  fresh()
  const dir = join(box, '.github/workflows')
  const outside = readdirSync(dir).filter((f) => f !== 'ci.yml' && /^\s*pull_request\b/m.test(readFileSync(join(dir, f), 'utf8').split(/^jobs:/m)[0]))
  assert.deepEqual(outside, [], 'move these checks into ci.yml (a path-filtered workflow cannot be a required check)')
})

test('ci-ok: waits for every job in ci.yml, and a new job left out is caught', () => {
  fresh()
  const yml = readFileSync(join(box, '.github/workflows/ci.yml'), 'utf8')
  assert.deepEqual(ungated(yml), [])
  assert.deepEqual(ungated(yml.replace('\n  ci-ok:', '\n  extra:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo\n\n  ci-ok:')), ['extra'])
})

// --- pre-push: blocks the push when a step fails -----------------------------------------------------------------

/** Runs .githooks/pre-push with npm and npx replaced by stubs: FAIL=<step> makes that step fail. */
function prepush(env = {}) {
  const bin = join(box, '.selftest-bin')
  const tmp = join(box, '.selftest-tmp')
  rmSync(tmp, { recursive: true, force: true })
  mkdirSync(bin, { recursive: true })
  mkdirSync(tmp, { recursive: true })
  writeFileSync(join(bin, 'npm'), '#!/bin/sh\ncase "$*" in\n  *typecheck*) step=typecheck ;;\n  *tokens*) step=tokens ;;\n  *brand*) step=brand ;;\n  test*) step=test ;;\n  *) step=other ;;\nesac\nif [ "$step" = "$FAIL" ]; then echo "stub: $step failed"; exit 1; fi\nexit 0\n')
  writeFileSync(join(bin, 'npx'), '#!/bin/sh\nif [ -n "$DRIZZLE_WRITE" ]; then echo "-- selftest" > drizzle/9999_selftest.sql; fi\nexit 0\n')
  chmodSync(join(bin, 'npm'), 0o755)
  chmodSync(join(bin, 'npx'), 0o755)
  const r = run('sh', ['.githooks/pre-push', 'origin', 'https://example.invalid'], { env: { PATH: `${bin}:${process.env.PATH}`, TMPDIR: tmp, FAIL: '', ...env } })
  return { ...r, leftovers: readdirSync(tmp) }
}

test('pre-push: passes when every step passes and leaves no temp files', () => {
  fresh()
  const r = prepush()
  passes(r)
  assert.deepEqual(r.leftovers, [])
})

for (const [step, why] of [['typecheck', /stub: typecheck failed/], ['tokens', /stub: tokens failed/], ['brand', /stub: brand failed/], ['test', /Tests failed\. Push blocked\./]]) {
  test(`pre-push: a failing ${step} step blocks the push`, () => {
    fresh()
    const r = prepush({ FAIL: step })
    fails(r, why)
    assert.deepEqual(r.leftovers, [], 'the temp log folder was left behind')
  })
}

test('pre-push: a schema change without its migration blocks the push', () => {
  fresh()
  fails(prepush({ DRIZZLE_WRITE: '1' }), /Schema changed/)
})

test('pre-push: an uncommitted migration file blocks the push', () => {
  fresh()
  write('apps/web/drizzle/9998_selftest.sql', '-- selftest\n')
  fails(prepush(), /Uncommitted files in apps\/web\/drizzle/)
})

// --- Android release signing -------------------------------------------------------------------------------------

test('android release: a missing or broken keystore secret fails; a good one is written', () => {
  fresh()
  const out = join(box, '.selftest-release.jks')
  const envFile = join(box, '.selftest-github-env')
  writeFileSync(envFile, '')
  const keystore = (b64) => run('sh', ['apps/android/tools/write-keystore.sh', out], { env: { ANDROID_KEYSTORE_B64: b64, GITHUB_ENV: envFile } })
  fails(keystore(''), /ANDROID_KEYSTORE_B64 secret is not set/)
  fails(keystore('not base64 at all!!'), /not valid base64/)
  assert.equal(existsSync(out), false, 'a broken secret left a keystore file behind')
  passes(keystore(Buffer.from('keystore bytes').toString('base64')))
  assert.equal(readFileSync(out, 'utf8'), 'keystore bytes')
  assert.match(readFileSync(envFile, 'utf8'), /^ANDROID_KEYSTORE_PATH=.*\.selftest-release\.jks$/m)
  unlinkSync(out)
})

test('android release: signing secrets come from the android-release environment, and a tag off main is refused before them', () => {
  fresh()
  const yml = readFileSync(join(box, '.github/workflows/android.yml'), 'utf8')
  assert.match(yml, /^ {4}environment: android-release$/m, 'the release job must use the android-release environment')
  const check = yml.match(/- name: Refuse a tag that is not on main\n {8}run: \|\n((?: {10}.*\n)+)/)
  assert.ok(check, 'the release workflow no longer checks that the tag is on main')
  assert.ok(yml.indexOf('Refuse a tag that is not on main') < yml.indexOf('secrets.ANDROID_'), 'the check must run before any signing secret is used')
  // Run the real script in a tiny repo: one commit on main, one on a side branch.
  const dir = join(box, '.selftest-tag-repo')
  mkdirSync(dir, { recursive: true })
  const g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.hooksPath=/dev/null', ...a], { cwd: dir, encoding: 'utf8' }).trim()
  g('init', '-q', '-b', 'main')
  g('commit', '-q', '--allow-empty', '-m', 'on main')
  const onMain = g('rev-parse', 'HEAD')
  g('update-ref', 'refs/remotes/origin/main', onMain)
  g('commit', '-q', '--allow-empty', '-m', 'only on a side branch')
  const offMain = g('rev-parse', 'HEAD')
  const check_ = (sha) => run('bash', ['-ec', check[1]], { cwd: '.selftest-tag-repo', env: { GITHUB_SHA: sha, GITHUB_REF_NAME: 'android-v9' } })
  passes(check_(onMain))
  fails(check_(offMain), /not on main/)
  rmSync(dir, { recursive: true, force: true })
})

test('compose: the public demo and its database sit on their own network, apart from postgres and ollama', (t) => {
  fresh()
  if (!need(t, 'docker')) return
  const r = run('docker', ['compose', '--profile', 'app', '--profile', 'ai', '--profile', 'demo', 'config', '--format', 'json'])
  passes(r)
  const nets = (name) => Object.keys(JSON.parse(r.out).services[name].networks ?? {}).sort()
  assert.deepEqual(nets('demo'), ['demo'])
  assert.deepEqual(nets('demo-db'), ['demo'])
  for (const name of ['postgres', 'web', 'worker', 'ollama']) assert.ok(!nets(name).includes('demo'), `${name} must not join the demo network`)
})

test('entrypoint: migrate warns while the database password is the default, and only then', () => {
  fresh()
  // The real script with its working directory moved and `tsx` stubbed out, so only the warning is under test.
  write('.selftest-bin/tsx', '#!/bin/sh\nexit 0\n')
  chmodSync(join(box, '.selftest-bin/tsx'), 0o755)
  write('.selftest-bin/entrypoint.sh', readFileSync(join(box, 'docker/entrypoint.sh'), 'utf8').replace('cd /app/apps/web', 'cd /tmp'))
  const migrate = (url) => run('sh', ['.selftest-bin/entrypoint.sh', 'migrate'], { env: { DATABASE_URL: url, PATH: `${join(box, '.selftest-bin')}:${process.env.PATH}` } })
  assert.match(migrate('postgres://relife:relife@postgres:5432/relife').out, /database password is the default/)
  assert.doesNotMatch(migrate(`postgres://relife:${'x'.repeat(8)}@postgres:5432/relife`).out, /default/)
})

test('android: verification-metadata.xml covers aapt2 on Linux, macOS and Windows and trusts source and javadoc jars', () => {
  fresh()
  const xml = readFileSync(join(box, 'apps/android/gradle/verification-metadata.xml'), 'utf8')
  const aapt2 = xml.match(/<component group="com.android.tools.build" name="aapt2" version="([^"]+)">([\s\S]*?)<\/component>/)
  assert.ok(aapt2, 'no aapt2 component in verification-metadata.xml')
  for (const os of ['linux', 'osx', 'windows']) assert.match(aapt2[2], new RegExp(`<artifact name="aapt2-${aapt2[1]}-${os}\\.jar">\\s*<sha256 value="[0-9a-f]{64}"`), `aapt2 ${os} jar is not listed: local builds on that OS would fail verification`)
  assert.match(xml, /<trust file="\.\*-sources\[\.\]jar" regex="true"\/>/)
  assert.match(xml, /<trust file="\.\*-javadoc\[\.\]jar" regex="true"\/>/)
})

// --- native: Swift and Gradle in Docker (CI_SELFTEST_NATIVE=1) ---------------------------------------------------

function docker(t, image, workdir, script, extra = []) {
  if (!native) return t.skip('set CI_SELFTEST_NATIVE=1 to run the Swift and Gradle cases'), null
  if (!need(t, 'docker')) return null
  const cache = join(tmpdir(), 'relife-selftest-cache')
  mkdirSync(join(cache, 'gradle'), { recursive: true })
  mkdirSync(join(cache, 'swift'), { recursive: true })
  // As root: the images install SDK parts into root-owned folders. Ownership goes back to us so the copy can be removed.
  const owner = `${process.getuid()}:${process.getgid()}`
  const wrapped = `${script}; rc=$?; chown -R ${owner} /src /cache; exit $rc`
  return run('docker', ['run', '--rm', '-v', `${box}:/src`, '-v', `${cache}:/cache`, '-w', `/src/${workdir}`, ...extra, image, 'bash', '-c', wrapped])
}

test('mac: a contract fixture the Swift models do not know fails swift test', SLOW, (t) => {
  fresh()
  write('packages/contract/fixtures/SelftestUnknown.basic.json', '{"selftest": true}\n')
  const r = docker(t, 'swift:6.2', '.', 'swift test --package-path apps/mac --scratch-path /cache/swift 2>&1')
  if (r) fails(r, /SelftestUnknown/)
})

test('android: a contract fixture going missing after a passing run fails the unit tests (no stale result)', SLOW, (t) => {
  fresh()
  const script = './gradlew --no-daemon --console=plain testDebugUnitTest || exit 99; rm ../../packages/contract/fixtures/Hello.self-host.json; ./gradlew --no-daemon --console=plain testDebugUnitTest 2>&1'
  const r = docker(t, 'ghcr.io/cirruslabs/android-sdk:36', 'apps/android', script, ['-e', 'GRADLE_USER_HOME=/cache/gradle'])
  if (!r) return
  assert.notEqual(r.code, 99, `the first run, with every fixture, failed:\n${tail(r.out)}`)
  fails(r, /ContractTest/)
})

test('android: a CI release build without the keystore refuses to sign with the debug key', SLOW, (t) => {
  fresh()
  const r = docker(t, 'ghcr.io/cirruslabs/android-sdk:36', 'apps/android', './gradlew --no-daemon -q assembleRelease 2>&1', ['-e', 'GRADLE_USER_HOME=/cache/gradle', '-e', 'CI=true'])
  if (r) fails(r, /Refusing to sign with the debug key/)
})

test('android: a Gradle dependency whose checksum does not match gradle/verification-metadata.xml fails the build', SLOW, (t) => {
  fresh()
  const file = join(box, 'apps/android/gradle/verification-metadata.xml')
  assert.ok(existsSync(file), 'apps/android/gradle/verification-metadata.xml is missing')
  const xml = readFileSync(file, 'utf8')
  const tampered = xml.replace(/(<sha256 value=")[0-9a-f]{64}"/, `$1${'0'.repeat(64)}"`)
  assert.notEqual(tampered, xml)
  writeFileSync(file, tampered)
  const r = docker(t, 'ghcr.io/cirruslabs/android-sdk:36', 'apps/android', './gradlew --no-daemon --console=plain assembleDebug 2>&1', ['-e', 'GRADLE_USER_HOME=/cache/gradle'])
  if (r) fails(r, /Dependency verification failed/)
})
