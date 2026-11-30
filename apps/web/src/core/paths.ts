import { chmodSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

// Runtime state (the key that encrypts saved connector keys, Chrome profiles, caches) lives in data/ at the repo root,
// outside apps/web. The server always runs with apps/web as its working directory (npm -w apps/web, the LaunchAgent),
// and the repo root is found by walking up to the package.json with workspaces, so scripts run from anywhere. RELIFE_DATA_DIR moves the whole folder (a backup disk, a container volume).

/** The folder whose package.json declares workspaces (the repo root), found by walking up from the working directory. */
let cached: string | undefined
function root() {
  if (cached) return cached
  let dir = resolve(/* turbopackIgnore: true */ process.cwd())
  for (;;) {
    const pkg = join(dir, 'package.json')
    if (existsSync(pkg) && 'workspaces' in JSON.parse(readFileSync(pkg, 'utf8'))) return (cached = dir)
    const up = dirname(dir)
    if (up === dir) throw new Error('Cannot find the repo root (a package.json with workspaces) above ' + process.cwd())
    dir = up
  }
}

/** The data folder, or a path inside it: `dataDir('browser', id)`. */
export function dataDir(...parts: string[]) {
  // A relative RELIFE_DATA_DIR is read from the repo root, where .env is, not from apps/web.
  const custom = process.env.RELIFE_DATA_DIR
  return join(custom ? resolve(root(), custom) : join(root(), 'data'), ...parts)
}

/** An owner-only folder (0700): what data/ holds is bank statements, health exports, keys and browser logins. */
function ownerOnly(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  bestEffortChmod(dir, 0o700)
  return dir
}

/** Where chmod is refused (a bind mount owned by another user, NFS root-squash, exFAT or NTFS) the folder stays as it is: say so once, never fail the write. */
let warned = false
function bestEffortChmod(path: string, mode: number) {
  try { chmodSync(path, mode) } catch (e) {
    if (!warned && (e as NodeJS.ErrnoException).code !== 'ENOENT') { warned = true; console.warn(`[data] cannot restrict ${path} to its owner (${(e as NodeJS.ErrnoException).code}); check who can read this folder`) }
  }
}

/** `dataDir(...parts)`, made with mode 0700 (the data folder and every folder between it and the last part; an existing one is tightened). */
export function privateDataDir(...parts: string[]) {
  ownerOnly(dataDir())
  let dir = dataDir()
  for (const part of parts) dir = ownerOnly(join(dir, part))
  return dir
}

/** Owner-only on what an older version, or a restore, left open: the data folder and its main subfolders (0700), the key files (0600). A missing one is skipped. */
export function tightenDataPermissions() {
  for (const d of ['', 'imports', 'library', 'browser']) bestEffortChmod(dataDir(d), 0o700)
  for (const f of ['secret.key', 'vapid.json']) bestEffortChmod(dataDir(f), 0o600)
}

/**
 * Where backups are written (`npm run backup`, the nightly job): `RELIFE_BACKUP_DIR`, else `backups/` at the repo root.
 * A relative path is read from the repo root, like RELIFE_DATA_DIR. Not inside `data/`: a backup holds `secret.key`, and
 * a folder of its own can be put on another disk or synced without the rest.
 */
export function backupDir(...parts: string[]) {
  const custom = process.env.RELIFE_BACKUP_DIR
  return join(custom ? resolve(root(), custom) : join(root(), 'backups'), ...parts)
}
