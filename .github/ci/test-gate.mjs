// Runs a node:test command and fails when it passed for the wrong reason.
//   node .github/ci/test-gate.mjs [--no-skips] -- <command> [args...]
// Fails when the command fails, when no test ran at all (a glob that matched nothing), or, with --no-skips, when any
// test was skipped (an integration test whose RELIFE_*_INTEGRATION flag or tool is missing reports "skipped", not "fail").
import { spawn } from 'node:child_process'

const args = process.argv.slice(2)
const sep = args.indexOf('--')
if (sep < 0 || sep === args.length - 1) {
  console.error('usage: test-gate.mjs [--no-skips] -- <command> [args...]')
  process.exit(2)
}
const noSkips = args.slice(0, sep).includes('--no-skips')
const [cmd, ...rest] = args.slice(sep + 1)

let out = ''
const child = spawn(cmd, rest, { stdio: ['inherit', 'pipe', 'pipe'] })
for (const [from, to] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
  from.on('data', (chunk) => {
    out += chunk
    to.write(chunk)
  })
}
child.on('error', (err) => {
  console.error(`test-gate: ${err.message}`)
  process.exit(1)
})
child.on('close', (code, signal) => {
  // Summary lines: spec reporter "ℹ tests 12", TAP "# tests 12". An npm --workspaces run prints one per workspace.
  const plain = out.replace(/\x1b\[[0-9;]*m/g, '')
  const sum = (key) => [...plain.matchAll(new RegExp(`^(?:ℹ|#) ${key} (\\d+)$`, 'gm'))].reduce((n, m) => n + Number(m[1]), 0)
  const tests = sum('tests')
  const skipped = sum('skipped')
  const problems = []
  if (code !== 0) problems.push(signal ? `the command was killed (${signal})` : `the command exited ${code}`)
  if (tests === 0) problems.push('no tests ran')
  if (noSkips && skipped > 0) problems.push(`${skipped} test(s) skipped; set the missing flag or install the missing tool`)
  if (problems.length) {
    console.error(`test-gate: ${problems.join('; ')}`)
    process.exit(1)
  }
  console.log(`test-gate: ${tests} tests, ${skipped} skipped`)
})
