import assert from 'node:assert/strict'
import { test } from 'node:test'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { chmodSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dataDir, privateDataDir, tightenDataPermissions } from './paths'

test('data lives at the repo root, not inside apps/web', () => {
  delete process.env.RELIFE_DATA_DIR
  const dir = dataDir()
  assert.equal(basename(dir), 'data')
  assert.ok(isAbsolute(dir))
  assert.notEqual(basename(dirname(dir)), 'web')
  assert.equal(dir, resolve(import.meta.dirname, '..', '..', '..', '..', 'data'))
  assert.equal(dataDir('coins', 'index.json'), join(dir, 'coins', 'index.json'))
})

test('RELIFE_DATA_DIR moves it', () => {
  process.env.RELIFE_DATA_DIR = '/var/lib/relife'
  assert.equal(dataDir('library'), '/var/lib/relife/library')
  process.env.RELIFE_DATA_DIR = 'backup/data'
  assert.equal(dataDir(), resolve(import.meta.dirname, '..', '..', '..', '..', 'backup', 'data'))
  delete process.env.RELIFE_DATA_DIR
})

test('backups go to RELIFE_BACKUP_DIR, else backups/ at the repo root', async () => {
  const { backupDir } = await import('./paths')
  const top = resolve(import.meta.dirname, '..', '..', '..', '..')
  delete process.env.RELIFE_BACKUP_DIR
  assert.equal(backupDir(), join(top, 'backups'))
  process.env.RELIFE_BACKUP_DIR = '/backups'
  assert.equal(backupDir('a.tar.gz'), '/backups/a.tar.gz')
  process.env.RELIFE_BACKUP_DIR = 'disk/relife'
  assert.equal(backupDir(), join(top, 'disk', 'relife'))
  delete process.env.RELIFE_BACKUP_DIR
})

test('privateDataDir makes the data folder and every level below it 0700; tightenDataPermissions closes what was left open', () => {
  const mode = (p: string) => statSync(p).mode & 0o777
  const root = mkdtempSync(join(tmpdir(), 'relife-paths-'))
  process.env.RELIFE_DATA_DIR = join(root, 'data')
  try {
    const dir = privateDataDir('browser', 'u1', 'amazon')
    assert.equal(dir, dataDir('browser', 'u1', 'amazon'))
    for (const p of [dataDir(), dataDir('browser'), dataDir('browser', 'u1'), dir]) assert.equal(mode(p), 0o700, p)
    // An older install: open folders and key files.
    mkdirSync(dataDir('imports'), { mode: 0o755 }); chmodSync(dataDir('imports'), 0o755); chmodSync(dataDir(), 0o755)
    writeFileSync(dataDir('secret.key'), 'k', { mode: 0o644 }); chmodSync(dataDir('secret.key'), 0o644)
    writeFileSync(dataDir('vapid.json'), '{}'); chmodSync(dataDir('vapid.json'), 0o644)
    tightenDataPermissions()
    assert.deepEqual([mode(dataDir()), mode(dataDir('imports')), mode(dataDir('secret.key')), mode(dataDir('vapid.json'))], [0o700, 0o700, 0o600, 0o600])
    tightenDataPermissions() // nothing missing is an error
  } finally { delete process.env.RELIFE_DATA_DIR }
})

// A folder this user cannot chmod (root's /usr stands in for a bind mount owned by another uid, NFS root-squash, exFAT): the write must go on.
test('a folder that refuses chmod does not break privateDataDir or tightenDataPermissions; it is warned about once', { skip: process.getuid?.() === 0 }, (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  process.env.RELIFE_DATA_DIR = '/usr'
  try {
    assert.equal(privateDataDir(), '/usr')
    assert.equal(privateDataDir(), '/usr')
    tightenDataPermissions()
    assert.equal(warn.mock.callCount(), 1)
    assert.match(String(warn.mock.calls[0].arguments[0]), /cannot restrict \/usr to its owner \(EPERM\)/)
  } finally { delete process.env.RELIFE_DATA_DIR }
})
