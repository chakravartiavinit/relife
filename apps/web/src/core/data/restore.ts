import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rename, rm, lstat } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { isMock, sql } from '@/db'
import { backupDir, dataDir, privateDataDir, tightenDataPermissions } from '../paths'
import { decryptRow } from '../secrets'
import { BACKUP_FORMAT, BACKUP_VERSION, backupNow, type BackupManifest } from './backup'
import { decryptFile, isEncrypted } from './crypto'
import { DEMO_MESSAGE, isDemo } from '../demo'
import { currentKey, fingerprint, keyFilePath } from './key'
import { databaseName, requirePgTool, spawnTo, pgEnv } from './pg'
import brand from '@relife/brand/brand.json'

// Restore a backup (core/data/backup.ts) over this database. Every check that can fail runs before anything is changed:
// the archive is decrypted and unpacked into a temp folder first, and the key it needs is compared with the key in effect.

export type RestoreOptions = {
  /** Skip the typed confirmation. */
  yes?: boolean
  /** Restore even though the saved keys in the backup would not be readable. */
  force?: boolean
  /** Take a `pre-restore` backup first (default). Never taken when the database is empty. */
  safetyBackup?: boolean
  /** Asks the person to type `expected`; resolves true when they did. */
  confirm?: (expected: string) => Promise<boolean>
  log?: (line: string) => void
}

export type RestoreResult = { readable: number; total: number; safety?: string; replacedKey?: string; manifest: BackupManifest }

const WORKER_FRESH_MS = 3 * 60_000
const STOP_HINT = `Stop ${brand.name} first (\`npm run service -- stop\`, or \`docker compose stop web worker\`), then run this again.`

/** True when the app is (probably) running: a recent worker heartbeat, or other sessions on this database. */
async function appRunning(): Promise<string | null> {
  try {
    const [hb] = await sql`select at from heartbeats where name = 'worker'`
    const age = hb ? Date.now() - new Date(hb.at as string).getTime() : Infinity
    // A worker that was just stopped still looks alive until its last check-in is old enough: say so.
    if (age < WORKER_FRESH_MS) return `The ${brand.name} worker checked in ${Math.round(age / 1000)} seconds ago, and counts as running for 3 minutes after its last check-in (${Math.ceil((WORKER_FRESH_MS - age) / 1000)} more seconds).`
  } catch { /* no table yet: an empty database */ }
  const [{ n }] = await sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend'`
  return n > 0 ? `${n} other ${n === 1 ? 'connection is' : 'connections are'} open on this database.` : null
}

/** Nothing of yours in it: a fresh install, or a database that has no tables yet. */
async function databaseIsEmpty(): Promise<boolean> {
  try {
    const [r] = await sql`select (select count(*) from entries) + (select count(*) from raw_events) + (select count(*) from transactions) + (select count(*) from trackers) + (select count(*) from schedules) as n,
      coalesce((select bool_or(profile->>'onboardedAt' is not null) from users), false) as onboarded`
    return Number(r.n) === 0 && !r.onboarded
  } catch { return true }
}

/** The unpacked files are copied into data/ later: refuse anything that is not a plain file or folder (a symlink could point outside). */
export async function checkUnpacked(dir: string): Promise<void> {
  for (const name of ['secret.key', 'vapid.json']) {
    const f = await lstat(join(dir, 'data', name)).catch(() => null)
    if (f && !f.isFile()) throw new Error(`This backup is not safe to restore: data/${name} is not a plain file.`)
  }
  const walk = async (d: string): Promise<void> => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      if (e.isDirectory()) await walk(join(d, e.name))
      else if (!e.isFile()) throw new Error(`This backup is not safe to restore: data/library/${join(relative(join(dir, 'data', 'library'), d), e.name)} is a link or special file.`)
    }
  }
  const lib = await lstat(join(dir, 'data', 'library')).catch(() => null)
  if (lib && !lib.isDirectory()) throw new Error('This backup is not safe to restore: data/library is not a folder.')
  if (lib) await walk(join(dir, 'data', 'library'))
}

export async function restoreBackup(file: string, o: RestoreOptions = {}): Promise<RestoreResult> {
  const log = o.log ?? (() => {})
  if (isDemo()) throw new Error(DEMO_MESSAGE)
  if (isMock) throw new Error('Restore is off in mock mode: it would overwrite the mock database.')
  const pgRestore = await requirePgTool('pg_restore')
  const running = await appRunning()
  if (running) throw new Error(`${running} ${STOP_HINT}`)

  await mkdir(backupDir(), { recursive: true, mode: 0o700 })
  const work = await mkdtemp(join(backupDir(), '.restore-'))
  try {
    // 1. Open the archive (decrypt, unpack) and read what it says about itself.
    let archive = file
    if (await isEncrypted(file)) {
      const pass = process.env.RELIFE_BACKUP_PASSPHRASE
      if (!pass) throw new Error('This backup is encrypted. Set RELIFE_BACKUP_PASSPHRASE to its passphrase and run this again.')
      archive = join(work, 'archive.tar.gz')
      await decryptFile(file, archive, pass)
    }
    const dir = join(work, 'x')
    await mkdir(dir)
    await spawnTo('tar', ['-xzf', archive, '-C', dir]).catch((e) => { throw new Error(`Cannot open ${file}: ${(e as Error).message}`) })
    if (!existsSync(join(dir, 'manifest.json')) || !existsSync(join(dir, 'db.dump'))) throw new Error(`This is not a ${brand.name} backup (manifest.json or db.dump is missing).`)
    const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')) as BackupManifest
    if (manifest.format !== BACKUP_FORMAT) throw new Error(`This is not a ${brand.name} backup.`)
    if (typeof manifest.version !== 'number' || manifest.version > BACKUP_VERSION) throw new Error(`This backup is version ${manifest.version}, newer than this ${brand.name} understands (${BACKUP_VERSION}). Update ${brand.name} first.`)

    await checkUnpacked(dir)

    // 2. The key that will be in effect afterwards has to open the saved keys the backup holds.
    const backupKey = join(dir, 'data', 'secret.key')
    const effective = process.env.RELIFE_SECRET_KEY ? fingerprint(process.env.RELIFE_SECRET_KEY)
      : existsSync(backupKey) ? fingerprint(readFileSync(backupKey, 'utf8')) : currentKey().fingerprint
    if (manifest.savedKeys > 0 && effective !== manifest.key.fingerprint) {
      const msg = `Saved connector keys in this backup were encrypted with key ${manifest.key.fingerprint ?? '(unknown)'}. Set RELIFE_SECRET_KEY to that key or unset it${effective ? ` (the key in effect is ${effective})` : ' (no key is in effect)'}.`
      if (!o.force) throw new Error(`${msg} Use --force to restore anyway: those ${manifest.savedKeys} saved keys will then read as not saved.`)
      log(`Warning: ${msg}`)
    }

    // 3. Confirm.
    const expected = `RESTORE ${databaseName()}`
    log(`Backup of ${manifest.db} from ${manifest.createdAt.slice(0, 16).replace('T', ' ')} (${manifest.reason}).`)
    if (!o.yes && !(await o.confirm?.(expected))) throw new Error('Cancelled. Nothing was changed.')

    // 4. A safety backup of what is here now, unless there is nothing to lose.
    let safety: string | undefined
    if (o.safetyBackup !== false && !(await databaseIsEmpty())) {
      safety = (await backupNow({ reason: 'pre-restore' })).file
      log(`Safety backup: ${safety}`)
    }

    // 5. The database, in one transaction: an error leaves the old data as it was.
    log('Restoring the database…')
    await spawnTo(pgRestore, ['--clean', '--if-exists', '--no-owner', '--no-privileges', '--single-transaction', '--exit-on-error', '-d', databaseName()], { env: pgEnv(), input: join(dir, 'db.dump') })

    // 6. The key file (the old one is renamed, never deleted) and the library covers.
    let replacedKey: string | undefined
    if (existsSync(backupKey)) {
      const mine = keyFilePath()
      if (existsSync(mine) && readFileSync(mine, 'utf8').trim() !== readFileSync(backupKey, 'utf8').trim()) {
        replacedKey = `${mine}.replaced-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`
        await rename(mine, replacedKey)
        log(`Your previous key file was kept as ${replacedKey}`)
      }
      privateDataDir()
      await cp(backupKey, mine, { force: true })
      await chmod(mine, 0o600)
    }
    // The push keys go with the subscriptions in the database (the old file is kept aside, like the key file). Keys set in
    // RELIFE_VAPID_PRIVATE_KEY win over the file either way.
    const backupVapid = join(dir, 'data', 'vapid.json')
    if (existsSync(backupVapid)) {
      const mine = dataDir('vapid.json')
      if (existsSync(mine) && readFileSync(mine, 'utf8').trim() !== readFileSync(backupVapid, 'utf8').trim()) {
        const kept = `${mine}.replaced-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`
        await rename(mine, kept)
        log(`Your previous push keys were kept as ${kept}`)
      }
      privateDataDir()
      await cp(backupVapid, mine, { force: true })
      await chmod(mine, 0o600)
    }
    if (existsSync(join(dir, 'data', 'library'))) await cp(join(dir, 'data', 'library'), dataDir('library'), { recursive: true, force: true })

    tightenDataPermissions()

    // 7. Do the saved keys open?
    const saved = await sql`select user_id, connector_id, secrets_encrypted from connections where secrets_encrypted is not null`
    let readable = 0
    for (const r of saved) { try { decryptRow({ userId: r.user_id as string, connectorId: r.connector_id as string, secretsEncrypted: r.secrets_encrypted as Buffer }); readable++ } catch { /* unreadable */ } }
    return { readable, total: saved.length, safety, replacedKey, manifest }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}
