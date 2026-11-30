// End-to-end check of the waitlist against a running dev server with EMAIL_DRIVER=console.
//   NODE_ENV=development npm run dev -w apps/site > /var/tmp/site-dev.log 2>&1 &
//   node --env-file=apps/site/.env.local apps/site/scripts/e2e.mjs /var/tmp/site-dev.log [--shots dir]
// It empties the site database first (SITE_DATABASE_URL), so only point it at a local one.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import postgres from 'postgres'

const BASE = process.env.E2E_BASE ?? 'http://127.0.0.1:3040'
const logPath = process.argv[2]
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null
const dbUrl = process.env.SITE_DATABASE_URL
assert(logPath && dbUrl, 'usage: e2e.mjs <dev-server-log> [--shots dir]; SITE_DATABASE_URL must be set')
assert(/localhost|127\.0\.0\.1/.test(dbUrl), 'refusing to empty a non-local database')
const sql = postgres(dbUrl)
const step = (m) => console.log(`✓ ${m}`)

// The console driver prints the link in the server log. Wait for the newest mail to an address.
async function mailLink(to, after = 0) {
  for (let i = 0; i < 50; i++) {
    const chunks = readFileSync(logPath, 'utf8').split('[email:console]').slice(1)
    const mine = chunks.map((c, n) => ({ c, n })).filter(({ c, n }) => n >= after && c.includes(`to=${to} `))
    const last = mine.at(-1)
    const m = last?.c.match(/https?:\/\/[^\s]+\/w\/([A-Za-z0-9_-]+)/)
    if (m) return { token: m[1], url: `${BASE}/w/${m[1]}`, count: chunks.length, subject: last.c.match(/subject="([^"]+)"/)?.[1] }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`no email to ${to}`)
}
const mailCount = () => readFileSync(logPath, 'utf8').split('[email:console]').length - 1

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const ctxFor = (ip, extra = {}) => browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': ip }, viewport: { width: 1440, height: 900 }, ...extra })
const shot = async (page, name, opts = {}) => { if (shots) await page.screenshot({ path: `${shots}/site-${name}.png`, ...opts }) }

// The 2-minute per-email limit lives in two places: send attempts and the link's issue time.
const liftEmailLimit = async () => { await sql`delete from waitlist_attempts where kind = 'send'`; await sql`update waitlist_signups set token_issued_at = now() - interval '5 minutes'` }

async function join(page, email, { chips = false } = {}) {
  const form = page.locator('form.wl').first()
  await form.getByLabel('Email').fill(email)
  if (chips) {
    await page.waitForTimeout(400)
    await form.getByRole('button', { name: 'Health', exact: true }).click()
    await form.getByRole('button', { name: 'Skills', exact: true }).click()
    await form.getByRole('button', { name: 'Mac', exact: true }).click()
  }
  await form.getByRole('button', { name: 'Join the waitlist' }).click()
}

try {
  await sql`truncate waitlist_signups, waitlist_attempts restart identity cascade`
  // Twelve confirmed people ahead, so a 10-spot jump is visible.
  for (let i = 1; i <= 12; i++) {
    await sql`insert into waitlist_signups (email, status, token_hash, ref_code, consent_version, confirmed_at) values (${`filler${i}@example.org`}, 'confirmed', ${`h${i}`}, ${`FILLER${String(i).padStart(2, '0')}`}, '2026-11', now())`
  }
  step('seeded 12 confirmed rows')

  // --- Form states --------------------------------------------------------------------------------------------
  const ctxA = await ctxFor('10.0.0.1')
  const a = await ctxA.newPage()
  await a.goto(BASE)
  await a.waitForLoadState('networkidle')
  const more = a.locator('.wl-more').first()
  assert.equal(await more.getAttribute('data-open'), 'false', 'chips collapsed before an email is typed')
  await a.locator('form.wl').first().getByLabel('Email').fill('nope')
  await a.locator('form.wl').first().getByRole('button', { name: 'Join the waitlist' }).click()
  await a.getByText('Enter an email like name@example.com').first().waitFor()
  await shot(a, 'form-invalid', { clip: { x: 340, y: 360, width: 760, height: 280 } })
  step('invalid email shows inline message')

  await a.locator('form.wl').first().getByLabel('Email').fill('x@mailinator.com')
  await a.locator('form.wl').first().getByRole('button', { name: 'Join the waitlist' }).click()
  await a.getByText('Please use an email you keep').first().waitFor()
  step('disposable email is refused')

  // Honeypot: looks like success, stores nothing.
  await a.goto(BASE)
  await a.waitForLoadState('networkidle')
  await a.evaluate(() => { document.querySelector('input[name=company]').value = 'ACME' })
  await join(a, 'bot@example.com')
  await a.getByText('Check your inbox to confirm your spot.').first().waitFor()
  assert.equal((await sql`select 1 from waitlist_signups where email = 'bot@example.com'`).length, 0)
  step('honeypot returns the normal state and stores nothing')

  // --- Join A (chips, attribution) ----------------------------------------------------------------------------
  await a.goto(`${BASE}/?utm_source=e2e&utm_campaign=launch`)
  await a.waitForLoadState('networkidle')
  await a.locator('form.wl').first().getByLabel('Email').fill('alice@example.com')
  await a.waitForTimeout(500)
  assert.equal(await more.getAttribute('data-open'), 'true', 'chips reveal after a valid email')
  await shot(a, 'form-chips', { clip: { x: 340, y: 360, width: 760, height: 420 } })
  await join(a, 'alice@example.com', { chips: true })
  await a.getByText('Check your inbox to confirm your spot.').first().waitFor()
  assert.equal(await a.evaluate(() => document.activeElement?.tagName + ':' + document.activeElement?.textContent), 'H3:Check your inbox to confirm your spot.', 'focus moves to the done heading')
  step('focus lands on the done heading after join')
  await shot(a, 'form-done', { clip: { x: 340, y: 360, width: 760, height: 280 } })
  const rowA = (await sql`select * from waitlist_signups where email = 'alice@example.com'`)[0]
  assert.equal(rowA.status, 'pending')
  assert.deepEqual(rowA.interests.sort(), ['health', 'skills'])
  assert.deepEqual(rowA.platforms, ['mac'])
  assert.equal(rowA.source, 'e2e')
  assert.equal(rowA.utm.utm_campaign, 'launch')
  step('join stores pending row with chips, source and utm')

  // Duplicate pending: same UI, and a second confirmation (new token) is sent after the 2-minute limit is lifted.
  const first = await mailLink('alice@example.com')
  assert.match(first.subject, /Confirm your spot/)
  await liftEmailLimit()
  const before = mailCount()
  await a.goto(BASE)
  await a.waitForLoadState('networkidle')
  await join(a, 'alice@example.com')
  await a.getByText('Check your inbox to confirm your spot.').first().waitFor()
  const second = await mailLink('alice@example.com', before)
  assert.notEqual(second.token, first.token)
  step('duplicate pending shows the same state and sends a fresh confirmation')

  // Per-email limit: an immediate retry sends nothing but looks the same.
  const afterSecond = mailCount()
  await a.goto(BASE)
  await a.waitForLoadState('networkidle')
  await join(a, 'alice@example.com')
  await a.getByText('Check your inbox to confirm your spot.').first().waitFor()
  await new Promise((r) => setTimeout(r, 800))
  assert.equal(mailCount(), afterSecond, 'per-email rate limit: no second mail within 2 minutes')
  step('per-email limit sends nothing and looks the same')

  // The old link no longer works (token rotated).
  const stale = await ctxA.newPage()
  await stale.goto(first.url)
  await stale.getByText("This link isn't valid.").waitFor()
  step('replaced token link is invalid')

  // --- Confirm A via the email link ----------------------------------------------------------------------------
  const page = await ctxA.newPage()
  await page.goto(second.url)
  // Opening the link (even with JavaScript on, like a link scanner) confirms nothing; only the button does.
  await page.getByRole('button', { name: 'Confirm my spot' }).waitFor()
  await new Promise((r) => setTimeout(r, 800))
  assert.equal((await sql`select status from waitlist_signups where email = 'alice@example.com'`)[0].status, 'pending', 'opening the link must not confirm')
  await page.getByRole('button', { name: 'Confirm my spot' }).click()
  await page.getByText(/You're #13/).waitFor()
  await shot(page, 'status-desktop', { fullPage: false })
  const refUrl = await page.locator('#ref-url').inputValue()
  const refA = new URL(refUrl).searchParams.get('ref')
  assert.match(refA, /^[A-HJ-NP-Z2-9]{8}$/)
  assert.ok(await page.getByText('Confirmed people ahead of you: 12').isVisible())
  step(`confirmed from the email link: #13, 12 ahead, referral link ?ref=${refA}`)
  const welcome = await mailLink('alice@example.com', afterSecond)
  assert.match(welcome.subject, /on the .* waitlist/)

  // Reloading the status page never changes anything (and a second confirm POST is a no-op).
  await page.reload()
  await page.getByText(/You're #13/).waitFor()
  step('reload is idempotent')

  // Duplicate confirmed: "Here's your spot" mail instead of a confirmation.
  await liftEmailLimit()
  await sql`delete from waitlist_attempts where kind = 'submit'`
  const beforeDup = mailCount()
  await a.goto(BASE)
  await a.waitForLoadState('networkidle')
  await join(a, 'alice@example.com')
  await a.getByText('Check your inbox to confirm your spot.').first().waitFor()
  for (let i = 0; i < 50 && mailCount() === beforeDup; i++) await new Promise((r) => setTimeout(r, 200))
  const dup = readFileSync(logPath, 'utf8').split('[email:console]').slice(1).slice(beforeDup).find((c) => c.includes('to=alice@example.com '))
  assert.match(dup ?? '', /subject="You're already on the/)
  assert.doesNotMatch(dup, /\/w\//, 'a mail to a confirmed address carries no status link')
  step('duplicate confirmed gets a mail without a status link, not a confirmation')
  // A confirmed row keeps its token, so the link from the confirmation mail still works.
  const aliceUrl = second.url

  // --- Referral: B joins through A's link, confirms, A moves up 10 -------------------------------------------
  const ctxB = await ctxFor('10.0.0.2')
  const b = await ctxB.newPage()
  await b.goto(`${BASE}/?ref=${refA}`)
  await b.waitForLoadState('networkidle')
  await join(b, 'bob@example.com')
  await b.getByText('Check your inbox to confirm your spot.').first().waitFor()
  const rowB = (await sql`select * from waitlist_signups where email = 'bob@example.com'`)[0]
  assert.equal(rowB.referred_by, rowA.id)
  // Pending referrals don't count.
  const aPending = await ctxA.newPage()
  await aPending.goto(aliceUrl)
  await aPending.getByText(/You're #13/).waitFor()
  const bobLink = await mailLink('bob@example.com')
  const bp = await ctxB.newPage()
  await bp.goto(bobLink.url)
  await bp.getByRole('button', { name: 'Confirm my spot' }).click()
  await bp.getByText(/You're #14/).waitFor()
  step("B joined through A's link and confirmed as #14")
  await aPending.reload()
  await aPending.getByText(/You're #4/).waitFor()
  assert.ok(await aPending.getByText('Friends joined:').locator('b').first().isVisible())
  assert.equal((await sql`select referral_count from waitlist_signups where email = 'alice@example.com'`)[0].referral_count, 1)
  step('A moved up (#13 to #4: score 3 ties seq 3, which keeps the tie) with 1 friend joined')
  assert.ok(await aPending.getByText('moves you up to').isVisible(), 'copy says "up to 10 places"')
  await shot(aPending, 'status-after-referral')

  // Confirming twice credits once.
  await post(BASE, '/api/waitlist/confirm', bobLink.token)
  assert.equal((await sql`select referral_count from waitlist_signups where email = 'alice@example.com'`)[0].referral_count, 1)
  step('second confirm does not credit again')

  // Self-referral: same IP hash as the referrer is refused however old the referrer's row is.
  await sql`update waitlist_signups set created_at = now() - interval '3 days' where email = 'alice@example.com'`
  await sql`delete from waitlist_attempts where kind = 'submit'`
  const ctxSelf = await ctxFor('10.0.0.1')
  const s = await ctxSelf.newPage()
  await s.goto(`${BASE}/?ref=${refA}`)
  await s.waitForLoadState('networkidle')
  await join(s, 'alias@example.com')
  await s.getByText('Check your inbox to confirm your spot.').first().waitFor()
  assert.equal((await sql`select referred_by from waitlist_signups where email = 'alias@example.com'`)[0].referred_by, null)
  step('same-IP referral is ignored even three days after the referrer joined')

  // Same mailbox under another alias (+tag) from another network: no credit.
  const ctxAlias = await ctxFor('10.0.0.11')
  const al = await ctxAlias.newPage()
  await al.goto(`${BASE}/?ref=${refA}`)
  await al.waitForLoadState('networkidle')
  await join(al, 'alice+farm@example.com')
  await al.getByText('Check your inbox to confirm your spot.').first().waitFor()
  assert.equal((await sql`select referred_by from waitlist_signups where email = 'alice+farm@example.com'`)[0].referred_by, null)
  step('a +tag alias of the referrer gets no referral link')

  // Leave and rejoin must not pay twice: B leaves (A's credit goes), rejoins and confirms (credit back to 1, not 2).
  await post(BASE, '/api/waitlist/leave', bobLink.token)
  assert.equal((await sql`select referral_count from waitlist_signups where email = 'alice@example.com'`)[0].referral_count, 0)
  await b.goto(`${BASE}/?ref=${refA}`)
  await b.waitForLoadState('networkidle')
  await join(b, 'bob@example.com')
  await b.getByText('Check your inbox to confirm your spot.').first().waitFor()
  const bobAgain = await mailLink('bob@example.com', mailCount() - 1)
  await post(BASE, '/api/waitlist/confirm', bobAgain.token)
  await post(BASE, '/api/waitlist/confirm', bobAgain.token)
  assert.equal((await sql`select referral_count from waitlist_signups where email = 'alice@example.com'`)[0].referral_count, 1)
  step('leave takes the referral credit back; rejoin and confirm credits once (1, not 2)')

  // A re-submit by someone else can't re-attribute or re-tag another person's pending signup.
  const ctxC1 = await ctxFor('10.0.2.1')
  const c1 = await ctxC1.newPage()
  await c1.goto(BASE)
  await c1.waitForLoadState('networkidle')
  await c1.locator('form.wl').first().getByLabel('Email').fill('carol@example.com')
  await c1.waitForTimeout(500)
  await c1.locator('form.wl').first().getByRole('button', { name: 'Mind', exact: true }).click()
  await c1.locator('form.wl').first().getByRole('button', { name: 'Join the waitlist' }).click()
  await c1.getByText('Check your inbox to confirm your spot.').first().waitFor()
  await liftEmailLimit()
  const ctxC2 = await ctxFor('10.0.2.2')
  const c2 = await ctxC2.newPage()
  await c2.goto(`${BASE}/?ref=${refA}`)
  await c2.waitForLoadState('networkidle')
  await c2.locator('form.wl').first().getByLabel('Email').fill('carol@example.com')
  await c2.waitForTimeout(500)
  await c2.locator('form.wl').first().getByRole('button', { name: 'Health', exact: true }).click()
  await c2.locator('form.wl').first().getByRole('button', { name: 'Join the waitlist' }).click()
  await c2.getByText('Check your inbox to confirm your spot.').first().waitFor()
  const carol = (await sql`select referred_by, interests from waitlist_signups where email = 'carol@example.com'`)[0]
  assert.equal(carol.referred_by, null)
  assert.deepEqual(carol.interests, ['mind'])
  step("re-submitting a pending address keeps its referrer and chips")

  // --- Rate limit per IP --------------------------------------------------------------------------------------
  const ctxR = await ctxFor('10.0.0.9')
  const r = await ctxR.newPage()
  await r.goto(BASE)
  await r.waitForLoadState('networkidle')
  for (let i = 0; i < 5; i++) {
    await join(r, `rate${i}@example.com`)
    await r.getByText('Check your inbox to confirm your spot.').first().waitFor()
    await r.getByRole('button', { name: 'Wrong email? Change it' }).first().click()
  }
  await join(r, 'rate6@example.com')
  await r.getByText('Too many tries. Try again in a few minutes.').first().waitFor()
  await shot(r, 'form-rate-limited', { clip: { x: 340, y: 360, width: 760, height: 280 } })
  step('6th submit from one IP within 10 minutes is rate limited')

  // --- No JavaScript: the form still posts and the confirm button works ----------------------------------------
  const ctxN = await ctxFor('10.0.0.5', { javaScriptEnabled: false })
  const n = await ctxN.newPage()
  await n.goto(BASE)
  await n.locator('form.wl').first().locator('input[name=email]').fill('nojs@example.com')
  await n.locator('form.wl').first().getByRole('button', { name: 'Join the waitlist' }).click()
  await n.waitForLoadState('load')
  await n.getByText('Check your inbox to confirm your spot.').first().waitFor({ timeout: 5000 })
  const nojs = await mailLink('nojs@example.com')
  await n.goto(nojs.url)
  await n.getByRole('button', { name: 'Confirm my spot' }).click()
  await n.getByText(/You're #\d+/).waitFor()
  step('works without JavaScript: join, then Confirm my spot')

  // --- Parallel submits of one new address (in-process, see race-check.ts) --------------------------------------
  const { execFileSync: run } = await import('node:child_process')
  const siteDir = new URL('..', import.meta.url).pathname
  const raceOut = run('npx', ['--no-install', 'tsx', '--env-file=.env.local', 'scripts/race-check.ts'], { cwd: siteDir, env: { ...process.env, NODE_ENV: 'development' }, encoding: 'utf8' })
  assert.match(raceOut, /race check passed/)
  step('parallel submits of the same address send one email whose link is the stored one')

  // --- Site-wide send cap: signups are stored and mailed later, never lost --------------------------------------
  assert(process.env.CRON_SECRET, 'set CRON_SECRET in .env.local so the e2e can call the send-queued cron')
  const cron = (path) => fetch(`${BASE}/api/cron/${path}`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }).then((r) => r.json())
  const cap = Number(process.env.WAITLIST_SENDS_PER_HOUR) || 200
  await sql`delete from waitlist_attempts`
  await sql`insert into waitlist_attempts (ip_hash, email_hash, kind) select 'cap-fill', 'cap-fill-' || g, 'send' from generate_series(1, ${cap}) g`
  const ctxQ = await ctxFor('10.0.0.21')
  const q = await ctxQ.newPage()
  const beforeQueued = mailCount()
  await q.goto(BASE)
  await q.waitForLoadState('networkidle')
  await join(q, 'queued@example.com')
  await q.getByText('Check your inbox to confirm your spot.').first().waitFor()
  await q.getByText(/may take up to an hour/).waitFor()
  const queuedRow = (await sql`select status, mail_queued_at from waitlist_signups where email = 'queued@example.com'`)[0]
  assert.equal(queuedRow.status, 'pending')
  assert.ok(queuedRow.mail_queued_at, 'the signup is stored with a queued mail')
  await new Promise((r) => setTimeout(r, 800))
  assert.equal(mailCount(), beforeQueued, 'over the cap nothing is mailed at once')
  assert.equal((await cron('send-queued')).sent, 0, 'the cron mails nothing while the cap is still used up')
  step('over the send cap the signup is stored, the page says the mail may be delayed, and nothing is mailed')
  // An address that is already on the list gets the same page, so the delay says nothing about an address.
  await q.goto(BASE)
  await q.waitForLoadState('networkidle')
  await join(q, 'alice@example.com')
  await q.getByText(/may take up to an hour/).waitFor()
  step('an existing address gets the same delayed page')
  await sql`delete from waitlist_attempts where kind = 'send'`
  assert.deepEqual(await cron('send-queued'), { sent: 1, failed: 0 })
  const queuedMail = await mailLink('queued@example.com', beforeQueued)
  assert.match(queuedMail.subject, /Confirm your spot/)
  assert.equal((await sql`select mail_queued_at from waitlist_signups where email = 'queued@example.com'`)[0].mail_queued_at, null)
  assert.deepEqual(await cron('send-queued'), { sent: 0, failed: 0 }, 'a second run finds nothing')
  const qc = await ctxQ.newPage()
  await qc.goto(queuedMail.url)
  await qc.getByRole('button', { name: 'Confirm my spot' }).click()
  await qc.getByText(/You're #\d+/).waitFor()
  step('the hourly cron mails the stored signup once, and its link confirms')

  // One IPv6 /48 is one visitor: the sixth submit from sixty-four-bit neighbours is limited too.
  await sql`delete from waitlist_attempts`
  for (let i = 0; i < 6; i++) {
    const c6 = await ctxFor(`2001:db8:abcd:${i + 1}::1`)
    const p6 = await c6.newPage()
    await p6.goto(BASE)
    await p6.waitForLoadState('networkidle')
    await join(p6, `v6-${i}@example.com`)
    if (i < 5) await p6.getByText('Check your inbox to confirm your spot.').first().waitFor()
    else await p6.getByText('Too many tries. Try again in a few minutes.').first().waitFor()
    await c6.close()
  }
  step('six submits from different /64s of one IPv6 /48 are rate limited')

  // --- Export has only confirmed rows -------------------------------------------------------------------------
  const { execFileSync } = await import('node:child_process')
  const csv = execFileSync('npx', ['--no-install', 'tsx', '--env-file=.env.local', 'scripts/export.ts'], { cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, NODE_ENV: 'development' }, encoding: 'utf8' })
  const lines = csv.trim().split('\n')
  assert.equal(lines[0], 'email,position,referrals,interests,platforms,source,created_at,confirmed_at')
  const emails = lines.slice(1).map((l) => l.split(',')[0])
  assert.ok(emails.includes('alice@example.com') && emails.includes('bob@example.com') && emails.includes('nojs@example.com'))
  assert.ok(!emails.includes('alias@example.com') && !emails.some((e) => e.startsWith('rate')), 'pending rows are not exported')
  assert.equal(lines.at(1).split(',')[0], 'filler1@example.org')
  step(`export CSV has ${emails.length} confirmed rows, no pending ones`)

  // --- Leave deletes the row ----------------------------------------------------------------------------------
  const ap = await ctxA.newPage()
  await ap.goto(aliceUrl)
  await ap.getByText(/You're #/).waitFor()
  await ap.getByRole('button', { name: 'Leave the waitlist' }).click()
  assert.equal(await ap.evaluate(() => document.activeElement?.textContent), 'Stay', 'focus moves into the leave dialog')
  await ap.keyboard.press('Escape')
  assert.equal(await ap.evaluate(() => document.activeElement?.textContent), 'Leave the waitlist', 'Escape closes it and focus returns')
  await ap.getByRole('button', { name: 'Leave the waitlist' }).click()
  step('leave dialog takes focus, Escape closes it and returns focus')
  await shot(ap, 'status-leave-confirm', { fullPage: false })
  await ap.getByRole('button', { name: 'Yes, leave' }).click()
  await ap.getByRole('heading', { name: "You've left the waitlist." }).waitFor()
  await shot(ap, 'status-left')
  assert.equal((await sql`select 1 from waitlist_signups where email = 'alice@example.com'`).length, 0)
  step('leave deletes the row')
  // Bob keeps his referral credit history intact; his referred_by simply points nowhere.
  assert.equal((await sql`select referred_by from waitlist_signups where email = 'bob@example.com'`)[0].referred_by, null)

  // --- Mobile status page screenshot --------------------------------------------------------------------------
  if (shots) {
    const ctxM = await ctxFor('10.0.0.7', { viewport: { width: 390, height: 844 } })
    const m = await ctxM.newPage()
    await m.goto(bobAgain.url)
    await m.getByText(/You're #/).waitFor()
    await shot(m, 'status-mobile')
  }
  console.log('\nAll waitlist checks passed.')
} finally {
  await browser.close()
  await sql.end()
}

async function post(base, path, token) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) })
  assert.ok(res.ok, `${path} ${res.status}`)
}
