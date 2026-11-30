# ReLife — System Design

> A second chance at life, built from small daily changes. Track everything across
> Health, Mind, Skills, Wealth, Hobbies and People, automate what can be automated,
> and let an LLM of your choice turn the data into plans and nudges.

Status: local-first and self-hosted (AGPL-3.0-or-later; Docker or from source). A public launch is not done:
`publicReady` in `packages/brand/brand.json` stays `false` while the name and logo are a fan tribute (see §8.2).

---

## 1. Requirements

### 1.1 Functional

| # | Requirement | Category |
|---|---|---|
| F1 | Binance: trades (spot, P2P, convert), deposits/withdrawals, holdings, FIFO P&L | Wealth |
| F2 | Spending from the connected order apps (Zomato, Swiggy, Blinkit, Zepto, Flipkart, Amazon, MakeMyTrip) and imported bank or card statements, categorized | Wealth |
| F3 | GitHub: daily commits, PRs, reviews, streaks | Skills |
| F4 | Manual learning items (courses, subscriptions like boot.dev): cost, progress, time logged | Skills |
| F5 | Routines with reminders (water, skincare daily/weekly/monthly) and done/missed tracking | Health / Mind |
| F6 | Medicines: dose, schedule, stock, refill alerts, adherence | Health |
| F7 | Sleep tracking without a wearable (iPhone Shortcuts, or Health Connect on Android) | Health |
| F8 | Subscriptions (Claude, Netflix, Amazon…): multi-currency, renewal reminders | Wealth |
| F9 | Ad-hoc trackers and connectors can be added with minimal code (often none) | Platform |
| F10 | Bring-your-own-key LLM for parsing, nudges, weekly reviews, plans and "ask your data" | Platform |
| F11 | Telegram bot for reminders and one-tap logging | Interface |
| F12 | Dashboard (web), plus a Chrome extension, a native Mac app, an installable phone web app and an Android Health Connect app | Interface |

### 1.2 Non-functional

| Concern | Target |
|---|---|
| **UI quality** | **Non-negotiable: exceptional.** Every surface (web, desktop, mobile) follows the design system in §8. |
| Logging friction | Any daily log in ≤ 2 taps (Telegram) or ≤ 3 keystrokes (⌘K on dashboard). |
| Privacy | All data stays on the local machine. Only the LLM provider you configure sees summaries; local models are supported. |
| Reliability | Nothing lost when the laptop is asleep or off: sources queue, syncs catch up from a cursor. |
| Idempotency | Every sync and parse can be re-run safely. |
| Extensibility | New connector or parser = 1 file + 1 line. New tracker or schedule = 0 code. |
| Cost | ₹0 infra locally. LLM spend visible per call. |

### 1.3 Constraints and assumptions

- Solo developer. TypeScript for the server and the extension, Swift for the Mac app, Kotlin for the Android app.
- Devices: MacBook (always the server for now), iPhone, no wearable.
- Bank: Axis (mostly). Country: India. Currency base: INR.
- Account Aggregator is not available to individuals → bank data was meant to come from SMS, email and statements.
  *Update, Nov 2026: bank SMS and email parsing is switched off (there is no bank-SMS parser and no Gmail connector;
  `connectors/icloud-inbox.ts` skips bank texts); spending comes from the connected order apps
  (Zomato, Swiggy, Blinkit, Zepto, Flipkart, Amazon, MakeMyTrip) and from statement files imported in You › Connections.
  Payments to people aren't tracked.*
- Zepto/Zomato/Blinkit have no public APIs → the shopping connectors (`connectors/shop/`) log in through your installed Chrome
  (Playwright) and read your order history; this is personal-only and never shipped publicly.
- Several people can share one server (§9). Every per-person table carries `user_id`.

---

## 2. High-level architecture

```
                         ┌────────────────────────── MacBook ──────────────────────────┐
  iPhone                 │                                                             │
  ┌──────────────────┐   │   ┌─────────────────┐        ┌──────────────────────────┐   │
  │ Shortcuts         │──iCloud Drive──────────────────▶│ worker                   │   │
  │  · steps          │   │   │                 │        │  · inbox watcher (1 min) │   │
  │  · sleep          │   │   │  web (Next.js)  │        │  · connectors (cron)     │   │
  │  · /api/ingest    │   │   │  · dashboard UI │        │  · parsers               │   │
  └──────────────────┘   │   │  · server actions│        │  · reminder loop (1 min) │   │
  ┌──────────────────┐   │   │  · /api/ingest  │        │  · rules (alerts)        │   │
  │ Telegram app     │◀─────── Telegram API ─────long poll─▶ · telegram bot (grammY)│   │
  └──────────────────┘   │   └───────┬─────────┘        │  · AI jobs               │   │
  ┌──────────────────┐   │           │                  └────────────┬─────────────┘   │
  │ Browser / PWA    │──Tailscale──▶ │                               │                 │
  └──────────────────┘   │           ▼                               ▼                 │
                         │      ┌──────────────────────────────────────────┐           │
                         │      │ Postgres (Docker)                        │           │
                         │      └──────────────────────────────────────────┘           │
                         └───────────────────────────┬─────────────────────────────────┘
                                                     │ HTTPS (read-only keys)
                     Binance · GitHub · order apps · FX rates · LLM provider (BYOK)
```

Two processes, one repo, one database:

- **web**: Next.js App Router. Renders the dashboard, mutates via server actions, exposes the HTTP surface in §7.1 (`/api/v1`, `/api/ingest`, `/api/health` and others).
- **worker**: long-running Node process. Runs the bot and the job scheduler; every time-based or event-driven task
  (syncs, parsing, reminders, rules, XP, AI) is a job in `apps/web/src/jobs/index.ts`.

**Surfaces and devices.** Besides the dashboard in a browser, four more things talk to the same server: the Chrome extension, the native Mac app, the phone (an installable PWA, plus the Android Health Connect app) and shell scripts. Each one is a *device*: a row in `devices` holding a hashed, revocable token. Browsers carry it in a cookie, native clients send it as a bearer token. Devices join through one pairing protocol (scan a QR from a signed-in screen, or show a code a signed-in screen approves). The HTTP shapes live in `packages/contract` as zod schemas, with JSON fixtures that the Swift tests decode, so the web server, the extension and the Mac app cannot drift apart. (Devices, pairing and the contract package are built: §7.1 lists the endpoints.)

```
  Browser / PWA ─┐
  Chrome extension ─┤  cookie or bearer token       ┌─ web (Next.js, apps/web) ─ Postgres
  ReLife for Mac ───┼──────── /api/v1 (contract) ──▶│      + worker
  Shell (signin) ───┘                               └─ pairing, devices, events (SSE)
```

Why split: Next.js request handlers are not a good home for long-lived loops (bot polling, timers). Keeping them in a worker means the dashboard can restart freely without dropping reminders.

---

## 3. Data flow

### 3.1 Ingest pipeline (all external data)

```
 source                    store as-is                understand              persist
 ───────────────────────   ─────────────────────────  ──────────────────────  ─────────────────
 connector.sync()  ─┐
 iCloud inbox file ─┤
 file import       ─┼──▶  raw_events                ──▶ parsers[] (first match) ──▶ entries
 Telegram message  ─┤     unique(source, external_id)    plain code, no LLM        transactions
 /api/ingest       ─┘     status: new|parsed|ignored|failed                       trades, holdings,
                                                                                  crypto_flows
```

- Fetching and parsing are separate so one parser serves many sources (`competitive` reads Codeforces, CodeChef, AtCoder and LeetCode) and raw data can be re-parsed when a parser improves.
- Dedup at `raw_events(source, external_id)`. For inbox lines without an id, `external_id = sha256(line)` (a line with no date also gets the local date, so "weight 71.4" on another day is new).
- Records upsert on natural keys (e.g. `transactions(source, external_ref)`), so re-runs never double count.
- Failed parses stay `failed` with the error; they show up in Coach › Needs you as data to sort, and the `retry-failed` job (03:30) gives each one more try a day.

### 3.2 Reminder loop

```
every minute:
  for schedule in schedules where active:
     occurrences = rrule.between(last_tick, now)           # in user's timezone
     for occ in occurrences (minus remind_offset):
        if no reminder row for (schedule, occ): insert reminder row, queue the message with buttons (outbox)
button tap → checks upsert (schedule_id, occurrence) done|skipped; Later sets reminders.snoozed_until
```

One `notifications` row is one logical message. `flushOutbox` sends it to every channel the category allows (`channels`: Telegram, web push, or both), so quiet hours, daily caps, repeats and "answered" behave the same on each; a row per channel would double the caps and need answered-state syncing.

Catch-up policy after downtime: a reminder more than 15 minutes late, within the last 12 hours (`worker/due.ts`), is folded into one "While you were away" digest message instead of a burst.

### 3.3 AI loop

```
cron (daily 08:00 nudges, weekly Sun 21:00 review) ──▶ context.ts builds digest (stats, trends, streaks,
                                         spend by category, adherence) + profile + past insights
                                    ──▶ generate('plan', label, …) in ai/run.ts (bounded budget, one llm_runs row)
                                    ──▶ insights rows (pending) ──▶ Coach › Needs you, and a Telegram message
Approve (in the app) ──▶ creates schedules / trackers (plans reuse the reminder engine)
```

Chat (the Ask thread in Coach, "Ask your coach" in Capture (⌘K), `/ask` or plain text in Telegram) shares one conversation and uses bounded, user-scoped metric, spending, portfolio, trade, people, learning, goal, schedule and quest tools, plus pending-only schedule suggestions. No general SQL tool is exposed. See `docs/AI_COACH.md` for current evidence, runtime and recovery policies.

---

## 4. Data model

Most tables: `id uuid pk`, `user_id uuid`, `created_at`, `updated_at`. `meta jsonb` is the escape hatch for ad-hoc fields; a field gets promoted to a column only when it needs to be queried.

```
users            id, name, timezone ('Asia/Kolkata'), base_currency ('INR'), email, role (owner|member), profile jsonb, disabled_at

trackers         slug unique per user ('water', 'github.commits'), name, category
                 (health|mind|skills|wealth|hobbies|relationships; People in the UI), kind (bool|number|duration|money|scale),
                 unit, target, direction (up|down), aggregate (sum|last), archived_at
entries          tracker_id, local_date, value numeric, source ('manual'|'github'|...),
                 verified bool, note, meta  · unique(tracker_id, local_date, source)

schedules        name, kind (routine|medicine|subscription|bill|renewal), category, rrule text,
                 remind_offset_min, target numeric, unit, amount, currency, active, meta
                 (medicine: dose, stock, refillAt; subscription: plan, paymentMethod, url)
reminders        schedule_id, occurrence timestamptz, sent_at, telegram_message_id, snoozed_until
                 · unique(schedule_id, occurrence)
checks           schedule_id, occurrence, local_date, status (done|skipped), value, at
                 · unique(schedule_id, occurrence)

accounts         key (unique per user), kind (bank|card|exchange|wallet|broker|manual_asset|loan), name,
                 institution, currency, latest_balance, balance_at, meta
transactions     account_id, at, local_date, amount (signed), currency, merchant, upi_id, category,
                 source, external_ref, raw_event_id, linked_to (a statement row that is the same payment as an
                 app order: only the order counts), meta  · unique(user_id, source, external_ref)
merchant_rules   pattern, merchant, category  (learned from your corrections)
trades           account_id, at, symbol, side, qty, price, fee, fee_asset, kind (spot|p2p|fiat|convert|dust|futures),
                 source, external_ref · unique(user_id, source, external_ref)
crypto_flows     account_id, at, kind (deposit|withdrawal|reward|futures_pnl|funding|commission|transfer|other),
                 asset, amount, usd, symbol, source, external_ref
holdings         account_id, asset, qty, price_usd, at  · unique(account_id, asset)
net_worth_snapshots  local_date, currency, total, cash, crypto  (one per day)

learning_items   title, provider, url, cost, currency, status, kind (course|book|show|video|other: the library),
                 image, progress_done, progress_total, minutes_logged, target_date,
                 schedule_id (optional link to a subscription)
library_episodes item_id, key ('s1e5' or the title), title, number, season, duration_sec,
                 position_sec, watched_sec, first_at, last_at  · unique(item_id, key)

activity         source (browser|mac), domain or app, path, title, kind, started_at, ended_at,
                 seconds, local_date, meta  (deleted after 90 days; daily totals live in entries)
activity_rules   domain or 'app:<name>', kind, source ('user' wins | 'ai' sorted once)
people           name, relation, contact_every_days, last_contacted_at, notes

raw_events       source, external_id, at, body jsonb, status (new|parsed|ignored|failed), error, parser_id
                 · unique(user_id, source, external_id)
connections      connector_id, enabled, cursor jsonb, secrets_encrypted bytea, last_sync_at, status, failures,
                 last_error  · unique(user_id, connector_id)
sync_runs        connector_id, started_at, finished_at, ok, error, events_count
imports          kind (statement|apple-health|takeout|tracker-csv), file_name, status, mapping, progress, summary
                 (file imports: upload, preview, queue, undo)

insights         kind (nudge|review|plan|alert), title, body, payload jsonb,
                 status (pending|accepted|dismissed|done), source_run_id
plans            goal, horizon, status, insight_id        (free-text plans from accepted plan insights)
coach_messages   role (user|assistant), text, channel (app|telegram), payload jsonb {sources, insightIds, error},
                 created_at   (the Ask conversation; kept 180 days by the coach-messages-prune job)
goals            title, reason, area, status (active|paused|finished), measure_kind (tracker|check_in),
                 tracker_id, measure_name, unit, direction (increase|decrease|range), target / range_low / range_high,
                 baseline_value, baseline_date, baseline_how, target_date, cadence, next_review_on,
                 actions jsonb [{kind: schedule|tracker, id}], source (user|ai_draft), insight_id, version
                 · at most 3 active; measure and baseline locked after start
goal_check_ins   goal_id, local_date, value, note       · unique(goal_id, local_date)
goal_reviews     goal_id, ref, kind (review|edit), review_date, snapshot jsonb, proposal jsonb, ai_note,
                 decision (keep|change|pause|finish|resume), decided_at, before / after jsonb
                 · unique(user_id, ref): one review per goal per day, one row per edit
llm_runs         task, model, input_tokens, output_tokens, ms, ok, error category, safe finish/status metadata
                 (new rows omit prompt/response text)

briefs           scope (today|<category>|time), local_date, text, why jsonb  (the one-line area briefs)
notifications    category, text, buttons, ref, status (queued|sent|answered|done|skipped), send_after, sends,
                 channels (telegram|push)  (the outbox: one row is one message)
system_quests    kind, from_date, to_date, stat_id, op, agg, target, baseline, rank, xp, status, progress, ref
xp_events        local_date, area, kind, amount, ref  · achievements · chests · streak_freezes  (the game layer)

devices          kind (browser|phone|mac|extension|cli), name, scopes (full|companion|ingest), token_hash,
                 last_seen_at, expires_at, revoked_at
pairings         method (offer|request|email|cli|invite|telegram), secret_hash, user_code, status, expires_at
push_subscriptions  device_id, endpoint, p256dh, auth, failures      (web push; one row per browser device)
parties, party_members  who is in a party, and what each member shares (name, level, streak, today, quests, ...)
idempotency, rate_limits  device API replays and failed-redeem counters (no user_id)
jobs, heartbeats, fx_rates  instance state: job leases and results, worker heartbeat, daily FX (no user_id)
```

Money: amounts stored as `numeric(20,8)` in the original currency. Conversion to the base currency happens at read time using `fx_rates(date, quote, rate)` (units of `quote` per 1 USD, daily, cached).

Time: every event stores a `timestamptz`; anything "per day" also stores `local_date` computed in the user's timezone so streaks never break at midnight UTC. Screens follow the same rule: dates, times and countdowns are formatted in the user's time zone (`core/time`), never the server's or the browser's, and a local `YYYY-MM-DD` is always formatted as a UTC calendar date so no offset can shift it a day. Sources that report in a fixed zone (CodeChef) are read in that zone.

---

## 5. Extension points

Four kinds of plug-in, all the same shape: one file, one line in an explicit list in `index.ts`. No dynamic loading.

```ts
// apps/web/src/core/types.ts (trimmed)
export type Rec =
  | { kind: 'entry'; tracker: string; date: string; value: number; source: string; mode?: 'set' | 'add' | 'fill'; meta?: object }
  | { kind: 'transaction'; account: AccountRef; at: Date; amount: number; currency: string;
      merchant?: string; upiId?: string; balance?: number; source: string; externalRef: string; meta?: object }
  | { kind: 'trade'; account: AccountRef; at: Date; symbol: string; side: 'buy' | 'sell';
      qty: number; price: number; fee: number; feeAsset?: string; source: string; externalRef: string }
  | { kind: 'holding'; account: AccountRef; asset: string; qty: number; priceUsd?: number; at: Date }
  | { kind: 'balance'; account: AccountRef; amount: number; at: Date }
  | { kind: 'flow'; account: AccountRef; at: Date; flow: FlowKind; asset: string; amount: number;
      source: string; externalRef: string }   // deposits, withdrawals, futures income

export type RawEvent = { source: string; externalId: string; at: Date; body: unknown; replace?: boolean }

export type Connector = {
  id: string; name: string; category: Category; description: string; provides: string[]
  fields: SetupField[]           // the inputs of the Connect dialog (saved encrypted, or taken from .env)
  env: string[]                  // missing any → connector disabled, no crash
  everyMinutes: number
  check?(get: (env: string) => string | undefined): Promise<void>   // tests the key before it is saved
  sync(ctx: { user: User; cursor: unknown; setCursor(c: unknown): void; emit(e: RawEvent): Promise<void>; log(msg: string): void }): Promise<void>
}  // optional: login (browser sign-in), oauth, reach, hostLocal

export type Parser = { id: string; enriches?: boolean; match(e: RawEvent): boolean; parse(e: RawEvent, ctx: ParserCtx): Rec[] | Promise<Rec[]> }

export type Rule = { id: string; every: string /* cron */; on?: string[]; check(ctx: { user: User; db: Db; now: Date }): Promise<Alert[]> }
```

An AI job is not a type of its own: it is a function in `ai/jobs/<id>.ts` and one entry in the `JOBS` list in `apps/web/src/jobs/index.ts` (see §10).

| Need | Where | Code |
|---|---|---|
| New metric | dashboard or `/log coffee 2` (tracker auto-created on first use) | none |
| New recurring thing | schedule form | none |
| New API source | `connectors/<id>.ts` (+ its id in a group in `connector-market.tsx`) | 1 file + 1 line |
| New message format | `parsers/<id>.ts` + sample in `parsers/fixtures/` | 1 file + 1 sample |
| New alert | `rules/<id>.ts` | 1 file |
| New LLM job | `ai/jobs/<id>.ts` + an entry in `jobs/index.ts` | 1 file + 1 entry |

Testing: one `parsers.test.ts` loops over `parsers/fixtures/*.json` (each file holds an `event` and its `expected` records). Adding a format = adding a sample. Pure domain code (FIFO P&L in `domain/pnl.ts`, rrule occurrences in `domain/recurrence.ts`) has its own tests next to it.

---

## 6. Source-specific designs

| Source | Mechanism | Notes |
|---|---|---|
| Binance | `ccxt` + raw REST for P2P (`/sapi/v1/c2c/orderMatch/listUserOrderHistory`) and convert history | Read-only key, IP-restricted. One-time CSV backfill (`scripts/binance-import.ts`). Spot `myTrades` is per symbol → derive symbol list from balances + backfill. FIFO lots computed in `domain/pnl.ts`. |
| Bank SMS (switched off) | iOS Shortcuts → *Append to Text File* in iCloud Drive `relife/inbox.txt` | The inbox connector still reads the file (`~/Library/Mobile Documents/com~apple~CloudDocs/relife/inbox.txt`, or the Shortcuts folder) from a stored byte offset, but it skips plain-text lines (bank texts, screenshot text): there is no bank-SMS parser. |
| Order apps | `connectors/shop/`: Playwright drives your installed Chrome (`CHROME_PATH`), you log in once | Zomato, Swiggy, Blinkit, Zepto, Flipkart, Amazon, MakeMyTrip: orders with items and totals, every 2 or 6 hours. Mac or PC only (`hostLocal`), not Docker. |
| Statements and exports | You › Connections › Import a file (`core/imports/`) | Bank or card statement CSV, Apple Health export, Google Takeout and tracker CSV files, with a preview, a saved column mapping and Undo. |
| Other connectors | One file each in `connectors/` | Strava, Oura, WHOOP, Withings, Google Calendar, WakaTime, Todoist, Toggl, RescueTime, Hevy, Readwise, Steam, Last.fm, Letterboxd, Open Library, Anki, Duolingo, Monkeytype, Codewars, chess, competitive programming. OAuth tokens are encrypted in `connections.secrets_encrypted` (`core/oauth.ts`). |
| GitHub | Fine-grained PAT, GraphQL `contributionsCollection` plus REST commit search | Daily commits/PRs/reviews/issues → entries. The last 14 days of commits come from search by local date, because the contribution graph lags and groups days in US Pacific time. |
| Laptop activity | Chrome extension (MV3) posting to `/api/activity` with a bearer token (the same token lets its popup read and update Today through `/api/companion`: level, quests, routine checks, goal adds, quick log); worker polls the front Mac app with `lsappinfo`; the native Mac app reports the front app through `/api/v1/activity` | Stretches of focused time, sorted by kind (built-in list, then AI once, then your pick). Episodes of shows and courses are read from JSON-LD, meta tags or the series link and logged to `library_episodes`. Uploads are clipped and batched so one bad page can't block the queue. |
| Steps / sleep | Shortcuts: 23:55 "Find Health Samples" (steps); "Sleep Focus on/off" and "Alarm stopped" automations | Appended to the same inbox file (JSON lines, see `docs/SHORTCUTS.md`), or posted to `/api/ingest`. `/sleep` and `/wake` in Telegram as fallback. |
| Android Health Connect | `apps/android` reads Health Connect every hour and posts daily summaries to `POST /api/v1/health` | Steps, sleep, workouts, heart rate, weight. The app's token has the `ingest` scope only. |
| Telegram | `grammY`, long polling | Responds **only** in a private chat a person linked (or the owner's `TELEGRAM_ALLOWED_CHAT_ID`, a positive user id). Groups and channels are refused. |

---

## 7. Interfaces

### 7.1 HTTP surface (web)

| Route | Auth | Purpose |
|---|---|---|
| server actions | device cookie | all dashboard reads/writes |
| `POST /api/ingest` | bearer `INGEST_TOKEN` (a legacy `ingest`-scope device) | optional direct push from Shortcuts over Tailscale |
| `GET /api/health` | none (localhost); a signed-in `full` device also gets its own connectors | DB reachable, worker heartbeat age, local AI state; with a `full` session, the last sync per connector of that person |
| `/api/activity`, `/api/companion` | bearer `ACTIVITY_TOKEN` (a legacy `companion`-scope device) or a device token | the Chrome extension (time, and the popup's Today tab); validated with `@relife/contract` |
| `/api/v1/*` | device cookie or bearer token (`pair/*` and `hello` are open) | one versioned API for every device: `hello`, `me`, `today`, `activity`, `devices`, `events` (SSE), `pair/*` (offers, requests, redeem, poll, approve), `health` (`ingest` scope: Health Connect days from the Android app), `push/subscription` and `push/action` (web push: a browser's subscription, and the buttons on a notification). Shapes are zod schemas in `packages/contract`. `/api/activity` and `/api/companion` stay as aliases while old extensions exist, with the same code behind both (`src/core/v1`). |

The other in-app routes serve the dashboard itself, with the same device auth: `/api/capture` (Capture's suggestions), `/api/peek`, `/api/export`, `/api/import/*` (file imports), `/api/library/*` (cover images), `/api/share/card` (share cards), `/api/oauth/*` (sign-in connectors) and `/api/coins/*` (coin logos).

The worker writes a heartbeat row every minute; the dashboard shows a banner if it is older than 3 minutes (`WORKER_ALIVE_MS`).

### 7.2 Telegram commands

`/start` and `/help` · `/today` · `/quests` · `/status` · `/mood <1-5>` · `/log <tracker> <value>` · `/spent <amount> <note>` · `/sleep` · `/wake` · `/ask <question>`. Plain text is read as a quick log first (`water 250`), and goes to Ask when it is not one (and an AI model is set). Inline buttons on reminders: `✅ Done` `⏭ Skip` `⏰ Later` (snooze choices) `+250ml` (goal steps) and `↩️ Undo`.

### 7.3 Dashboard information architecture

```
Today            greeting and brief · streak card · the day's plan (up next, water, routines) · Check first ·
                 Goals · Quests · Life pulse · Money today  (/)
Life             hub: one row per area (level, brief, three numbers, trend, week), then Time  (/life)
  Health, Mind, Skills, Hobbies, People   Overview · Trends · Routines · Sources  (/health, /mind, /skills, /hobbies, /people)
  Wealth         Overview · Spending (category, merchant, items) · Portfolio (Binance P&L) · Subscriptions · Sources  (/wealth/*)
  Time           laptop time from the extension and the Mac watcher, and the library of courses and shows  (/time)
Plan             Goals (up to 3 outcome goals: baseline → now → target, linked actions) · Routines · Trackers ·
                 Review (weekly decisions)  (/plan, /plan/routines, /plan/trackers, /plan/review)
Coach            Needs you (decisions + data to sort, one queue) · Ask your data (one thread shared with
                 Telegram) · Patterns · History  (/coach, /coach/patterns, /coach/history, ?filter=decisions|data)
You              Progress (the character sheet) · Connections · Notifications · Settings, with Data & privacy and
                 Devices (and "Use on your phone")  (/you, /you/connections, /you/notifications, /you/settings,
                 /you/settings/data, /you/settings/devices, /you/settings/devices/phone)
Capture (⌘K)     log anything, check off what is due, jump anywhere, ask your coach
Peek             any number or row opens its details in a side panel (?peek=type:id)
```

Old URLs (`/goals`, `/habits`, `/insights`, `/inbox`, `/profile`, `/connectors`, `/settings`, `/activity`, `/relationships` and others) redirect through `LEGACY_REDIRECTS` in `apps/web/src/domain/routes.ts`. There is no `/library` page: the library is part of `/time`. `/welcome` is the first-run setup, `/join` redeems an invite and `/pair` pairs a device.

---

## 8. UI system (non-negotiable quality bar)

### 8.1 Platform strategy

| Surface | Now | Later | Shares |
|---|---|---|---|
| Web dashboard | Next.js + Tailwind v4 + shadcn-registry components (vendored beUI, EvilCharts) + `motion` | — | tokens, components, domain logic |
| Mobile | PWA (installable over HTTPS, with web push); Android app (`apps/android`, Kotlin + Compose, Health Connect) | iOS: Expo (needed for HealthKit) or Capacitor | tokens (`tokens.json` → `Tokens.kt` on Android), the `/api/v1` contract, API |
| Desktop | Native SwiftUI Mac app (`apps/mac`, built by `build.sh`) | — | tokens (`Tokens.swift`), the `/api/v1` contract |
| Extension | Chrome MV3 (`apps/extension`) | Firefox/Safari | tokens (`tokens.css`), the contract (types via JSDoc) |

Rule that keeps every surface consistent: **design tokens live in one file** (`packages/tokens/tokens.json`) and `npm run tokens` compiles them into CSS (web, site, extension), a Swift file (Mac app), a Kotlin file (Android app) and the JS easing curves; `apps/web/src/ui/tokens.ts` keeps the chart mappings that point at those CSS variables. Domain logic (P&L, streaks, rrule, formatting) is pure TypeScript with no React imports, so any client can reuse it (it stays in `apps/web` until a second TypeScript client needs it).

Trade-off to decide at mobile time: Expo gives the best native feel and HealthKit, but means re-implementing components against the same tokens. Capacitor reuses the web UI exactly but feels less native. Not started for iOS; the Android app covers Health Connect.

### 8.2 Brand: ReLife theme

Sky and sakura, tuned for UI:

| Token | Light value (OKLCH) | Source / use |
|---|---|---|
| `ink` | `oklch(0.235 0.0041 85)` | Graphite 900; primary text (the wordmark itself is black) |
| `pill` | `oklch(0.655 0.14 250)` | capsule + kana blue; the one accent: primary action, links, focus ring |
| `line-blue` | `oklch(0.703 0.109 245.2)` | line-art sketches; illustrations, chart gridlines (low opacity) |
| `sky` | `oklch(0.813 0.114 231.8)` | sky blue; fill, highlights |
| `sakura` | `oklch(0.867 0.081 351.8)` | blossom pink; celebration, streaks, accents |
| `sakura-soft` | `oklch(0.93 0.04 352)` | petals; subtle fills |
| `cardigan` | `oklch(0.917 0.043 89.4)` | uniform beige; warm neutral surface accents |
| `night` | `oklch(0.280 0.021 248.6)` | navy skirt; dark base |

The look is "Graphite": one warm neutral ramp (Graphite 50–900) is the paper in light mode and the slate in dark mode, and the capsule blue is the only accent. Depth comes from surface steps and hairlines; there is no glass, wash, glow or texture. The values are in `packages/tokens/tokens.json`, with separate light and dark values, and a color without a `dark` value keeps its light value.
Contrast is validated (WCAG AA, 4.5:1 for text) before use; `sakura`, `sky` and `cardigan` are fills, never text colors on white (text uses the `*-ink` tokens).

Category colors (charts, chips, capsule fills), harmonized with the brand:

| Category | Hue |
|---|---|
| Health | sakura pink (`cat-health`) |
| Mind | lavender |
| Skills | pill blue |
| Wealth | cardigan gold (deepened for contrast) |
| Hobbies | green |
| Relationships (People) | teal |

Logo: the wordmark with the "i" replaced by a capsule (blue top, white bottom, ink outline). App icon: the capsule on its own. Source: `packages/brand/logo/relife-logo.png`; `npm run brand` builds the light and dark logos, the app icons and the extension's toolbar icons (the capsule alone on transparent, also used in the README header). `packages/brand/brand.json` holds the name and tagline, and `npm run brand:check` guards the name. The capsule is also the core UI motif (below).

> IP note: the ReLIFE name, wordmark and capsule-"i" are from the anime (© YayoiSo/comico/ReLIFE Laboratory). The project uses the original logo as a fan tribute; it is excluded from the AGPL license (see README → Credits).

The project was briefly called Savepoint, with its own crystal logo, in November 2026, then went back to ReLife and the original logo. Internal names (the `relife` database, the iCloud `relife/inbox.txt` path, browser storage keys and event names) never changed.

### 8.3 Typography

- Display: **Fraunces** (`font-display`, 400/500) for page titles, card titles and one standalone figure.
- UI: **Hanken Grotesk** (400/500/600) for everything else, with tabular figures on every metric, money and time value. No mono face is loaded.
- The scale lives in `apps/web/src/app/globals.css` (`text-display`, `text-title`, `text-heading`, `text-figure`, `text-body`, `text-small`, `text-caption`, `text-label`); new code uses it, not arbitrary pixel sizes.
- The full logo carries a small katakana subtitle (リライフ) in pill blue, as on the poster.
- Money formatting (`domain/money.ts`): `Intl.NumberFormat` with `en-IN` for INR (lakh/crore grouping) and `en-US` for other currencies; original currency shown alongside for USD subscriptions.

### 8.4 Signature motifs

- **Capsule**: the tilted pill from the logo (`CapsuleIcon`) marks avatars and the level. Progress is a continuous bar (`Capsule`, `LevelBar`, `Bar`): a pill track filled from the left, never beads.
- **Today header**: a greeting and the day's brief (or a rule-based plan line), with the streak card beside it. It is static: no animated background.
- **Line-art illustrations** in `line-blue` for empty states and onboarding, matching the poster's sketch style (`line-art.tsx`).
- **Petals**: a short, sparse sakura-petal burst when a level-up fires or a rare or epic chest opens (the `relife:celebrate` event, `petals.tsx`). Rare by design. Disabled under `prefers-reduced-motion`.

### 8.5 Polish rules (enforced in review)

| Area | Rule |
|---|---|
| Radius | Concentric: outer = inner + padding. Scale (`--radius-*` in `packages/tokens/theme.css`): xs 4px, sm 6px, md 8px, lg 12px (cards), xl 16px (banners, sheet, sidebar), 2xl 20px, capsules `9999px`. A card with 4px padding around a 12px control is 16px. |
| Depth | Layered transparent `box-shadow` for elevation; borders only for dividers, selected and focus states. |
| Press | `scale(0.96)` on buttons and tappable cards (`active:scale-96`); `pressable={false}` on `Button` turns it off. |
| Frequent interactions | Instant, or ≤ 150ms on `opacity`/`color` only. Checking a habit off must feel immediate. |
| Easing | `cubic-bezier(0.2, 0, 0, 1)`; springs `{ type: "spring", duration: 0.3, bounce: 0 }`. |
| Icon swaps | scale `0.25 → 1`, opacity `0 → 1`, blur `4px → 0px` (e.g. check ↔ circle on habits). |
| Enter | Stagger ~100ms only for the first Today view of the day (header → capsules → list). Everything else enters unstaggered. |
| Exit | Small fixed `translateY`, `ease-out`, softer than enter. |
| Page load | `AnimatePresence initial={false}`. |
| Theme switch | Inject `*{transition:none!important}`, reflow, remove next frame. |
| Transitions | Always name properties; never `transition: all`. `will-change` only to fix observed stutter. |
| Icons | One library (Lucide), `currentColor`, outline default, filled for active. Stroke `1.5px` next to 400 text, `2px` next to 600. Optical nudges for asymmetric glyphs. |
| Images | `1px` outline: `oklch(0 0 0 / 0.1)` light, `oklch(1 0 0 / 0.1)` dark. |
| Feedback | Every animated change also has a static cue (color, icon or label). |
| Accessibility | Keyboard-complete (⌘K, j/k lists, Enter to check), visible focus ring in pill blue, 44px touch targets, reduced-motion respected. |

### 8.6 UI quality gates

- `/dev/ui` route: every component in every state (hover, focus, active, loading, empty, error) in light and dark. This is the review surface; no Storybook.
- Every UI change is checked in `/dev/ui` in light and dark and ships with screenshots of the changed pages (`AGENTS.md`).
- Charts use the wrappers in `apps/web/src/ui/components/charts.tsx` (EvilCharts underneath): category hues from §8.2, tabular numbers, accessible tooltips.
- Performance budget: Today page interactive < 1s locally; no layout shift on load (skeletons sized to content).

---

## 9. Security and privacy

- Secrets in `.env` (gitignored from the first commit; `.env.example` committed). Saved connector keys and OAuth tokens are encrypted at rest (AES-256-GCM, `node:crypto`, 16-byte tag) with a key in `data/secret.key` or `RELIFE_SECRET_KEY` (see below). A connection's keys are bound to their person and connector as additional authenticated data, so a blob copied to another row does not open; rows saved before that are bound once by the worker at start or on first read.
- Exchange keys are read-only; the Binance connector reads the key's permissions when it is saved and again at least daily, and refuses any key with a permission other than reading (trading, margin, futures, Portfolio Margin, FIX trading, withdrawals, transfers).
- Web binds to `127.0.0.1` (port 3030; in Docker `RELIFE_LISTEN`); remote access only through Tailscale. No ports exposed to the internet. `apps/web/src/proxy.ts` refuses
  any Host besides loopback, `*.ts.net` and `RELIFE_ALLOWED_HOSTS`, so a web page can't reach ReLife through DNS rebinding.
- Sign-in (`RELIFE_MODE=self-host`, the default; `cloud` is a switch only, its emailed codes are not built): the Mac the server runs on is trusted on loopback (a loopback Host and no proxy headers, on a top-level page navigation typed, bookmarked or followed from this same origin (not `Sec-Fetch-Site: same-site`, another port of this host), and never when the request says `Connection: close` or carries any proxy header, as nginx's default `proxy_pass` does; Settings → Devices → "Require sign-in on this Mac" turns it off, and so does naming other hosts in `RELIFE_ALLOWED_HOSTS` or binding beyond loopback, `RELIFE_BIND`, or a `RELIFE_PUBLIC_URL` on another host than this Mac's or Tailscale's. Never put a tunnel or proxy in front that rewrites Host to localhost: every visitor would look like this Mac); every other device pairs once, by QR or code. No passwords. Shell access means ownership (`npm run signin` prints a one-time link and a terminal QR; set `RELIFE_PUBLIC_URL` when the address a phone must use is not the Tailscale name). A hosted cloud mode would add email sign-in codes and invites.
- Devices: a token is `rlf_<kind>_<32 random bytes>`, stored only as SHA-256, shown once, scoped (`full`, `companion`, `ingest`), revocable per device, expiring 180 days after last use. The extension gets only `companion`, so a stolen extension token cannot read wealth data or connector keys. A bearer token is for `/api/` routes only: the gate drops `Authorization` from every page and server-action request, and `getUser()` takes a bearer only from a `full` device, so a session cookie plus someone else's low-scope token still acts as the cookie's person. The pre-commit hook blocks anything shaped like a device token.
- Phone access: "Use on your phone" lists which of this server's origin, Tailscale, LAN and `RELIFE_PUBLIC_URL` addresses a phone can open, and builds the pairing QR from the one chosen. A plain-`http` LAN address works for the web app but not for notifications or install (browsers need HTTPS or `localhost` for service workers); the page says so. Web push uses VAPID keys (`RELIFE_VAPID_PUBLIC_KEY`/`RELIFE_VAPID_PRIVATE_KEY`, else `data/vapid.json`, created on first use and never committed) and one `push_subscriptions` row per browser device, deleted when the push service answers 403, 404 or 410, when the device is revoked, and after 20 failed sends. A notification's buttons call `/api/v1/push/action` with the device's own session, through the same core functions the Telegram buttons use. The Android app's token is `ingest` only; it can post health days and nothing else (`GET /api/v1/me` wants `companion`, so an `ingest` token gets 403 there).
- Pairing: codes are 8 Crockford base32 characters, single use, 2 minutes (offers) or 10 minutes (requests), a wrong guess never uses up anyone's live codes (that would let a stranger expire the owner's), and failed redeems are rate limited per caller: 20 per 10 minutes, counted against the address the proxy reports (the rightmost `X-Forwarded-For` hop, which our own proxy wrote; believed only when the server listens on loopback, Docker published on `127.0.0.1` included, or `RELIFE_TRUST_PROXY=1` says a load balancer is the only way in), this Mac, or the tunnel name for a tunnel we do not trust. The QR secret travels in the URL fragment so it never reaches logs or link previews. The approve page names the device and where the request came from.
- Known limits of device sign-in, accepted for now:
  - Cookies are not port-isolated: another web app on `127.0.0.1` or `localhost` (any port) is sent the same session cookie when the browser visits it, and cookies from a sibling port can be overwritten. Run ReLife on a host name no other local app uses (`localhost` versus `127.0.0.1` are separate cookie jars) if that matters.
  - A revoke takes effect at once on the instance that handled it and within 30 seconds on any other (the lookup cache); the revoked browser's stream is closed by the `device.revoked` event.
  - The first hop of `X-Forwarded-For` is never trusted, but with a chain of several proxies the rightmost hop is the nearest proxy, not the visitor; rate limits then count the proxy. Set up one proxy (`tailscale serve`) or none.
- Laptop activity from a device is bounded at the contract and again where it lands, because a web page the owner visits can steer what the extension sends: counts are whole numbers up to 100,000 and times are ISO strings or epoch milliseconds (a bad batch is a 400, which the extension drops, as it does a 413 or 422; any other failure is retried); a day's total per kind merges overlapping stretches of one source and stops at 24 hours (`coveredSeconds`); at most 5 library items are added on their own (an episode playing) per 24 hours, and the cover of such an item is fetched, through `fetchPublic`, only from the page's own site or a short list of image hosts of the big streaming sites (`COVER_HOSTS` in `domain/activity.ts`); an item's and an episode's watched time count overlapping stretches once. The extension never sends its token to an address other than the one it was saved with, and a bare host name means `https://` unless the host is loopback or on a private network. The Android app asks "Connect to <host>?" before pairing from any scanned code, as the Mac app does; the Mac app builds the approve link from the address it is pairing with and the path the server named (the host the server sent is ignored), and only when the server named an http or https link.
- More than one person on a server: `getUser()` resolves the request's device token to its person (`core/user.ts`) and fails closed when
  a context names no one; background work wraps `runAs(user)` (`core/context.ts`, an `AsyncLocalStorage`). Keys have two scopes
  (`core/env.ts`): instance keys come from the owner's connections, per-person keys from each person's own, and with several
  people an unscoped `env()` returns nothing rather than guess. Loopback trust stops once a second person exists. Invites are
  `pairings` rows (method `invite`, 7 days, single use) redeemed at `/join`; a Telegram link is a `pairings` row (method
  `telegram`, 10 minutes). The people on a server can read none of each other's rows except through `core/party.ts`, the one
  allow-listed reader behind Party mode. Removing a person deletes their `users` row and the database cascades.
- The key that encrypts saved connector keys lives in `data/secret.key` at the repo root (or `RELIFE_SECRET_KEY`). If it is missing while saved keys exist, ReLife refuses to start with a clear error instead of creating a new key.
- `data/` and what it holds (uploads, health exports, browser profiles, library pictures, `secret.key`, `vapid.json`) are created owner-only (folders 0700, files 0600), and the worker tightens an older or restored copy at start. Chrome's cookies for the shopping apps are protected by that folder mode, not by the Keychain (`--use-mock-keychain`, see PRIVACY.md).
- Every reply carries a Content-Security-Policy (`apps/web/src/domain/csp.ts`): no plugins, no `<base>`, forms post only to this origin, no framing. It has no `script-src` yet (inline theme scripts, prerendered pages). Push subscriptions must be public https hosts (checked when saved and again at send time through the same public-address lookup as `safe-fetch.ts`). The Google Calendar connector signs in with PKCE (S256).
- Telegram bot answers only private chats a person linked (or the owner's legacy `TELEGRAM_ALLOWED_CHAT_ID`, which must be a positive user id); an unlinked chat is told it is not linked to anyone, and a group or channel is told the bot works in private chats only (the bot trusts a chat, not a sender, so a group would hand every member in). One `/ask` runs per chat at a time.
- LLM: account, card and phone numbers and UPI handles masked by default, once, in `generate()` for every call; at most `LLM_DAILY_CALLS` (default 200) calls per person per 24 hours; links in model-written Telegram and push text are made inert (`amazon[.]in`), and parsed orders are kept only when the page shows their total; parsing can run on a local model (`LLM_PARSE=local:...`). Read tools enforce user scope in code; no model-written SQL runs. New AI logs store operational metadata, not prompt or response excerpts. Providers still receive selected context.
- Disk: FileVault on. A nightly backup job (03:30; also `npm run backup`) writes one archive with `pg_dump`, `secret.key`, `vapid.json` and library covers to `RELIFE_BACKUP_DIR`, keeps `RELIFE_BACKUP_KEEP` days (default 7), and encrypts it when `RELIFE_BACKUP_PASSPHRASE` is set.

---

## 10. Reliability and monitoring

| Failure | Handling |
|---|---|
| Laptop asleep/off | The iCloud inbox file queues data; connectors resume from `connections.cursor`; reminders send a single catch-up digest. |
| Connector error | Recorded in `sync_runs`; retry with backoff on next tick; the `connector-failing` rule alerts after 3 failed syncs in a row. |
| Parser miss | No parser matches or one throws → `raw_events.status = failed` → Coach "Data to sort"; `retry-failed` tries again nightly. Parsers are plain code: there is no LLM fallback (only the shopping connectors ask a model to read an order page when the app's own data is unusable). |
| LLM down / no key | AI jobs skip silently; rules still alert, and area briefs and goal reviews fall back to their rule-written text. |
| Worker dead | Heartbeat banner on dashboard; `npm run service` installs a macOS LaunchAgent that restarts it and starts it at login; Docker Compose uses `restart: unless-stopped`. |

Observability is just tables: `jobs`, `sync_runs`, `llm_runs`, `raw_events.status`, heartbeat.

### Jobs

Every scheduled or event-driven task is one entry in `apps/web/src/jobs/index.ts`; the engine is `apps/web/src/core/jobs.ts`.

- **State in Postgres** (`jobs`): next run, last result, failures in a row, and a lease (`locked_until`). A run
  takes the lease with one conditional `UPDATE`, so the worker and the web's "Sync now" never run the same job
  at once. Leases of dead local processes are freed on the next tick; others expire after `timeoutMinutes`.
- **Schedules**: `{ everyMinutes }` (first run at once, so a new connector syncs immediately) or `{ cron }` in the
  user's time zone. A cron run missed while the worker was off runs once on start if within `catchUpMinutes`.
- **Requests and events**: `requestJob(id)` / `emit(event)` mark jobs to run now and wake the worker through
  Postgres `NOTIFY` (about half a second); a 15-second tick is the fallback. Events: `connector.connected:<id>`,
  `raw.added`, `import.queued`, `data.changed`.
- **People**: every job except the instance ones (`scope: 'instance'`: heartbeat, FX, backup and the prunes) is expanded
  into one copy per person (`expandJobs`, ids `<job>@<userId>`) and runs under `runAs`, in that person's time zone. The
  worker adopts the old rows for the owner on first start.
- **Backoff**: connector jobs wait failures × interval (at most 6 hours) after errors.
- **Concurrency**: up to 4 jobs at once plus 2 syncs, each in the background, so a long first sync never blocks the rest.
- **Ingest path**: a sync writes raw events in batches of 250 (`insert … on conflict do nothing`), then emits
  `raw.added`; the single `parse` job turns them into rows. Every derived table has a unique key
  (`source, external_ref` and the like), so re-running any sync or parse never duplicates data.

---

## 11. Load estimation

Single user: roughly 50 manual logs + 100 connector events per day ≈ 150 raw events/day ≈ 55k/year, a few hundred MB including raw bodies (raw events are kept a year). Postgres on a laptop handles this with no tuning; no caching layer is needed. Dashboards query the tables directly (no SQL views); each open page asks for a cheap data-version check every 20 seconds.

---

## 12. Trade-offs

| Decision | Chosen | Alternative | Why |
|---|---|---|---|
| Web framework | Next.js | Vite SPA + Hono | Server actions remove a hand-written API layer; one deploy target later. Cost: heavier framework. |
| Database | Postgres (Docker) | SQLite | No migration when going multi-user; `jsonb`, `LISTEN/NOTIFY` for job wake-ups. Cost: Docker dependency. |
| Reminders | Telegram bot, plus web push from the PWA, through one outbox | Native app only | Free, works on iPhone today, two-way buttons; Telegram needs no public URL, web push needs HTTPS. Cost: dependence on Telegram. |
| Bank data | Order apps + statement imports (SMS and Gmail parsing dropped, Nov 2026) | Account Aggregator | AA needs an RBI-regulated entity. Cost: no live bank balance; payments to people are not tracked. |
| iPhone bridge | Shortcuts → iCloud file (steps, sleep) | Native iOS app | Zero app to build, survives laptop downtime. Cost: Shortcuts setup is manual, one-time. Android has a native Health Connect app instead. |
| LLM access | Vercel AI SDK registry | Direct provider SDKs | Any provider by env var, structured output and tools across all. Cost: one abstraction layer. |
| LLM context | Precomputed digest (jobs) + tools (chat) | Dump raw data | Cheap, deterministic, fits context. Cost: digest code to maintain. |
| Desktop | Native SwiftUI | Tauri / Electron | Menu bar, global hotkeys, real Liquid Glass and Keychain are first-class; the web UI stays the deep-work surface. Cost: a second codebase, kept honest by the shared contract fixtures. |
| Repo layout | npm workspaces, no Turborepo | pnpm, Turborepo | Three JS apps (web, site, extension) and a few source-only packages: nothing to build or cache. The Mac and Android apps are native and outside the workspace tooling. Cost: revisit if CI gets slow. |
| Plug-ins | Explicit lists in `index.ts` | Dynamic plug-in loader | Greppable, typed, no magic. Revisit when strangers write connectors. |

---

## 13. What to revisit as it grows

| Trigger | Change |
|---|---|
| Going public | Done: device sign-in, several people on one server, AGPL license, Docker Compose for the full stack. Left: a hosted cloud mode (`RELIFE_MODE=cloud` is a switch only; emailed sign-in codes are not built), row-level security, an `ee/` folder, rename + new logo (`publicReady` is `false`), drop the browser-login (ToS-violating) connectors. |
| Laptop downtime hurts | Move worker + DB to a Raspberry Pi or small VPS (the Docker Compose `app` profile runs web, worker and Postgres); nothing else changes. |
| Need Apple Health beyond Shortcuts and file import | Native iOS app (Expo or Capacitor) with HealthKit. |
| Real-time balance needed | Partner with a licensed Account Aggregator FIU. |
| Many connectors / contributors | Plug-in packages, per-connector process isolation, job queue (Inngest/BullMQ). |
| Many users | Paid aggregators (Plaid, Terra/Junction, SnapTrade) behind a Pro tier; per-user LLM budgets. |

---

## 14. Repository layout

Status of each part (all of it exists in the repo today):

| Part | Status |
|---|---|
| `apps/web` | The server: dashboard, worker and `/api/v1`. Runs from source (`npm run dev`, port 3030) or in Docker. |
| `apps/extension` | Chrome MV3 extension, version 0.8.0 (loaded unpacked, or packed with `npm run pack -w apps/extension`). |
| `apps/mac` | Native SwiftUI menu bar and window app, built and installed by `apps/mac/build.sh` (no Xcode project). |
| `apps/android` | Kotlin + Compose Health Connect app. A signed APK is built on `android-v*` tags by `.github/workflows/android.yml`. |
| `apps/site` | Landing page and waitlist with its own database (port 3040). Separate from the user-data database. |
| `packages/tokens` | Design tokens: `tokens.json` compiles to CSS, Swift and Kotlin (`npm run tokens`; pre-push runs it with `--check`). |
| `packages/contract` | zod schemas for `/api/v1`, with JSON fixtures the Swift tests decode (`npm run contract:check`). |
| `packages/brand` | Name, tagline, logo source and the icon build (`npm run brand`); `publicReady` is `false`. |

```
relife/
  package.json                # workspace root: delegating scripts, git hooks (prepare)
  docker-compose.yml  Dockerfile  docker/  install.sh   # postgres; profiles app, ai (ollama), demo; the image and its entrypoint
  .env  data/                 # runtime state of the self-hosted server (gitignored, stay at the root)
  AGENTS.md  CLAUDE.md        # repo-wide rules and the layout map
  .githooks/  .github/  docs/  plans/  community/   # hooks, CI and the Android release, docs, plans, community packs
  apps/
    web/                      # Next.js dashboard + worker (own AGENTS.md); drizzle/ holds the migrations
      src/
        app/                  # Next.js routes: (app)/ pages (today, life, plan, coach, you, areas, wealth, time),
                              # (bare)/ (join, pair, signin), api/ and actions.ts
          (app)/dev/ui/       # component states gallery
        ui/
          tokens.ts           # chart mappings onto the CSS token variables
          components/         # themed components: Capsule, StatCard, charts, shell, ...
          beui/               # vendored beUI components
        db/schema.ts          # drizzle
        core/                 # ingest, schedules, jobs engine, auth/ (devices, pairing), party, outbox, fx, time (local_date), paths (data folder)
        domain/               # pure TS: pnl, streaks, recurrence, money formatting, routes
        connectors/  parsers/  rules/  packs/  achievements/
        ai/                   # models, context, tools, run, jobs/
        jobs/index.ts         # every scheduled or event-driven job
        bot/                  # telegram.ts, messages, ui
        worker/               # entry: bot + job scheduler + Mac app watcher + heartbeat
      public/  scripts/       # static files; mock, seed-demo, binance-import, service.sh, signin, invite, backup, restore, import, migrate
    extension/                # Chrome MV3 extension, plain JS typed with JSDoc + checkJs
    mac/                      # native SwiftUI app (Swift package, no package.json; own AGENTS.md)
    android/                  # Kotlin + Compose Health Connect sync app (Gradle, no package.json; own AGENTS.md)
    site/                     # landing page + waitlist (Next.js, own database)
  packages/
    tokens/                   # tokens.json + build.mjs -> CSS, extension CSS, Swift, Kotlin
    contract/                 # zod schemas for /api/v1 + JSON fixtures shared with Swift tests
    brand/                    # name, tagline, logo source, build.mjs (icons), publicReady flag
```

---

## 15. Milestones

| M | Scope | Done when |
|---|---|---|
| M0 | Repo, Docker Postgres, Drizzle schema, tokens, `/dev/ui` skeleton, `CLAUDE.md` | `docker compose up && npm run dev` runs web + worker |
| M1 | Telegram bot + schedules engine (routines, water, medicines, subscriptions) | Used daily for 7 days |
| M2 | Dashboard v1: Today, schedules/trackers CRUD, subscriptions, tracker page, ⌘K | Everything managed from UI; checked in `/dev/ui` in light and dark |
| M3 | Binance: trades, P2P, holdings, FIFO P&L | Portfolio matches Binance within fees |
| M4 | GitHub connector | Daily contributions match GitHub graph |
| M5 | iCloud inbox: steps, sleep (bank SMS parsing was switched off in Nov 2026); Spending page | A month of spend categorized with < 5% manual fixes |
| M6 | Order apps and statement imports (no Gmail connector exists) | Item-level food/grocery spend visible |
| M7 | AI: models registry, `/ask`, weekly review, rules | Weekly review produces at least one accepted suggestion |

Later work that is built but was not a milestone here: device sign-in and pairing, the Chrome extension, the Mac and Android apps, goals and weekly reviews, the System quests, Capture and Peek, party mode, web push, file imports, backups and Docker self-hosting.
