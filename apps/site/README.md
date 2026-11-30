# apps/site: landing page and waitlist

Marketing page plus a double opt-in waitlist with referrals. Static page, one form island, its own Postgres (never the user-data database).

## Run it

```sh
# once: a separate database in the local Docker Postgres, then the tables
#   create database relife_site;
cp apps/site/env.example apps/site/.env.local   # then edit; SITE_DATABASE_URL points at relife_site
npm run db:push -w apps/site
NODE_ENV=development npm run dev -w apps/site   # http://127.0.0.1:3040, EMAIL_DRIVER=console prints the confirm link in the terminal
```

## Checks

- `npm test -w apps/site` unit tests (position math, token hashing, rate-limit windows, form schema, disposable list).
- `npm run typecheck -w apps/site`.
- End to end (needs the dev server running with its output in a file, and a local `SITE_DATABASE_URL`; it empties the tables):
  `NODE_ENV=development npm run dev -w apps/site > /var/tmp/site-dev.log 2>&1 &` then
  `node --env-file=apps/site/.env.local apps/site/scripts/e2e.mjs /var/tmp/site-dev.log`.
- `npm run waitlist:export -w apps/site` (CSV of confirmed rows) and `npm run waitlist:stats -w apps/site`.

## Brand gate

`next build` refuses while `packages/brand/brand.json` has `publicReady: false` (the fan-tribute brand). For a local preview build use `npm run build:preview -w apps/site` (`SITE_ALLOW_UNREADY_BRAND=1`); such a build is `noindex`. The override is refused when `VERCEL_ENV=production`, and it does not relax `WAITLIST_SECRET`, which every production run needs. Name and logo come from `@relife/brand`; `npm run brand:sync -w apps/site` copies the built logo files in; run it after `npm run brand` at the repo root (the brand build still writes to the dashboard's `public/brand`).

## Decisions baked in

- Position = `seq - 10 x confirmed referrals`, ties by `seq`. A friend who confirms moves you up to 10 places (copy says "up to 10 places"; a tie can cost one).
- Referrals: credit is the number of confirmed friends (capped at 50), recomputed on confirm and on leave, so leave + rejoin can't pay twice. No credit when the friend's address is the referrer's mailbox under another alias (+tag, gmail dots) or comes from the referrer's IP hash, however old the referrer is. A referrer also gets at most one friend per IP hash (an IPv6 /48 counts as one) and two per private registered domain, subdomains included (a catch-all domain mints addresses); big public providers are exempt. The referrer is set only when a row is created.
- Confirmation is a button (a POST), never on page load: link scanners that run JavaScript would otherwise confirm people who never clicked.
- Mail volume: besides the per-network limits (an IPv4 address or an IPv6 /48) and the per-address limits, all confirmation and status mails together are capped at `WAITLIST_SENDS_PER_HOUR` (default 200). Over the cap nobody is turned away: the signup is stored as pending with `mail_queued_at` set, the form says the mail may take up to an hour, and a warning is logged. The hourly cron `/api/cron/send-queued` (`vercel.json`, needs `CRON_SECRET`) mails the queue oldest first, as far as the cap has room, each with a fresh link. Vercel Hobby only allows daily crons: there, change its schedule to daily or move to Pro. Without the cron, a visitor can submit the form again once the hour has passed, and that sends the mail. After pulling this change run `npm run db:push -w apps/site` once (new column `mail_queued_at`).
- `waitlist:export` prefixes cells that start with `= + - @`, tab or CR with `'` so a spreadsheet doesn't run them as formulas.
- Email: `EMAIL_DRIVER` has no default in production. `console` prints the confirm link with its live token, so it only runs in dev or a local preview build (never on Vercel); `resend` (`RESEND_API_KEY`, `EMAIL_FROM`) sends. Templates are plain strings in `emails/`. Server errors are logged through `lib/log.ts`, which drops emails, SQL params and tokens.
- Analytics: Vercel Web Analytics only (cookieless). `/w/<token>` is reported as `/w/[token]` (`lib/analytics.ts`) so the private link never reaches it.
- Turnstile is off by default: set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` together.
- The client IP comes from `x-forwarded-for`, which is only trustworthy on Vercel.
- Self-host shows "Coming soon", no repo link, no license claim. They appear only when `NEXT_PUBLIC_REPO_URL` / `NEXT_PUBLIC_LICENSE_LABEL` are set.
- Production needs `WAITLIST_SECRET`, `SITE_DATABASE_URL`, `CRON_SECRET` (the daily cleanup and the hourly send-queued job in `vercel.json`).
