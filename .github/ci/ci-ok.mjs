// The one required status check. Passes only when every job it waits for succeeded.
//   NEEDS='${{ toJSON(needs) }}' node .github/ci/ci-ok.mjs [job-that-may-skip ...]
// A job may be skipped only when it is named on the command line (dependency-review runs on pull requests only).
// Anything else (failure, cancelled, or a skip nobody expected) fails, so a job that silently stopped running is caught.
const needs = JSON.parse(process.env.NEEDS ?? 'null')
if (!needs || typeof needs !== 'object' || !Object.keys(needs).length) {
  console.error('ci-ok: NEEDS is empty; pass toJSON(needs) from the workflow')
  process.exit(1)
}
const mayskip = new Set(process.argv.slice(2).filter(Boolean)) // an empty argument means none
const bad = Object.entries(needs).filter(([job, { result }]) => !(result === 'success' || (result === 'skipped' && mayskip.has(job))))
for (const [job, { result }] of Object.entries(needs)) console.log(`${bad.some(([b]) => b === job) ? '✗' : '✓'} ${job}: ${result}`)
if (bad.length) {
  console.error(`ci-ok: ${bad.map(([job, { result }]) => `${job} ${result}`).join(', ')}`)
  process.exit(1)
}
