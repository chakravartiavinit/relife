# Privacy

ReLife runs on your own machine. Your data lives in a Postgres database you control, and nothing leaves it unless you
connect a service or an AI model. The in-app page **You › Settings › Data & privacy** (`/you/settings/data`) shows the same
facts for your own install, built from the real code: the connector list, the AI call list, `LLM_MASK` and the last
30 days of AI calls. This file is the written version.

**No analytics or telemetry.** The app sends nothing about how you use it, to us or anyone else.

## What each source reads

Nothing syncs until you connect it in You › Connections. Each source declares how far its data travels
(`Connector.reach` in `apps/web/src/core/types.ts`):

| Reach | Meaning | Sources |
|---|---|---|
| This machine | Read on this machine, nothing is sent out. | Laptop activity, the iPhone Shortcuts inbox (the inbox file itself syncs through iCloud Drive) |
| Your network | A service on your own network. | Anki (AnkiConnect) |
| Public data | An open service that is sent nothing about you. | Exchange rates |
| Online service | Everything else: ReLife asks the service with your key or sign-in. | The other sources |

How a source connects, from what its Connect dialog asks for:

- **Sign-in with the service** (OAuth): ReLife keeps the tokens encrypted.
- **Browser sign-in** (shopping apps): you sign in once in a Chrome window; cookies stay in `data/browser/`, which only your account can open (mode 0700). Chrome is started with `--use-mock-keychain` so the visible login window and the hidden sync windows read the same cookies without a Keychain prompt; that means the cookie files are not encrypted by the operating system, so do not sync or copy `data/` anywhere you would not put a password.
- **API key**: sent only to that service.
- **Public username**: nothing secret.

Bank SMS and bank emails are not read. Spending comes from connected order apps (and bank CSV files you import).

## Laptop activity (the Chrome extension and the Mac app)

The extension sends each stretch of focused time to your own server: the site's name, the page's **path and title**
(not the query or fragment), the start and end, and, for a video or course page, its series, episode and progress.
It sends the path and title even when you have not turned on **page details** (the optional all-sites permission):
Chrome gives the extension the active tab's title and address through its `tabs` permission, and the title is what sorts
a YouTube video into lessons or entertainment and what the Activity page lists. A tab title can name a mail thread or a
bank page, so this is stored in your database for 90 days. To keep a site out, exclude it from the popup (nothing is
recorded or sent for it) or pause tracking; incognito windows are never tracked. Page details add what the page itself
says (channel, episode, lesson, progress, cover picture); a page can claim anything there, so the server bounds what it
accepts: counts are capped, overlapping stretches count once, only a few series are added to the Library on their own per
day, and a cover a page picked on its own is fetched only from that page's own site. The Mac app sends app names only.

## What goes to an AI model

Only when you set a model (`LLM_DEFAULT`, or `LLM_CHAT`, `LLM_PLAN`, `LLM_PARSE`). A `local` provider (Ollama, LM Studio,
`LOCAL_LLM_URL`) stays on your machine or network; any other provider is a cloud service. Every call is listed in
`apps/web/src/ai/uses.ts`, a test fails when a call is missing from it, and `llm_runs` records the task, model, token
counts and time (never the prompt).

| Call | What it sends |
|---|---|
| Ask your coach (`chat.ask`) | Your question and the last few messages, a digest of your last 28 days (routine and tracker averages, spending totals, top merchants, goals, quests, screen-time totals), your profile text, and what the coach's lookup tools return from your data. |
| Area one-liners (`briefs.area`) | The rule-written line for each area and the facts behind it. Only to reword it. |
| Sorting new sites and apps (`job.classify-sites`) | Names of websites and Mac apps ReLife does not know yet. No addresses, page titles or times. |
| Morning nudges (`job.daily-nudge`) | The same digest. |
| Goal drafts (`goals.draft`) | The goal you typed and the names and units of your trackers and routines. Sensitive measures (weight, calories, medication, symptoms) are left out. |
| Weekly review (`job.weekly-review`) | The same digest and the numbers behind each goal review that is due. |
| Starter routines in setup (`plan.onboarding-routines`) | What you wrote about yourself in setup, your goals text, your areas and existing routines. |
| Live alerts (`rule.watch`) | A table of today, yesterday and this week against your usual for spending, crypto prices and positions, health and work, plus the stats you want to improve. Only when something moved. |
| Reading an order page (`parse.orders.<app>`) | The visible text of one order-history page, when the app's own data was not usable. |
| The System's daily quests (`system.*`) | The quest candidates ReLife computed, your recent quests, patterns across areas and this week's screen-time totals. |

**Masking.** Unless `LLM_MASK=false`, long digit runs, card numbers written in groups (`4111 1111 1111 1111`,
`4111-1111-1111-1111`; only when they pass a card check, so lists of counts and ranges are left alone), phone numbers (`+91 98765 43210`, or `98765 43210` after a word like phone or call), account numbers with a letter prefix (`AC123456789012`) and
UPI handles are hidden before a prompt leaves. It is applied once, to the system text, prompt and messages of every
model call (`generate()` in `apps/web/src/ai/run.ts`, patterns in `apps/web/src/ai/mask.ts`), so it covers the text you
typed in your profile and setup too. Masking does not hide merchant names, amounts, routine names or the rest of your
profile text: those still go to a cloud model. Order ids of 17 digits or more are left as they are, because the model
must copy them back exactly. Use a local model if that matters to you.

**Limits on AI use.** Each person can make 200 model calls per 24 hours (`LLM_DAILY_CALLS`; `0` removes the limit), and
the Telegram bot answers one question per chat at a time. The owner pays for the shared model, so these keep one person
(or a flood of messages) from running up the bill.

**What the model can put in a message.** Text the model writes into a Telegram or push message has any web link
is made inert (`amazon[.]in`, `https[:]//…`), so it reads the same but nothing opens, and an order it reads from a page is kept only when the page shows a matching total (and id).
Text from imported pages can try to steer a model; these checks make that harmless to your messages and spending.

## Messages

Telegram, when you connect it: message text passes through Telegram's servers. The bot answers only your own private chat with it; a group chat is never linked, and a group that was linked earlier stops working.

Browser push, when you turn it on for a device: the notification (title and body, clipped) is encrypted for that browser and
passes through its push service (Google, Mozilla or Apple). The service sees that a message was sent, not what it says.
Subscriptions stay out of exports; a backup holds them (and `data/vapid.json`, the keys they belong to).

## Fetched without your data

- Exchange rates from `open.er-api.com`.
- Coin logos from CoinGecko, by symbol, for coins you hold.
- Library cover pictures from the page of a course or show you added (public addresses only).

## What never leaves

- The database and everything in it.
- The key that protects saved keys (`data/secret.key`, or `RELIFE_SECRET_KEY`).
- Each saved key goes only to its own service, never to an AI model.
- Browser profiles for shopping apps (`data/browser/`).
- Exports and backups, until you move them yourself.
- Window contents: the Mac watcher records only the name of the app in front and the time.

## Sharing a server

One ReLife server can hold several people (a household or friends; built for about ten). Each person has their own routines,
money, keys and devices, and the app only ever shows you your own.

- **The person who runs the server can read everything stored on it**, including the other people's data and their saved
  connector keys (one server encryption key protects them all). Tell the people you invite. The invite dialog says so.
- Members use the owner's AI model by default, so what is sent to the provider goes under the owner's key. The owner can turn
  this off, and sees how many calls each person made, never what was in them.
- **Party mode** is opt-in. People in a party see only what each of them ticked: name, level, streak, today as a count, quest
  progress as a percentage, achievement names. Never values, health numbers, money, routine names, notes, goals, Coach messages
  or sources. Nobody is ranked. Whether you are on track for the party quest counts even if you tick nothing.
- Each person can export or delete their own data. The owner cannot delete theirs while others are on the server, and an
  import into a shared server is refused (it would replace everyone). Backups cover the whole server and are the owner's.
- Telegram: one bot per server; each person links their own chat, and a chat that nobody linked gets nothing.

## Your copy of the data

- **Export** (`GET /api/export`, the Export button): a ZIP with one JSON Lines file per table, CSVs of entries, payments,
  trades and routine checks, and a manifest. It never contains saved keys, OAuth tokens, sync progress, device token
  hashes or push subscriptions (turn notifications on again on each browser). Connections keep only their non-secret settings (a username, a URL). Import it into an empty install with
  `npm run import -- <file>` (`relife import <file>` in Docker). ZIP64 is not used: a single file or archive over 4 GB fails with a clear error.
- **Backups** (`npm run backup`, or `relife backup` in Docker; nightly at 03:30): one `.tar.gz` of the database, `secret.key`, `vapid.json` (the push keys) and library covers in
  `RELIFE_BACKUP_DIR`. It is exact, so it **contains the key**: plain archives let anyone holding the file read your saved
  keys. Set `RELIFE_BACKUP_PASSPHRASE` to encrypt them (a lost passphrase is a lost backup), or keep the key in
  `RELIFE_SECRET_KEY`, which is then left out of the archive. A backup is never offered as a browser download.
- **Delete everything** (You › Settings › Data & privacy): removes everything ReLife knows about you, browser sign-ins and
  library pictures and push subscriptions included. Signed-in devices, your region, the theme and `data/secret.key` stay. Backups and exports
  you already made are not touched: delete those yourself.
