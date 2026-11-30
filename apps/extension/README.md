<img src="icons/icon128.png" width="64" height="64" alt="" align="right">

# ReLife browser extension

ReLife in your toolbar. The popup's **Today** tab shows your level, today's quests and routines (check them off
there) and takes quick logs. In the background it measures focused time on each site (and YouTube video, and course
page) and sends it to **your own** ReLife on this computer. Nothing goes anywhere else.

## Install (Chrome, Arc, Brave, Edge)

1. Open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked** and choose this `apps/extension` folder.
2. Click the toolbar icon and press **Connect**. It opens the settings page, where the address defaults to
   `http://127.0.0.1:3030` (change it for a server on another computer; Chrome asks before the extension may reach it).
   A bare name such as `relife.example.com` means `https://`; only this computer and private-network addresses
   (`192.168.…`, `10.…`, `.local`, `.lan`, `.home.arpa`, `.internal`, a single-word name such as `nas`, IPv6 `::1`, `fe80::` and `fd…`,
   Tailscale's `100.64–127.…`) default to `http://`, and any other plain-`http` server
   must be typed as `http://…`. Changing the address clears the saved token (the token belongs to the server it came
   from), so connect again or paste the new server's token. Since 0.8.1 even a change of scheme counts: switching
   `http://host` to `https://host` (or back) for the same host also clears the token.
   Press **Connect** there: the page shows an 8-character code.
3. In the app, open **You › Connections › Laptop activity › Connect the Chrome extension** and type the code. The
   settings page notices within a couple of seconds, stores the sign-in and says **Connected**. (**Open the approve page**
   opens the same screen from a link.) Keep the settings tab open until it does: the code lives for 10 minutes.

The server gives the extension a device with the `companion` scope: it can record activity and read Today, never wealth
data or connector keys. Disconnect it any time under **You › Settings › Devices**. A pairing request names this device
("Chrome on macOS") so you know what you are approving.

**Fallback: a pasted token.** Under **Paste a token instead** (settings page or popup) put a token from **You ›
Connections › Laptop activity › Legacy token**, or the `ACTIVITY_TOKEN` in the server's `.env`, and press **Save and
test**. Use it for a server older than the pairing flow (it answers 404 to `/api/v1/hello`) or when you cannot reach
the app to type a code.

The token, either way, is kept in `chrome.storage.local`, which only the extension's own pages and worker can read
(content scripts in web pages cannot).

## Which sites it can read

At install the extension asks for **no website access**: Chrome shows only "Read your browsing history" (the `tabs`
permission, which gives the address and title of the tab in front) and no "read and change all your data on all
websites". The time tracking below works from that alone.

**Page details** are opt-in. On the settings page, turn on **Read page details on websites** and Chrome asks to let the
extension read all sites. Then a content script (`content.js`) is registered with `chrome.scripting.registerContentScripts`
for the sites you allowed. It tells the extension whether a video is playing, the YouTube channel, and a course or show's
lesson, episode and progress: what makes watching count as active time, and what feeds the Library. Without it, a
site's time is still counted by address and title, but video time does not count as activity and the Library gets no
episodes. It never runs on the address this extension connects to (the dashboard), and it does not run in
incognito. Turn the switch off and the access is removed; reload open tabs to include or drop a page. Updating from a
version before 0.8 turns this off: the old build ran on every site.

## Today, from the toolbar

The popup opens on **Today** (it remembers the tab you last used):

- Your level and title, XP to the next level, XP earned today, your streak (amber until you've done something today)
  and streak freezes.
- **Quick log** takes the same words as ⌘K and Telegram: `water 250`, `mood 4`, `coffee 2`, `spent 120 chai`.
  Opened with the shortcut, the box is ready to type into.
- **Quests**: the System's quests with their rank, progress and XP (your data clears them), quantity goals with a
  one-tap **+250**, and today's routines and medicines. Tap a routine's box to check it off or undo it. Level-ups
  and achievements show as a toast.
- **Screen time** today by kind, with an **Activity** link to the Time page (Life › Time).

The **This page** tab has what it had before: the site's time and what it counts as, and its library item.

The toolbar icon shows how many quests and routines are still open, a tick once everything's done, `off` while
paused and `!` when ReLife can't be reached. Turn the number off on the settings page.

## Shortcuts and menus

- `Alt+Shift+R` opens the popup; `Alt+Shift+P` pauses or resumes tracking. Change them at `chrome://extensions/shortcuts`.
- Right-click the toolbar icon for **Pause tracking**, **Send to ReLife now** and **Open ReLife**.

## Settings page

Right-click the icon → **Options** (or the gear → **Sites, library and shortcuts**): the connection, sync status
(last send and any error, what's waiting) with **Send now**, the sites you don't track (add or remove), the items
tracked from this browser, and the shortcuts.

## What it records

- The site, page path (no query string) and page title of the tab in front, while you're active or a video
  is playing. Idle for 2 minutes, another app in front, or a locked screen stops the clock.
- On YouTube, the channel name too, so lessons count as learning and the rest as entertainment.
- On anything you chose with **Track this…** (a course, show or anime, video series, book): the lesson or
  episode and "x of y" progress when the page shows it. Shows and YouTube playlists are matched by series,
  so every episode counts toward the same item. Its cover picture (or the site's icon) is copied once into
  ReLife's `data/library`.

## Shows, anime and courses, on their own

While an episode or lesson plays (Crunchyroll, Netflix, Hotstar, course sites, YouTube playlists…), its series is
added to ReLife's Library by itself, no "Track this" needed: a show or anime on an entertainment site, a course on a
learning one. Each episode is logged for good: its name, number and season, its length, how far in you got and the
time spent. Library cards show the last one and open the full list. Detection reads the page's structured data
(TVEpisode, Episode, VideoObject), its meta tags or the series link and heading; just browsing a show's page doesn't
add it.

## Choosing what a site counts as

The popup shows the site you're on (with its time today and what it counts as: tap a chip to change it), the course or show it belongs to, and today's time by kind. The gear opens the connection settings.
ReLife re-sorts that site's past time too. The same picker is on ReLife's Time page (Life › Time), next to each site.
Sites and Mac apps the built-in list doesn't know are sorted once by your AI model (only the site or app name is
sent), and your own choice always replaces that guess.

Never recorded: incognito windows, sites you exclude from the popup, page contents, keystrokes, form fields. The page's
title and path are sent for every site you don't exclude, even with page details off (see `docs/PRIVACY.md`).
Click the **Tracking** pill at the top of the popup (or press `Alt+Shift+P`) to pause everything until you resume; the eye button next to a site stops tracking that site.

## How it sends

Every 30 seconds it posts the current stretch and any finished ones to `POST /api/activity` with your token.
If ReLife isn't running, it keeps up to 2,000 stretches and sends them later, even after the browser restarts.
Every two minutes (and when the popup opens) it reads `GET /api/companion` for the Today tab and the badge;
checks, goal adds and quick logs go to `POST /api/companion`. The same token covers both.

## Updating

After pulling a new version, press the reload arrow on the extension card in `chrome://extensions`, then refresh the
tabs that were already open. Chrome keeps the old copy running in open tabs until they reload; it stops on its own
and no longer logs "Extension context invalidated", but it doesn't track either.

Uploads are clipped to what the server accepts, so an unusually long page title can't block the queue, and a long
offline backlog goes out in batches. A batch the server refuses with a 400, 413 or 422 is dropped instead of
being retried, so one bad stretch can never hold up the rest; any other failure (a 401, a 404, a 421 for a Host the server
doesn't allow yet, a 5xx) is kept and retried.

## Developing

- Colors, radii and easing come from `tokens.css`, generated from `packages/tokens` (`npm run tokens` at the repo root).
  `popup.html` and `options.html` link it before `popup.css`.
- The code is plain JS, type-checked with JSDoc: `npm run typecheck -w apps/extension`. Server shapes come from
  `@relife/contract` (see `globals.d.ts` for the shared globals and storage keys).
- `npm run pack -w apps/extension` writes `dist/relife-extension-<version>.zip` for the Chrome Web Store (without
  the type-checking files and scripts). Bump `manifest.json`'s version with each change, and `package.json`'s to match (`node apps/extension/scripts/check-version.mjs` fails when they differ; CI runs it).
- Toolbar and popup icons: `npm run icons -w apps/extension` (add a Lucide name in `scripts/icons.mjs`).
