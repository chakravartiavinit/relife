# ReLife: rules for working in this repo

This file is the source of repo-wide rules for people and coding agents (Claude Code reads it through
`CLAUDE.md`). `apps/web/AGENTS.md` holds the web app's own notes and the block `next dev` manages; it is
re-created there, not here. **Before writing Next.js code, read `apps/web/AGENTS.md`:** this Next.js differs from
older versions; its docs are in `node_modules/next/dist/docs/`.

Design and decisions: `docs/SYSTEM_DESIGN.md`. Read it before structural changes.

## Repo map

npm workspaces (no Turborepo). Run everything from the repo root; root scripts delegate to the workspaces.

- `apps/web/`: the Next.js dashboard and the worker (one package). Everything under "Layout" below lives here.
  It always runs with `apps/web` as its working directory.
- `apps/extension/`, `apps/mac/`, `apps/android/`, `apps/site/`: the Chrome extension, the native Mac app, the Android
  Health Connect app (Kotlin, Gradle, no package.json; see `apps/android/AGENTS.md`) and the landing page, as
  they arrive (see `docs/SYSTEM_DESIGN.md` §14 for what exists today).
- `packages/tokens/` (design tokens, one source for CSS, Swift and Kotlin), `packages/contract/` (zod schemas and JSON
  fixtures for the device API), `packages/brand/` (name, tagline, logo and icon build).
- `.env` and `data/` stay at the repo root: they are the runtime state of the self-hosted server. `data/` holds the
  key that encrypts saved connector keys; `RELIFE_DATA_DIR` moves it. `.env` is read by `next.config.ts` and
  `drizzle.config.ts` through `@next/env` and by the worker and test scripts through `tsx --env-file=../../.env`;
  restart after editing it.
- `.githooks/`, `docs/`, `plans/`, `.claude/skills/`, `docker-compose.yml`, `Dockerfile`, `docker/` (the image's entrypoint) and `install.sh` stay at the root.

## Layout

- Pages: Today (`/`: the head with the streak card, then the day's plan (Up next beside the all-day water panel, the rest as compact rows) beside a rail of Check first, Goals, Quests and Finish setting up, then Life pulse beside Money today), Life (`/life`, the hub: the area ledger, one row per area with its level, brief, three numbers, trend and week, then Time as its own block), seven areas, Plan (`/plan`, tabs:
  Goals (up to 3 outcome goals with a baseline, linked actions and weekly review decisions), `/plan/routines`,
  `/plan/trackers`, `/plan/review`; details at `/plan/goals/[id]` and `/plan/trackers/[slug]`), Coach (`/coach`: Needs you and
  Ask side by side, `/coach/patterns`, `/coach/history`; `?filter=decisions|data`, `?ask=`, `?view=ask`) and You (`/you`, tabs: Progress (the character
  sheet: level, streak, week, consistency, achievements, XP), `/you/connections`, `/you/notifications`, `/you/settings`, `/you/settings/data` (Data & privacy: export, backups, what each source and AI call sends, delete everything; `apps/web/src/core/data/`), and `/you/settings/devices/phone` ("Use on your phone": which address a
  phone can reach, one pairing QR, install and notification steps).
  Old URLs (`/goals`, `/habits`, `/insights`, `/inbox`, `/profile`, `/connectors`, `/settings`, `/activity`,
  `/relationships`, ...) redirect (307) through `LEGACY_REDIRECTS` in `apps/web/src/domain/routes.ts`; never link to them.
  Navigation data (`NAV`, `isActive`) lives in `apps/web/src/ui/components/nav.tsx`; the shell is in `apps/web/src/ui/components/shell/`: a
  collapsible desktop `Sidebar` (240px, or a 72px icon rail; the choice is stored in `localStorage` `relife:sidebar`
  and put on `<html data-sidebar>` before paint by `sidebar-script.ts`; the `rail:` variant lays the same elements out as a rail,
  ⌘\ toggles it with no animation and the collapse button eases the width). Each destination is one 34px row with its line
  glyph (`NavItem.icon`, lucide, stroke 1.5, ink-3 and ink when active) and today's status from `rowStatus` (`nav-status.ts`): Today
  "5 of 11", areas "N left" or a check, Coach the count; the rail shows a ring or check on the glyph and a tooltip. The foot has the You
  row (`sidebar-profile.tsx`, XP `LevelBar`) above a hairline, the labelled sync line, the theme toggle and the collapse button.
  The phone has the `PhoneTopBar` (wordmark, sync dot, level avatar) and `TabBar` (glyphs, an ink `+` that opens Capture,
  Life opens a tray of the areas with today's state). The desktop `TopBar` (56px, `--topbar-h`, opaque with a hairline baseline) is the
  breadcrumb from `trail()` on the left and the Capture field on the right.
  Everything the shell shows besides the page (Coach count, sync, level, `today` and per-area `areaCounts`, where a skipped routine counts as closed) comes from
  `loadShellStatus` in `apps/web/src/core/shell.ts`: one SQL statement plus `xpLevel` and `buildDayPlan`, wrapped in React `cache`,
  read by each piece in its own Suspense island (`shell-status.tsx`; rows render without status while it loads). The needs-you
  rules (merchant grouping, nudges expire after 3 days) are in
  `apps/web/src/domain/needs-you.ts`. The game look comes from three headers: `CharacterSheet`
  (`hud.tsx`, Progress on You only; Today has the lighter `TodayHeader`), `AreaHeader` (`area/area-header.tsx`, every area page) and `PageHeader` (everything else). Routine
  pictures come from `apps/web/src/ui/routine-icons.ts`.
- Areas: the `AREAS` registry (`apps/web/src/core/areas/index.ts`, one file per area next to it) is the one list of Health, Mind,
  Skills, Wealth, Hobbies, People (`/people`, DB category `relationships`) and Time: title, colour, tabs, pinned metrics,
  connector ids and the four headline numbers (`kpis`, shared by the area header, the Life tiles, the brief's facts and Today).
  Health, Mind, Skills, Hobbies and People share the `apps/web/src/app/(app)/[area]/` template (`layout.tsx` → `AreaLayout`: `AreaHeader` →
  `AreaTabs` (Overview · Trends · Routines · Sources; counts stream in) → the tab body (`AreaKpis`, the strip of the four headline numbers, shows
  on the tabs after Overview through `OnTabs`; the Overview carries the same numbers in its targets table); an unknown slug is a
  `notFound()`, because Cache Components does not allow `dynamicParams = false`). The Overview is `OverviewShell` on the page grid: main 8 columns is
  `TargetTable` (`category/target-table.tsx`, "Against your targets": one row per headline number, pinned tracker and tracker with a target, with the
  28-day average, a `Bullet` bar against the target, days on target and a 28-day trend; the rows come from the pure `targetRows` in
  `apps/web/src/domain/target-rows.ts`, the trackers from `loadAreaTrackers`, and each row opens its Peek) and then the area's own cards from
  `apps/web/src/ui/areas/` (`OVERVIEWS`; Health's lead chart is `TargetTrend`, sleep against its target with direct labels); the rail is
  today's routines (check-offs; on a phone the next two, the rest folded) with the sources line at its foot; All metrics runs full width in 6
  columns (a fold on a phone). Trends, Routines and Sources are the shared `area-*.tsx` in `apps/web/src/ui/components/area/`. `AllMetrics` draws a `MetricTile` for every tracker of the area from every source (nothing is
  filtered by slug, so connector metrics like HRV or readiness show up on their own); `summarizeTracker` in
  `apps/web/src/domain/metric-tile.ts` is the tested maths. Wealth (`apps/web/src/app/(app)/wealth/`: Overview · Spending · Portfolio ·
  Subscriptions · Sources) and Time (`apps/web/src/app/(app)/time/`) have their own folders on the same `AreaLayout` (Wealth with
  `kpis={false}`: each tab keeps its numbers; Time with `kpis={false}` and `summary`: Today, Focus and Distraction stand in its head where the other areas have the level).
  The Wealth Overview (`ui/components/wealth/overview.tsx`, `WealthOverviewView`) is the month so far with its pace bar and the month bars (`activeMonths` in
  `core/wealth-overview.ts` gives the "in N months" average), where it went as a ranked list with a month / all time switch (`CategoryList`), net worth,
  subscriptions, merchants, and what ReLife noticed / bought again; its other tabs keep their own numbers on the same grid. Time's page is the Each day
  chart with By kind as its legend, top sites with "What you spent it on" as its footer, and the library (`LibraryGrid compact`). Every KPI item, tile and "Why?" opens a Peek: a metric where the number has
  one, else `brief:<scope>` (`KpiStrip` items take `peek`, `peekAll` sets one for a whole strip).
- Briefs: one line per scope (`today`, each category, `time`) in the `briefs` table, written by the `ai:area-briefs` job
  (`apps/web/src/ai/jobs/area-briefs.ts`, daily 06:30 and on `data.changed`). The rules in `apps/web/src/domain/briefs.ts` (pure, tested) write
  every line from `gatherBriefFacts` (`apps/web/src/core/briefs.ts`); a hash of the facts plus a 2-hour throttle decide when to rewrite,
  and an AI reword (one `generate('parse', 'briefs.area')` call, lines over 110 characters rejected) is optional: with no
  model the rule line stays. `latestBrief` is the reader (null before `db:push` or any data, the UI then shows the static
  description), and the brief Peek shows the facts the line came from and whether rules or a model wrote it.
- Capture (`apps/web/src/ui/components/capture/`, mounted once in `layout.tsx`): ⌘K, the top-bar field (it also opens on the first key typed into it and carries that key over), the tab-bar `+` and the `relife:command` event (`openCapture()` in `capture-data.ts`)
  all open it: a centred palette on a laptop, the `Sheet` at its half detent on a phone with the input at the bottom. Empty it
  shows Due now (check-off), Quick log chips (water +250, usual manual logs), mood faces (until logged today), Spent and Go to; typed it
  previews the quick-log grammar (`apps/web/src/domain/quicklog.ts`), then Open and "Ask your coach" (⌘↵, `/coach?ask=`). Suggestions come from
  `GET /api/capture` (`loadCapture` in `apps/web/src/core/capture.ts`: `buildDayPlan` + `manualLogHistory` + the pure `rankCaptureSuggestions`
  in `apps/web/src/domain/capture.ts`) and are prefetched on hover/focus. Every result toasts with Undo: `quickLog` returns an undo token that
  `undoQuickLog` validates and reverses; check-offs undo with `toggleCheck(…, null)`, goal steps with the `undoQuickLog` token `addToGoal` returns (the minus buttons use `undoGoalStep`).
  `CaptureView` is presentational (`/dev/ui` draws it from fixtures); `capture.tsx` owns the actions.
- Peek: any number or row can open a detail panel (`?peek=type:id`; types in `apps/web/src/domain/peek.ts`: metric, routine, goal,
  txn, merchant, insight, connector, person, quest, sync, brief). `PeekHost` (`peek/peek-host.tsx`, mounted in the layout
  under Suspense) reads the param, fetches `GET /api/peek?ref=` (loaders in `apps/web/src/core/peek/`, one file per type, payload
  types in `apps/web/src/core/peek/types.ts`, plain JSON) and draws `PeekView` in the `Sheet`: a non-modal panel on a laptop, so
  clicking another number swaps it, and a modal sheet on a phone. Opening pushes one history entry and swapping replaces
  it, so Back and Esc close it. Views are presentational (`views/*.tsx`; `/dev/ui` "Peek views" draws each from
  `apps/web/src/ui/fixtures/peek.ts`). A shared component that changes data under an open peek calls `usePeekChanged()` after
  its action so the peek refetches. `MetricDetail` is shared with `/plan/trackers/[slug]`; `setTrackerTarget` sets a
  tracker's target. Add a `peek` to a `Kpi` to make a tile open one; the sync dot opens `sync:status`. To add a type:
  a loader, a payload type, a view, a `peekHeading` case, a fixture.
- Coach (`apps/web/src/app/(app)/coach/`, `apps/web/src/ui/components/coach/`): `/coach` is `CoachPanes` (Needs you | Ask on a laptop; a segmented
  control on a phone, mirrored to `?view=ask` with `replaceState`; `?ask=` from Capture's ⌘↵ forces Ask). **Needs you** is one
  typed queue (`NeedsYouItem` in `apps/web/src/domain/needs-you.ts`, loaded and ranked by `loadNeedsYou` in `apps/web/src/core/needs-you.ts`):
  recovery, alerts, the weekly review, goal drafts, proposals, nudges, messages ReLife could not read and payments to
  sort (one item per merchant). `NeedsYouPanel` draws the chips (All · Decisions · Data, `?filter=`), `NeedsYouList` the
  rows (`needs-you-row.tsx`, one `QueueItem` shell per kind). An action collapses its row to "✓ what happened · Undo" at once
  and the list puts it back with an error toast if the server action throws; Undo exists for dismiss (`restoreInsight`,
  only within `RESTORE_MINUTES` = 10) and for a category (`undoRecategorize`). Nothing is added without a tap. The shell badge
  (`loadShellStatus`) and the list share `pendingInsight()`, `UNREAD_FILTER` and `NUDGE_TTL_DAYS` (a nudge leaves the queue
  and the badge after 3 days and stays in History); `needs-you.integration.test.ts` checks the two agree. **Ask** is one
  conversation shared by the app and Telegram in `coach_messages` (`apps/web/src/core/coach-messages.ts`; kept 180 days, the
  `coach-messages-prune` job deletes older rows; "Clear conversation" deletes all). `askData(q, { channel })` saves the
  question and the answer with `payload.sources` (Peek chips built from the tool calls, `sourcesFromSteps` in
  `apps/web/src/domain/coach-thread.ts`) and `payload.insightIds` (routines `propose_schedule` made, shown inline with Approve and
  Dismiss), and passes the last 6 messages (2,000 characters) to the model so follow-ups work. `AskThread` draws it with beUI
  `message`, `message-scroller` and `prompt-input`; without a model the composer is off, the Connect card shows and saved
  history stays readable. History (`/coach/history`) has decisions, active plans and the Waiting / Skipped messages; Patterns
  is `PatternsCard` with "Ask why" (`/coach?ask=`). Writes fail soft: a missing `coach_messages` table (before `npm run
  db:push`) never loses the answer.
- Telegram: `/ask` and plain text write to the same thread (`channel: 'telegram'`); `/help` and `/status` end with "N things
  need you in ReLife → Coach" (`needsYouLine` in `apps/web/src/bot/messages.ts`, the badge's count). Buttons that open the app
  (`openInReLife` in `apps/web/src/bot/ui.ts`) exist only when the optional `RELIFE_PUBLIC_URL` is set (read with `env()`); without it
  messages stay text-only.
- Today (`apps/web/src/app/(app)/page.tsx`, parts in `apps/web/src/ui/components/today/`): each section is its own Suspense island with a skeleton of its final
  size, sharing cached loaders (`loadDayPlan`, `loadShellStatus`, `loadTodayBriefing`, `loadPulse`). `TodayHeader` (greeting, the
  `today` brief or the rule-based `planLine` with Why?, the streak card on the rail's 4 columns), then a `PageGrid`: `Plan` (8 columns: `Agenda timeline` leads with
  `UpNext`, the next due routine with the time until it and Check off / Skip, beside the all-day `Goals compact` water panel passed as `timeline.lead`; the other
  routines are compact `Row`s under Morning / Afternoon / Evening with the Now line, and on a phone every period after the first one with something to do is a
  `Fold inline`) beside a `Rail` (4 columns: `AttentionStrip` "Check first" with up to 3 time-sensitive items from `loadBriefing().attention` and the Coach line
  (nudges left out because Coach's count, `loadShellStatus().needsYou.total`, is one line), `GoalsCard`, `Quests`, `SetupSteps` with the other steps folded); on a phone the
  rail is `contents`, so Finish setting up (`order-1`) lands after Money. Below: `PulseHead`, `PulseRow` (the areas and Time as a 3 x 2 grid, each the first headline
  number of its `AreaDef.kpis`; `core/pulse.ts`; Wealth is left out from 640px because Money today sits beside it) beside `MoneyToday`. The rules are pure in `apps/web/src/domain/day-plan.ts` (periods, Now line,
  greeting, goal pace, state). Every check-off and goal step toasts with Undo (`toggleCheck(…, null)`, `undoQuickLog` with the token `addToGoal` returns); rows,
  numbers and quests open Peeks. States: first day (nothing earned and setup open: `SetupCard` replaces Check first, Life pulse and Money,
  `GoalsCard` shows its empty line), nothing planned (EmptyState with Add a routine and Capture) and all done (`DayComplete` with its
  chest, `TomorrowCard`, the briefing becomes the recap). `/dev/ui` "Today" draws all of them from `apps/web/src/ui/fixtures/today.ts`.
- Life hub (`apps/web/src/app/(app)/life/page.tsx`, parts in `apps/web/src/ui/components/life/`): the head carries `WeekBalance` ("4 of 6 areas", one dot per area, the +50 XP balance rule);
  `AreaLedger` is one list with a row per area (`AreaRow`: capsule, `LevelBar`, today's routines chip; the brief with Why?, three numbers from `AreaDef.kpis` that each
  open a Peek, a 14-day trend from 960px only when `hasTrend`; the week's dots, XP with its change on the same days of last week, and the biggest change in words when no
  brief tells it), each row its own Suspense island with a `RowSkeleton`; `TimeTile` follows as its own block (the week's laptop time as one stacked bar with its legend
  under it, today's numbers beside it). A phone stacks each row (no trend, no XP bar). `/dev/ui` "Area template and Life hub" draws them from `life/life-gallery.tsx`.
- Plan (`apps/web/src/app/(app)/plan/(tabs)/`, parts in `apps/web/src/ui/components/goals/` and `habits/`): **Goals** (`OutcomeGoalCard`: the title and the Now number open the goal Peek; a status badge from `goalPace` (Ahead, On pace, Behind pace) with an ink pace tick on the capsule; a "N slots free" well; the rail holds the weekly review card, the coach draft and Paused and finished). **New goal** is two steps in one dialog (`CreateSteps` in `goal-form.tsx`): pick a coach draft, a tracker with at least 7 recorded days (baseline prefilled from its 28-day average) or a check-in, then the form; open state stays URL-derived (`/plan?new=1`), and the toast reads "Goal started · First review Sun 15 Nov". **Routines** (`PlanRoutines`) opens with today's check-off from `loadDayPlan` (`Goals compact` for water, then `Agenda timeline`; Undo toasts like Today), then the routine list, each name a `PeekLink routine:<id>`; the tab label carries today's `done/total`. **Trackers** (`TrackersGrid`) is a `MetricTile` grid by area from `summarizeTracker`, with quiet and no-data trackers folded. **Review** (`ReviewFlow` in `review-flow.tsx`): a step list (Deciding, Up next, what was decided), one `GoalReviewCard` at a time with a four-card radiogroup, a "What changes" preview and Save (Finish asks twice). "Decide later" only moves on. With nothing due, `ReviewNow` starts one through `reviewGoalNowAction`.
- You (`apps/web/src/app/(app)/you/`): Progress opens with `CharacterSheet` (level, titles, streak and freezes; the one page where the game layer is the frame) beside `CloseToUnlocking` (the three closest locked badges; its "All locked" link sets the Achievements filter to Locked, opens the phone fold and scrolls to it, through the `SHOW_LOCKED` event in `all-locked-link.tsx`), then the party when there is one, Achievements (`AchievementsBoard`), the life numbers, Consistency with the XP mix and "How XP works" in a rail, XP per day and Recent XP. On a phone each block after the sheet and Close to unlocking is a fold, with Achievements before Consistency. **Connections** starts with `YourSources` (`connections-status.tsx`: failing sources pinned as `FixRow` with the fix as the primary button, then a table with health, last sync, items synced and a sync icon; the rules `needsFix` and `isInline` are pure, in `apps/web/src/domain/connections.ts`), an **Import a file** button (`ui/components/imports/`: pick a type, map columns, result) with a **Past imports** list (last 10, Undo), then `SuggestedForYou` (unconnected sources for `profile.areas`; a username-only source carries its own field, checked on submit by the connector's `check`), then the searchable catalogue. A new key connection ends on `ConnectSuccess` (where the numbers will show up); a rejected key keeps the field and shows the connector's message with "Check again". `?oauth=<id>` on `/you/connections` still toasts the sign-in result. **Notifications** adds `NotificationChannel` (Telegram state, the 7-day sent / held / dropped counts from `weeklyNotifications`, and "Send a test message": `sendTestMessage` goes through `notify(user, 'events', …)`, so the user's own delivery choice, quiet hours and cap apply and the result says when they hold it back). **Settings** gained Areas (`saveAreas`) and the worker heartbeat.
- Setup (`/welcome`, `apps/web/src/ui/components/onboarding-*.tsx`): six steps, You · Pack · Areas · Connect · AI · Routines (`STEPS` in
  `onboarding-data.ts`), as a split screen: the questions on the left (`onboarding-flow.tsx` holds the state, the footer and
  the draft in `sessionStorage` `relife:setup-draft:v3`; the steps are in `onboarding-steps.tsx`, their shared look in
  `onboarding-ui.tsx`) and the save file building itself on the right (`onboarding-preview.tsx`; one line on a phone).
  **You** is the name (beUI `input`) and a region card (time zone, currency, each with Change). **Areas** is the six area tiles
  and up to three "Improve first" picks. **Connect** offers up to six sources for the picked areas (`pickSources` in
  `apps/web/src/domain/onboarding.ts`, tested: a username first, then a key, then sign-in and browser-login ones as "Later", spread
  across areas, Telegram last): a username-only source connects in the row (`InlineUsernameConnect`, checked on submit), a
  key source opens the connect dialog (`ConnectorDialog`), and the rows stay put while a source connects. **Routines** has
  the usual wake and bed times, the sleep, steps and water targets (beUI `adaptive-stepper`) and the routines to start with:
  when an AI model is set `suggestOnboardingRoutines` builds them from what was said (a skeleton while it works, three ticked;
  on failure the starter list stands in), else the templates in `apps/web/src/core/onboarding.ts` with the suggested few ticked.
  Voice, goals and constraints are not asked: `tone` keeps its saved value (Balanced on a first run, the coach notes in
  Settings carry the voice). "Start Level 1" calls `finishOnboarding` and lands on `/`, where the first-day `SetupCard` carries
  what is left (it counts any connected data source, so the Connect step feeds it). "Skip for now" saves a name and region if
  they are filled, then does the same. Today redirects here until `profile.onboardedAt` is set; "Run setup again" (Settings)
  sends only what was changed. `/dev/ui` "Setup" draws every step and the preview from fixtures.
- Look ("Graphite"): one warm neutral ramp, Graphite 50–900 (`#F8F7F4` … `#1F1E1C`), for paper in light mode and slate in
  dark mode (role mapping in `packages/tokens/tokens.json` notes), with the logo's capsule blue as the one accent (focus, the
  selected thing, the primary fill). Depth comes from surface steps and hairlines; no glass, washes, glows or textures.
  The signature shapes are `CapsuleIcon` (`capsule-icon.tsx`, the tilted pill from the logo, for avatars and the level) and
  `SystemLabel` (the sentence-case label with an area dot in `card.tsx`). Areas and destinations draw their line glyph
  (`Picture of="area"|"nav"`, `type: 'glyph'`); routines, hobbies, categories and connectors keep their pictures, which are content.
  Progress is a continuous bar (`LevelBar`, `Capsule`, `Bar`), never beads. Prefer ruled sections (`SectionLabel rule`, rows with
  `divide-y divide-divider`) to cards; never nest a `Card` in a `Card`.
- Type (T1 "Field notebook"): Fraunces (`font-display`, SOFT 50, WONK 0, opsz auto; 400/500) for page titles, card titles and
  one standalone figure; Hanken Grotesk (400/500/600, tabular figures) for everything else and every number in a row or column
  (`num`). No mono face is loaded (`font-mono` is the system one, for codes). The scale lives in `globals.css`: `text-display`
  44/48 (phone 34/40), `text-title` 28/34, `text-heading` 19/24, `text-figure` 36/40, `text-body` 15/22 (phone 16/24),
  `text-small`, `text-caption`, `text-label` 13/16 500. New code uses these, not `text-[13px]`;
  `apps/web/src/ui/type-scale.test.ts` counts the old arbitrary sizes and fails if the number goes up (lower it when you convert some).
- Calm components (`apps/web/src/ui/components/`, `/dev/ui` "Calm system"): `StatusWord` (dot + word in `--good-ink`, `--warn-ink`,
  `--bad-ink`; the six words come from `statusOf` in `domain/status-of.ts`), `StatCard`, `StatusRow`, `Connection` (a `Link` or
  `Change`; text and figures from `connectionView` in `domain/connection-view.ts`), `InsightLine`, `Fold`, `EmptyState`,
  `LeadChart` (`charts.tsx`), `Chip` (filters only), `buttonLinkClass` (the one link look) and `Picture`, which draws what
  `pictureSpec` (`ui/picture.ts`) resolves for a nav item, area, routine, tracker, hobby, category, merchant, connector, AI
  provider, coin, device, medal or library item, from files the app ships, with the lettered fallback. Toasts take `picture`
  (20px) and `peekHeading` can return `picture` (40px).
- Shared primitives: `Sheet` (`sheet.tsx`: bottom sheet on a phone, non-modal 440px right panel on a laptop, starting at
  `--sheet-top`), `SegmentTabs` (`segment-tabs.tsx`: route-driven pill tabs), `PeekLink`/`openPeek`
  (`peek/peek-link.tsx`: open `?peek=type:id` without a server trip; `apps/web/src/domain/peek.ts` parses it). Route map and
  old-URL redirects: `apps/web/src/domain/routes.ts`. Each has a section in `/dev/ui`.
- Tokens: colors, shadows, radii and easing live in `packages/tokens/tokens.json`; `npm run tokens` regenerates
  `packages/tokens/tokens.css`/`theme.css`, `apps/extension/tokens.css`, the Mac app's `Tokens.swift` and the Android app's `Tokens.kt` (pre-push runs
  `npm run tokens -- --check`). Derived values and the Tailwind color mapping stay in `apps/web/src/app/globals.css`.
- Motion: CSS easing tokens (`--ease-out-quint`, `--ease-out-strong`, `--ease-in-out-strong`, from `tokens.json`);
  JS twins in `apps/web/src/ui/beui/lib/ease.ts` (`EASE_OUT`, `EASE_OUT_STRONG`, read from the package). Never retype the curves. Audits and
  plans live in `plans/`. Scoped features waiting to be built are parked in `docs/FEATURES.md`.
- `apps/web/src/app/`: Next.js 16 App Router pages and `actions.ts` (all server actions). Cache Components is
  on: DB reads go in an async child component that calls `await connection()`, wrapped in
  `<Suspense>` with a skeleton sized like the content. See `apps/web/src/app/(app)/page.tsx`.
- `apps/web/src/core/`: ingest pipeline, schedules, metrics, quick-log writes, FX, time zones, connector keys, today's plan (`day-plan.ts`), shell status (`shell.ts`).
- `apps/web/src/domain/`: pure TypeScript (recurrence, streaks, FIFO P&L, money formatting, the quick-log grammar, `?peek=`
  parsing, the route map). No DB, no React.
- `apps/web/src/connectors/`, `apps/web/src/parsers/`, `apps/web/src/rules/`, `apps/web/src/ai/jobs/`: the four extension points.
- `apps/web/src/worker/`: long-running process (bot, laptop activity, job scheduler). `apps/web/src/jobs/`: every scheduled job.
  `apps/web/src/bot/`: Telegram.
- `apps/web/src/ui/`: tokens and components. `apps/web/src/app/globals.css` holds the design tokens.
- Brand: `packages/brand` is the one place for the product name, short name, tagline and logo source
  (`brand.json`, `logo/`). Read the name from `@relife/brand/brand.json`; don't retype it (`npm run brand:check` ratchets
  hard-coded names down to zero, so a rename is one change). `publicReady` stays `false` while the fan-tribute name and
  logo are in use; the public site must not deploy until it is `true`. Internal identifiers (`relife:*`, database names,
  storage keys) never change with the brand.
- Logo: the original ReLIFE logo. `packages/brand/logo/relife-logo.png` is the source;
  `npm run brand` rebuilds `apps/web/public/brand/` (light and dark logos and
  icons, with content-hashed names), `apps/web/src/ui/brand-files.ts` (their paths), `apps/web/src/app/icon.png` /
  `apple-icon.png` and the extension's toolbar icons (`apps/extension/icons/`, the capsule alone on transparent; the
  README header uses the 128 px one). Use `Wordmark` (or `CapsuleMark` for the icon) from `apps/web/src/ui/components/logo.tsx`;
  never redraw the logo.
- Name: the app is ReLife (it was briefly called Savepoint). Internal identifiers use `relife` too (database
  names, `relife:*` events and storage keys, the iCloud inbox path).
- Browser extension: `apps/extension/` (MV3, plain scripts, no build step, typed with JSDoc and `checkJs`; its own
  `AGENTS.md` has the rules). It talks to `/api/activity` (time) and `/api/companion` (the popup's Today tab:
  character, quests, routine checks, goal adds, quick log), both behind the Laptop activity token
  (`apps/web/src/core/companion.ts`); the request and response shapes are in `packages/contract`.
- Vendored UI code: `apps/web/src/ui/beui/` (beui.dev, installed from the `@beui` registry with imports rewritten
  to `@/ui/beui`). Change it only to fit ReLife tokens. `npx shadcn@latest add @beui/<name> -o` overwrites
  `lib/ease.ts` with beUI's own curves: restore it (`git checkout apps/web/src/ui/beui/lib/ease.ts`) after installing.
- Charts: [EvilCharts](https://evilcharts.com/docs), installed unmodified with `npx shadcn@latest add @evilcharts/recharts-<chart>` (run it in `apps/web`, where `components.json` is)
  into `apps/web/src/components/evilcharts/`. Never edit those files (re-run the add command to update them); adapt in the
  wrappers instead. Pages use the wrappers in `apps/web/src/ui/components/charts.tsx`, one per kind of number: `TrendArea` (a measure
  over time), `DailyBars` (a count per day), `RankedBars` (a ranking), `ShareDonut` (shares of a whole),
  `Sparkline` (stat tiles), plus `StackedBars`. Habit adherence keeps its shape-coded strip.

## Adding things

- **New metric or routine:** no code. Use the UI, ⌘K (`coffee 2`) or Telegram. Trackers are created
  on first use.
- **New data source:** one file in `apps/web/src/connectors/<id>.ts` implementing `Connector`
  (`apps/web/src/core/types.ts`), added to the array in `apps/web/src/connectors/index.ts`. Declare `fields` (the
  Connect dialog inputs) and required `env` keys, emit raw events with stable `externalId`s, store
  progress with `ctx.setCursor`, and add a `check(get)` that tests the key or username before it's saved. Give it a `description` and `provides` chips, add its id to a category in
  `GROUPS` (`apps/web/src/ui/components/connector-market.tsx`; unlisted ones fall back to their life area), and
  optionally a logo in `apps/web/public/connectors/` mapped in `apps/web/src/ui/components/app-logo.tsx`. Document it in
  `docs/CONNECTORS.md` and `.env.example`.
- **New parser** (turns a connector's raw events into records): one file in `apps/web/src/parsers/` added to
  `apps/web/src/parsers/index.ts`, plus a fixture in `apps/web/src/parsers/fixtures/` (`{ event, expected }`). `npm test` runs
  every fixture. Bank SMS and bank emails are not read. Spending comes from the connected order apps and from bank or card statement CSVs the user imports (You › Connections › Import a file). A statement row that matches an app order (same amount and currency, both money out, within 2 days) is stored with `linked_to` set to the order and left out of every total. Read spending through `transactionsBetween`, which skips linked rows; a query of your own must add `linked_to is null`.
- **New import kind:** a `core/imports/<kind>.ts` with `preview` and `emit` (added to `KINDS` in `core/imports/index.ts`, with its kind in `domain/imports.ts`), a parser in `apps/web/src/parsers/` with a fixture, pure rules in `apps/web/src/domain/` with tests, and a state in `/dev/ui` (File import). Rows carry `meta.importId` and write entries with `mode: 'fill'`.
- **New alert:** one file in `apps/web/src/rules/` added to `apps/web/src/rules/index.ts` (add `on: ['data.changed']` to also run it when new data lands). Give the `Alert` an `emoji` that says the topic, a `meta`
  line ("Wealth · Today"), one `action` and the exact numbers in `data` (shown in the app and on "Why?", not in the message); `alertText` in `apps/web/src/rules/run.ts` lays them out as a short, phone-notification-style message.
- **New Telegram message:** send it with `notify(user, category, …)` from `apps/web/src/core/outbox.ts`, never `sendMessage`
  directly (only direct replies in `apps/web/src/bot/telegram.ts` skip the outbox). The category (`reminders`, `alerts`,
  `analysis`, `coach`, `events`; rules in `apps/web/src/domain/notify.ts`) decides quiet hours, daily caps and repeats until a
  button is tapped, as chosen in Settings → Notifications. Give messages with buttons a `ref` (`reminder:<id>`,
  `insight:<id>`) so repeats stop once it's handled in the app. Build text with the helpers in `apps/web/src/bot/ui.ts`.
  The same row is also sent as web push to every subscribed browser (`apps/web/src/core/push.ts`, `domain/push.ts` for the
  text, buttons and states; `public/sw.js` shows it and runs a button through `/api/v1/push/action`), as each category's
  "Send to" chips allow. A new button needs an entry in `parseAction` and `actionAllowed` (`domain/push.ts`), or it will
  not appear on push.
- **New device kind or scope:** `core/auth/trust.ts` (`scopesFor`, `narrowScopes`) and `core/auth/pairing.ts`. A route that
  must accept a narrow device (the Android app's `ingest`) uses `authenticate(req, scope)` with its own scope;
  `authenticateAny` is only for sign-out (`devices/me/revoke`); `me` stays at `companion`. `POST /api/v1/health` (`core/v1/health.ts`) turns Health Connect days
  into raw events `day:<date>` and then entries through `parsers/daily.ts` (source `health-connect`).
- **New achievement:** append to `apps/web/src/achievements/index.ts`. `check` reads the shared stats and returns
  progress, so locked ones show how close you are.
- **New scheduled or event-driven job:** one entry in `JOBS` in `apps/web/src/jobs/index.ts`: an `id`, a `schedule`
  (`{ cron }` in the user's time zone, or `{ everyMinutes }`) and `run()`. Add `on: ['some.event']` to also run it
  the moment `emit('some.event')` fires. The engine (`apps/web/src/core/jobs.ts`) keeps one run at a time across the worker
  and the web, remembers next runs across restarts, catches up missed cron runs and backs off after failures.
  New connectors get a `sync:<id>` job automatically and sync as soon as they're connected.
- **New AI job:** `apps/web/src/ai/jobs/<id>.ts`, added to `JOBS` in `apps/web/src/jobs/index.ts`. Use `model(task)`
  from `apps/web/src/ai` and log through `apps/web/src/ai/run.ts`. Write the rule-based answer first and let the model only reword it
  (`ai:area-briefs` is the pattern). A new table needs `npm run db:push` for the main and the mock database before restarting.
- **New area or area tab:** add it to `AREAS` (and `ROUTES` in `apps/web/src/domain/routes.ts` if it has a new URL), give it `kpis`,
  `pinned` and `connectors`; the template, the Life tile and the brief pick it up. Add its Overview cards to `apps/web/src/ui/areas/`.
- **Outcome goals:** rules in `apps/web/src/domain/goals.ts` (tested), wiring in `apps/web/src/core/goals.ts`, UI in `apps/web/src/ui/components/goals/`.
  Separate from `plans`. Every write locks the user row and checks `version`; the AI only drafts and proposes (see docs/AI_COACH.md).
- **New table:** classify it in `apps/web/src/core/data/tables.ts` (export, wipe, import order); the test fails until you do.
  A new `generate('<task>', '<label>')` call needs an entry in `apps/web/src/ai/uses.ts` the same way (the privacy page
  lists it). A new connector may set `reach: 'local' | 'lan' | 'public'` when its data never leaves this machine or
  network; without it the privacy page counts it as an online service.
- **Odd fields:** put them in the `meta` JSON column; promote to a real column only when queried.

## Data rules

- Per-day values are keyed by the user's local date (`core/time.localDate`), never UTC dates.
- Money is stored in its original currency; convert at read time with `core/fx.convert`.
- Re-running any sync or parse must be safe: dedupe on `(source, externalId)` / `externalRef`.
- Nothing syncs until the user connects it on /you/connections. Keys typed there are stored encrypted in
  `connections.secrets_encrypted` and loaded into a key map (`core/secrets.ts`); `.env` only fills blanks.
- Keys can also come from a dotsafe vault: `npm run dev:vault` runs the app under `dotsafe run`, which injects
  them as environment variables (see docs/CONNECTORS.md). Never print or log their values.
- Read connector keys with `env()` from `core/env.ts`, never `process.env`. Never change `process.env` at
  runtime: inside `next dev` it makes Turbopack rebuild and reload the page in a loop.
- Server actions scope every write to `getUser()`.
- `getUser()` is the signed-in person (the request's device token, memoised 5 s). Outside a request (the worker, the Telegram
  bot, a script, a test) it only answers when exactly one person is on the server; with several it throws, so wrap the work in
  `runAs(user, fn)` (`core/context.ts`) or use `ensureOwner()` in a script. Never read `getUser()` inside a `'use cache'`
  function: pass `userId` in. Only `core/party.ts` reads another person's data, and only through the allow-listed
  `memberView`; every other query filters by the caller's `userId`. A new table that holds a person's rows needs a `userId`
  column and a `TABLES` line in `core/data/tables.ts`.
- Several people can share one server (`users.role` is `owner` or `member`, at most 10). Provider keys, `LLM_*`, the Telegram
  bot token and OAuth client ids are the owner's (instance keys, `core/integrations.ts` `isInstanceKey`); connector keys are
  per person and a member never inherits the owner's `.env`. Per-person jobs run once per person under `runAs`, with ids
  `<job>@<userId>`; jobs marked `scope: 'instance'` (heartbeat, backup, prune) run once. Members use the owner's AI model
  unless the owner turns it off (`users.profile.instance.shareAi`). Whole-server backup and restore are the owner's;
  export, wipe and the data folders are per person. `npm run invite` (or Settings → People on this server) makes a join
  link. Migration `0004_multi_user_party` adds roles, parties and per-person run logs.
- Every write is a POST, PUT, PATCH, DELETE or server action. Never write in a GET route or during a render (the demo
  gate and the demo's read-only database connection rely on it). A page that must save something on open (Wealth's
  net-worth snapshot) skips it with `isDemo()`.
- Schema change: edit `apps/web/src/db/schema.ts`, `npm run db:push` while iterating, then `npm run db:generate` and
  commit the new files in `apps/web/drizzle/` (pre-push fails when they are missing). Never edit a migration that has
  shipped. `apps/web/scripts/migrate.ts` (`npm run db:migrate`, the Docker `migrate` service) applies them and adopts a
  database made by `db:push`. The image has no drizzle-kit.
- `RELIFE_DEMO=1` is the strict read-only public demo (`apps/web/src/core/demo.ts`): it needs `RELIFE_MOCK=1`
  (`src/db/index.ts` refuses to start otherwise); the edge gate refuses every non-GET request and every server action
  with 403 "Demo: changes are off"; the database session is read-only; the worker, AI and connectors are off; visitors
  are one synthetic device, so there is no sign-in. New client code that calls a server action must handle the rejection
  (try/catch or `.catch` reaching `toast.error()`): in the demo `ToastProvider` turns that into the one demo toast.
  `RELIFE_CONTAINER=1` marks the Docker image (shopping connectors are skipped there, sign-in hints name
  `docker compose exec web relife signin`).
- Exports never include secrets: no `secrets_encrypted`, cursors, token hashes or saved keys (`core/data/tables.ts` drops them).
  A backup is exact and holds `data/secret.key` (and `data/vapid.json`, the push keys); it is encrypted when `RELIFE_BACKUP_PASSPHRASE` is set and is never offered as a download.
- Imported rows carry `meta.importId` (raw events: `body.importId`), so Undo removes one import. Imports write entries with `mode: 'fill'` and never overwrite live data.

## Gamification

- XP rules are pure functions in `apps/web/src/domain/xp.ts` (tested); `apps/web/src/core/xp.ts` turns days into
  `xp_events` rows. Every row has a unique `ref`, so rescoring a day replaces it instead of adding.
- Two kinds of XP: **consistency** (up to 100 a day split across whatever was due, so adding routines
  never raises the ceiling) and **standard** (fixed measures that mean the same for everyone).
  Synced data earns full XP, typed-in data half and at most 40 a day. Streak multiplier up to ×1.5.
- Fair play: a routine pays from the day after it was created; only today and yesterday are rescored.
- **The System** (Solo Leveling style) issues the daily quests: `apps/web/src/core/system.ts` reads every signal from
  `apps/web/src/core/patterns.ts`, the AI (`plan` model) picks what to train from the stats the user wants to improve
  (Settings → The System, `profile.improve`) and what's slipping, and words it. `apps/web/src/domain/system.ts` (tested)
  keeps it fair: targets are clamped near the usual, ranks E–S come from how often past days met the target,
  quests you'd clear anyway are skipped, difficulty follows your clear rate, connector data clears quests, a
  recorded missed daily pauses new quests the next day and offers explicit recovery choices (smaller step, rest, priorities);
  late imports recheck yesterday all day, so a miss the data now meets clears and lifts the pause (never the reverse),
  and sharp bad changes can offer a modest corrective quest. Unknown measurements are not failures.
  It also reads spending habits from order items (impulse categories and items bought on many days, like a soft
  drink; `habitSignals` in `apps/web/src/domain/basket.ts`): at most one habit quest a day, only when that habit is above
  its usual, never the one cleared yesterday (`balanceHabits`). A sudden spike can still call an emergency quest. Without an
  AI model the rule-based fallback sets the quests. Quests live in `system_quests`; the worker runs it every
  5 minutes and warns at 21:00 (notification category `system`).
- Weekly quests, chests and streak freezes: rules in `apps/web/src/domain/quests.ts` (tested), wiring in `apps/web/src/core/quests.ts`.
  Quests aren't stored: picks are seeded by date and progress is read from `xp_events`. Chests are earned once
  per `ref` and pay XP when opened; freezes cap at 2 and are spent automatically to save a streak.
- Share cards (`apps/web/src/domain/share-card.ts`, tested: kinds, sizes, `SHARE_FIELDS` and their defaults, `cardModel`, the streak
  milestones). `GET /api/share/card?kind=level|streak|achievement|weekly&ref=&show=&theme=&size=square|story` (`app/api/share/card/route.ts`,
  signed in, `Cache-Control: no-store`) draws a PNG with Satori and Resvg called directly (`ui/share/render.tsx`; not `next/og`, whose loader fetches fonts and emoji from CDNs): the numbers are loaded on the server
  (`core/share-card.ts`, `loadShareData`: a level, achievement or week not reached is a 404), never from the query. A card shows
  only the fields the person switched on, only characters the vendored fonts have (`cardText`: other scripts and emoji are dropped, a name with none is left off) and never money, notes, goal reasons, merchants or people; the logo only once
  `brand.publicReady`. Colours come from `packages/tokens/og.json` (generated, covered by `tokens --check`: Satori cannot read oklch)
  and the fonts are the static subsets in `apps/web/assets/og/fonts` (Satori cannot read variable fonts). `ShareCardDialog` is
  mounted once in the app layout and opened with `openShareCard(kind, ref?)` from the level-up screen, the streak-day
  celebration, the HUD, an unlocked achievement, a finished review and a review row in Needs you; it fetches the PNG as a Blob so
  Share, Download and Copy all use the picture on screen. `/dev/ui` draws every state and card from `?fixture=1` data
  (allowed only in mock mode or outside production).
- Templates (`apps/web/src/ui/components/templates/`, "Browse templates" on Plan › Routines and You › Settings, `?templates=1[&pack=<https>]`):
  one window for built-in starter packs, a file, a link (fetched by the browser only; https only, from `raw.githubusercontent.com`, `gist.githubusercontent.com` or this app's own address, 64 KB; the preview names the source), the community list
  (`community/packs/`, fetched from GitHub only after a tap) and "Share my setup". Every route ends in the same preview.
  The format is `relife.pack` v1 (`packages/contract/src/packs.ts`); `planPack` in `domain/packs.ts` is the one pure planner used by
  preview, apply and the areas switch, and `applyPack`/`undoPackImport`/`exportPack` in `core/packs.ts` write: one transaction under
  `lockUser`, every row stamped `meta.pack = { id, version, importId }` (trackers have a `meta` column since migration 0003), Undo
  removes only that import's rows that are still untouched: a goal with check-ins or a decided review, a routine with check-offs or
  one a remaining goal links, and a tracker with entries or one a goal measures are kept (and unmarked); a target the pack set is
  cleared only while it still has the pack's value. Setup shares the routine inserter (`insertRoutines`). Adding is a write,
  so the demo locks the button. Rules for community packs are in `docs/TEMPLATES.md` and enforced by `packages/contract/src/community.test.ts`.
- Keep per-event `kind` and `verified`: a future ranked view will count only standard, verified XP.
  Sharing is opt-in. The share card (above) is made on this server and never uploaded; nothing is posted anywhere by the app.
  Party mode shows people on the same server only what each of them ticked (level, streak, quest progress), never values or
  money. There are no leaderboards or ranked views. The party quest pays a `rare` chest (`ref party:<isoWeek>`, one per person per week however many parties) of kind `bonus`.

## UI bar (non-negotiable)

- Use tokens (`bg-surface`, `text-ink-2`, `var(--cat-health)`), never raw hex in components.
- Category colours are for marks and accents, never body text. Numbers use `tabular-nums`.
- Concentric radius (outer = inner + padding), shadows for depth, borders only for dividers.
- Buttons press to `scale(0.96)`; frequent interactions ≤150ms on opacity/colour only; easing
  `cubic-bezier(0.2, 0, 0, 1)`; name transition properties, never `transition: all`.
- Icon swaps: scale 0.25→1, opacity 0→1, blur 4px→0. Lucide icons, stroke 1.5 next to regular
  text and 2 next to semibold.
- Every state change has a static cue besides motion. Hit areas ≥40px, visible focus,
  reduced motion respected.
- Check new components in `/dev/ui` in light and dark mode, and screenshot changed pages. Use mock
  mode (`npm run dev:mock`) to see pages with data.

## Git and commits

- Never commit: `.env` or any real key, `data/` (holds the key that encrypts saved connector keys),
  `backups/` and export ZIPs, database dumps, real bank messages or account numbers (fixtures use fake numbers), screenshots of
  real data, `.next/`, `node_modules/`, or editor and OS files.
- Files named like `routes 2.ts` or `BUILD_ID 3` are iCloud sync duplicates. Delete them; never commit them.
- Git hooks in `.githooks/` enforce this. `npm install` turns them on (`core.hooksPath`).
  - **pre-commit:** blocks secret-looking strings (including device tokens, `rlf_<kind>_…`), `.env`, `data/`, keys and dumps, iCloud
    duplicates, and files over 2 MB.
  - **pre-push:** runs `npm run typecheck` and `npm test` (every workspace), `npm run tokens -- --check`,
    `npm run brand:check`, a migration check (`drizzle-kit generate` must produce nothing new), and on a Mac with `swift` installed, `swift test` when `apps/mac` or
    `packages/contract/fixtures` changed.
  - Don't bypass them with `--no-verify`; fix the cause.
- CI (GitHub Actions) runs the same checks on every PR, so a skipped hook is still caught:
  - `.github/workflows/ci.yml`: the pre-commit rules over the whole PR diff, tokens, brand, actionlint, typecheck,
    `npm test`, the PostgreSQL integration tests (`npm run test:integration -w apps/web` after `npm run mock:seed -- 42`),
    `next build` for web and site, the extension pack, `swift test` for ReLifeKit in a `swift:6.2` Linux container, and
    the Android job (`./gradlew testDebugUnitTest lintDebug assembleDebug`, run when `.github/ci/touches.sh` finds a change
    to `apps/android`, the contract fixtures, tokens, brand or CI). Make `ci-ok` the one required status check. Every PR
    check lives in `ci.yml`: a path-filtered workflow cannot be required, so it could not block a merge.
  - The hygiene range is the whole PR (`.github/ci/base-sha.sh`: the merge commit's first parent), never only the last push.
  - `.github/workflows/android.yml`: an `android-v*` tag builds the signed release APK and attaches it to a GitHub release.
  - Every check must be able to fail. `npm run ci:selftest` (`.github/ci/selftest.test.mjs`, the `selftest` job) breaks
    each one on purpose in a throwaway copy of the tree and expects it to fail for that reason: the pre-commit rules,
    tokens, brand, the extension version, actionlint, typecheck, `npm test` (a new folder, a `.tsx` test, a file that
    throws on import, a shared package), the integration wiring, the test gate, the clean-tree check, the PR range, the
    Android scope, `ci-ok` and each pre-push step. `CI_SELFTEST_NATIVE=1` adds the Swift and Gradle cases in Docker; the `mac` and `android` jobs run
    those natively. When you add a check, add a case that proves it fails.
  - `.github/ci/test-gate.mjs` wraps the test commands: it fails when no test ran, and `--no-skips` (the integration
    job) fails on any skipped test, so a missing `RELIFE_*_INTEGRATION` flag or a missing `pg_dump` cannot pass as
    "skipped". `ci-ok` (`.github/ci/ci-ok.mjs`) fails on any job that did not succeed, including an unexpected skip.
  - Workflow files go in their own commit (the Git token may lack the `workflow` scope). Dependabot
    (`.github/dependabot.yml`) sends weekly grouped updates.
- `npm test -w apps/web` runs every `src/**/*.test.ts` it finds (the `*.integration.test.ts` files skip themselves
  unless their `RELIFE_*_INTEGRATION` flag is set), so a test in a new folder needs no script change.
- Commit only files related to the change. Review `git status` and `git diff --cached` before
  committing; never use `git add -A` blindly.
- Commit messages: Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`, `test:`),
  imperative mood, subject ≤72 characters, body explains why.
- `AGENTS.md` changes made by `next dev` belong in the commit (see the block at the top).
- Before pushing: `npm run typecheck`, `npm test`, and for UI changes a look in light and dark mode.

## Commands

All from the repo root (they delegate to `apps/web` with `-w apps/web`).

- `npm run dev`: http://127.0.0.1:3030 plus the worker. Port 3000 is often taken by other projects,
  and two dev servers on one port make pages reload endlessly.
- `npm run dev:mock`: random data in `relife_mock`, on port 3001. It builds into `apps/web/.next-mock`, so it runs
  beside `npm run dev`. `RELIFE_MOCK_ONBOARDED=1` skips setup.
- `npm test` · `npm run typecheck`: run in every workspace that has them. `npm run build` · `npm run db:push` · `npm run db:generate` · `npm run db:migrate`
- `npm run tokens` regenerates the token outputs (`-- --check` fails if they are stale); `npm run brand` rebuilds
  the logo files; `npm run brand:check`; `npm run contract:check` runs the contract fixtures test.
- `docker compose up -d` starts only Postgres on 5442 (development). `COMPOSE_PROFILES=app` runs the whole app from the
  image (docs/SELF_HOSTING.md), `--profile ai` adds Ollama, `--profile demo` the read-only demo on port 3001.
- `npm run service -- install|restart|stop|logs`: the production app as a LaunchAgent (macOS only; starts at login). Stop it
  before `npm run dev`; they share port 3030. After the move into `apps/web`, run `install` once more so the
  LaunchAgent's working directory is `apps/web`.
- `npm run backup` writes a backup now (`pg_dump` plus `secret.key`, `vapid.json` and library covers, in `RELIFE_BACKUP_DIR`; the nightly `backup`
  job does it at 03:30, needs the PostgreSQL 16 client tools, `RELIFE_PG_BIN` if they are not on PATH). `npm run restore` lists them,
  `npm run restore -- <file> [--yes] [--force] [--no-safety-backup]` restores one with ReLife stopped. `npm run import -- <export.zip>`
  restores an export into an empty install.
- Scripts under `apps/web/scripts/` run from `apps/web`: `npx tsx --env-file=../../.env scripts/<file>.ts`.
- If the checkout is in iCloud Drive, pause sync while moving folders; delete any "file 2" duplicates it makes.
