import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { spawnSync } from 'child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { gunzipSync } from 'zlib';

/**
 * docker/backup.sh with a stand-in `mongodump` (no database needed): a good backup is kept and reported; a failed, empty or corrupt
 * one is never kept and — the old bug — never deletes the good backups already there.
 */
/** These run the real shell scripts with stand-in programs, which needs a Unix shell. On Windows run them in WSL or Docker (they also run in CI on Linux). */
const suite = process.platform === 'win32' ? describe.skip : describe;
const SCRIPT = resolve(__dirname, '../../../docker/backup.sh');
let root: string, bin: string, backups: string, uploads: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'bk-')); bin = join(root, 'bin'); backups = join(root, 'backups'); uploads = join(root, 'uploads');
  mkdirSync(bin); mkdirSync(backups); mkdirSync(uploads);
  writeFileSync(join(uploads, 'photo.jpg'), 'pretend photo');
  // stand-in mongodump: like the real one with --archive --gzip it packs the whole archive (magic bytes + data), unless told to misbehave
  writeFileSync(join(bin, 'mongodump'), `#!/bin/sh
for a in "$@"; do case "$a" in --archive=*) out="\${a#--archive=}";; esac; done
[ "$FAKE_DUMP" = "fail" ] && { echo "Failed: authentication failed" >&2; exit 1; }
[ "$FAKE_DUMP" = "empty" ] && { : > "$out"; exit 0; }
[ "$FAKE_DUMP" = "badmagic" ] && { printf 'NOTADUMPFILE' > "$out"; exit 0; }
[ "$FAKE_DUMP" = "packedjunk" ] && { echo 'not a dump' | gzip > "$out"; exit 0; }
{ printf '\\155\\342\\231\\201'; echo "collections of the shop"; } | gzip > "$out"
[ "$FAKE_DUMP" = "cut" ] && { head -c 30 "$out" > "$out.cut"; mv "$out.cut" "$out"; }
exit 0
`);
  chmodSync(join(bin, 'mongodump'), 0o755);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const run = (env: Record<string, string> = {}) => spawnSync('sh', [SCRIPT, '--once'], { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}`, BACKUP_DIR: backups, UPLOADS_DIR: uploads, MONGO_URI: 'mongodb://x/y', ...env } });
const status = () => JSON.parse(readFileSync(join(backups, 'status.json'), 'utf8'));
const files = () => readdirSync(backups).filter(f => !f.startsWith('.') && f !== 'status.json').sort();
/** an older backup set, with a modification date `daysOld` days ago */
const oldSet = (stamp: string, daysOld: number) => { for (const n of [`ajay-${stamp}.gz`, `uploads-${stamp}.tgz`]) { const p = join(backups, n); writeFileSync(p, 'old backup'); const t = new Date(Date.now() - daysOld * 86_400_000); utimesSync(p, t, t); } };

suite('a good backup', () => {
  it('writes the database dump and the photos, checks them, and reports success', () => {
    const r = run(); expect(r.status).toBe(0);
    const f = files(); expect(f.filter(n => /^ajay-.*\.gz$/.test(n))).toHaveLength(1); expect(f.filter(n => /^uploads-.*\.tgz$/.test(n))).toHaveLength(1);
    expect(status()).toMatchObject({ status: 'ok', lastError: '', encrypted: false, sets: 1 }); expect(status().lastSuccessAt).toMatch(/^\d{4}-\d\d-\d\dT/); expect(status().lastDb.bytes).toBeGreaterThan(4);
    expect(readdirSync(backups).some(n => n.startsWith('.work-'))).toBe(false);                      // no half-finished leftovers
  });
  it('clears away what a backup left behind when the server was switched off in the middle of it, but not one that is running', () => {
    const at = (name: string, hours: number) => { const d = join(backups, name); mkdirSync(d); writeFileSync(join(d, 'db.gz'), 'half'); const t = new Date(Date.now() - hours * 3_600_000); utimesSync(d, t, t); };
    at('.work-2020-01-01-000000', 24); at('.work-now', 0); expect(run().status).toBe(0);
    expect(readdirSync(backups).filter(n => n.startsWith('.work-'))).toEqual(['.work-now']);
  });
});

suite('a bad backup', () => {
  it('a failed dump is reported and never touches the good backups — even ones older than the keep period (the old bug)', () => {
    oldSet('2020-01-01-000000', 400); oldSet('2020-01-02-000000', 399);
    const r = run({ FAKE_DUMP: 'fail' }); expect(r.status).not.toBe(0);
    expect(status()).toMatchObject({ status: 'failed' }); expect(status().lastError).toContain('authentication failed');
    expect(files()).toEqual(['ajay-2020-01-01-000000.gz', 'ajay-2020-01-02-000000.gz', 'uploads-2020-01-01-000000.tgz', 'uploads-2020-01-02-000000.tgz']);   // all still there
  });
  it('an empty dump or a file that is not a dump is refused and not kept', () => {
    for (const mode of ['empty', 'badmagic', 'packedjunk', 'cut']) { const r = run({ FAKE_DUMP: mode }); expect(r.status).not.toBe(0); expect(status().lastError).toContain('not a valid archive'); expect(files()).toEqual([]); }
  });
  it('a missing photos folder is a failure, not a silent skip', () => {
    rmSync(uploads, { recursive: true }); expect(run().status).not.toBe(0); expect(status().lastError).toContain('photos folder'); expect(files()).toEqual([]);
  });
  it('after a failure the last good time is still reported', () => {
    expect(run().status).toBe(0); const ok = status().lastSuccessAt;
    run({ FAKE_DUMP: 'fail' }); expect(status()).toMatchObject({ status: 'failed', lastSuccessAt: ok });
  });
});

suite('keeping and tidying', () => {
  it('after a good backup old sets go, but the newest few are always kept', () => {
    for (let d = 1; d <= 5; d++) oldSet(`2020-01-0${d}-000000`, 100 - d);                            // 5 old sets, all past the 14 days
    expect(run({ BACKUP_KEEP_DAYS: '14', BACKUP_MIN_KEEP: '3' }).status).toBe(0);
    const dbs = files().filter(n => n.startsWith('ajay-')); expect(dbs).toHaveLength(3);              // the new one + the 2 newest old ones
    expect(dbs).toContain('ajay-2020-01-05-000000.gz'); expect(dbs).toContain('ajay-2020-01-04-000000.gz'); expect(dbs).not.toContain('ajay-2020-01-01-000000.gz');
    expect(files().filter(n => n.startsWith('uploads-'))).toHaveLength(3);                           // photos go together with their database set
  });
  it('recent backups are not removed', () => {
    for (let d = 1; d <= 5; d++) oldSet(`2026-01-0${d}-000000`, d);
    run({ BACKUP_KEEP_DAYS: '14', BACKUP_MIN_KEEP: '1' }); expect(files().filter(n => n.startsWith('ajay-'))).toHaveLength(6);
  });
});

suite('encryption and a second copy', () => {
  it('with a passphrase every file is encrypted and can be opened again with it', () => {
    expect(run({ BACKUP_PASSPHRASE: 'correct horse' }).status).toBe(0);
    const enc = files().find(n => n.startsWith('ajay-'))!; expect(enc).toMatch(/\.gz\.enc$/); expect(status().encrypted).toBe(true);
    const back = spawnSync('openssl', ['enc', '-d', '-aes-256-cbc', '-pbkdf2', '-pass', 'pass:correct horse', '-in', join(backups, enc)]);
    expect(back.status).toBe(0); const dump = gunzipSync(back.stdout); expect(dump.subarray(0, 4).toString('hex')).toBe('6de29981'); expect(dump.toString('latin1')).toContain('collections of the shop');
    const wrong = spawnSync('openssl', ['enc', '-d', '-aes-256-cbc', '-pbkdf2', '-pass', 'pass:wrong', '-in', join(backups, enc)]); expect(wrong.status).not.toBe(0);
  });
  it('a failing copy-to-elsewhere is reported but the local backup is kept', () => {
    const r = run({ BACKUP_OFFSITE_CMD: 'echo "no route to host" >&2; exit 1' }); expect(r.status).toBe(0);
    expect(status()).toMatchObject({ status: 'ok', offsite: { configured: true, lastOkAt: '' } }); expect(status().offsite.lastError).toContain('no route to host'); expect(files()).toHaveLength(2);
  });
  it('a working copy command gets the new file names and is reported OK', () => {
    const marker = join(root, 'copied.txt'); run({ BACKUP_OFFSITE_CMD: `echo "$BACKUP_NEW_DB" > ${marker}` });
    expect(readFileSync(marker, 'utf8')).toContain('ajay-'); expect(status().offsite.lastOkAt).toMatch(/^\d{4}/); expect(status().offsite.lastError).toBe('');
  });
});

suite('restore script', () => {
  const restore = resolve(__dirname, '../../../scripts/restore.sh');
  const fakeDocker = () => { const log = join(root, 'docker.log'); writeFileSync(join(bin, 'docker'), `#!/bin/sh\necho "ARGS: $*" >> ${log}\ncase " $* " in *" exec "*) cat >> ${log}.in;; esac\nexit 0\n`); chmodSync(join(bin, 'docker'), 0o755); return log; };
  it('refuses without the confirmation, and restores (decrypting) with --yes', () => {
    const log = fakeDocker(); expect(run({ BACKUP_PASSPHRASE: 'pw' }).status).toBe(0);
    const db = join(backups, files().find(n => n.startsWith('ajay-'))!), env = { PATH: `${bin}:${process.env.PATH}`, BACKUP_PASSPHRASE: 'pw', COMPOSE: 'docker compose -f x.yml' };
    expect(spawnSync('sh', [restore, db], { encoding: 'utf8', input: 'no\n', env }).status).toBe(1); expect(existsSync(log)).toBe(false);          // nothing happened
    const ok = spawnSync('sh', [restore, '--yes', db], { encoding: 'utf8', env }); expect(ok.status).toBe(0);
    expect(readFileSync(log, 'utf8')).toContain('mongorestore --archive --gzip --drop'); expect(gunzipSync(readFileSync(`${log}.in`)).subarray(0, 4).toString('hex')).toBe('6de29981');
  });
  it('a wrong or missing passphrase stops everything BEFORE the database is touched', () => {
    const log = fakeDocker(); run({ BACKUP_PASSPHRASE: 'pw' }); const db = join(backups, files().find(n => n.startsWith('ajay-'))!);
    const base = { PATH: `${bin}:${process.env.PATH}`, COMPOSE: 'docker compose' };
    const none = spawnSync('sh', [restore, '--yes', db], { encoding: 'utf8', env: base }); expect(none.status).not.toBe(0);
    const wrong = spawnSync('sh', [restore, '--yes', db], { encoding: 'utf8', env: { ...base, BACKUP_PASSPHRASE: 'not-it' } }); expect(wrong.status).not.toBe(0); expect(wrong.stderr).toContain('Nothing was changed');
    expect(existsSync(log)).toBe(false);                                                                  // docker was never called
  });
  it('a damaged file is refused', () => {
    const log = fakeDocker(), bad = join(root, 'ajay-bad.gz'); writeFileSync(bad, 'garbage not a dump');
    expect(spawnSync('sh', [restore, '--yes', bad], { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}` } }).status).toBe(3); expect(existsSync(log)).toBe(false);
  });
});
