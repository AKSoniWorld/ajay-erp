import { beforeAll, describe, expect, it } from '@jest/globals';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

let readBackupStatus: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ readBackupStatus } = await import('../src/modules/system/system.service'));
});
const NOW = Date.parse('2026-12-05T12:00:00Z');
const dir = (status?: object | string) => { const d = mkdtempSync(join(tmpdir(), 'st-')); if (status !== undefined) writeFileSync(join(d, 'status.json'), typeof status === 'string' ? status : JSON.stringify(status)); return d; };
const ok = { status: 'ok', lastAttemptAt: '2026-12-05T03:00:00Z', lastSuccessAt: '2026-12-05T03:00:00Z', lastError: '', sets: 5, totalBytes: 1000, encrypted: true, lastDb: { file: 'ajay-x.gz', bytes: 9 }, offsite: { configured: false, lastOkAt: '', lastError: '' } };

describe('backup status for the admin', () => {
  it('no status file yet: not set up, but not an alarm', () => { expect(readBackupStatus(dir(), 36, NOW)).toMatchObject({ configured: false, state: 'NOT_SET_UP', problem: false }); });
  it('a recent good backup is OK', () => { const r = readBackupStatus(dir(ok), 36, NOW); expect(r).toMatchObject({ state: 'OK', problem: false, ageHours: 9, encrypted: true, sets: 5 }); });
  it('a failed backup is a problem and says why', () => {
    const r = readBackupStatus(dir({ ...ok, status: 'failed', lastError: 'mongodump failed: auth' }), 36, NOW); expect(r).toMatchObject({ state: 'FAILED', problem: true }); expect(r.message).toContain('mongodump failed');
  });
  it('a backup that stopped running shows as stale even if the last attempt looked fine', () => {
    const r = readBackupStatus(dir({ ...ok, lastSuccessAt: '2026-12-01T03:00:00Z' }), 36, NOW); expect(r).toMatchObject({ state: 'STALE', problem: true }); expect(r.ageHours).toBeGreaterThan(96);
  });
  it('never succeeded; unreadable file; a failing copy elsewhere is flagged', () => {
    expect(readBackupStatus(dir({ ...ok, lastSuccessAt: '' }), 36, NOW)).toMatchObject({ state: 'NEVER', problem: true });
    expect(readBackupStatus(dir('{not json'), 36, NOW)).toMatchObject({ state: 'FAILED', problem: true });
    expect(readBackupStatus(dir({ ...ok, offsite: { configured: true, lastError: 'no route' } }), 36, NOW)).toMatchObject({ state: 'OK', problem: true });
  });
});
