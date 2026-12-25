import { Injectable } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { env } from '../../config';

export type BackupState = 'NOT_SET_UP' | 'OK' | 'FAILED' | 'STALE' | 'NEVER';
export interface BackupReport {
  configured: boolean; state: BackupState; problem: boolean; message: string;
  lastSuccessAt?: string; ageHours?: number; lastAttemptAt?: string; lastError?: string; sets?: number; totalBytes?: number; encrypted?: boolean;
  lastDb?: { file: string; bytes: number }; offsite?: { configured: boolean; lastOkAt?: string; lastError?: string }; staleAfterHours: number;
}

/** Reads the status file that docker/backup.sh writes next to the backups (mounted read-only into the API). */
export function readBackupStatus(dir: string, staleAfterHours: number, now = Date.now()): BackupReport {
  const base = { staleAfterHours };
  const file = join(dir, 'status.json');
  if (!existsSync(file)) return { ...base, configured: false, state: 'NOT_SET_UP', problem: false, message: 'No backup service has reported yet. On the server, check that the backup container is running (see the deployment guide).' };
  let s: any;
  try { s = JSON.parse(readFileSync(file, 'utf8')); } catch { return { ...base, configured: true, state: 'FAILED', problem: true, message: 'The backup status file cannot be read.' }; }
  const ageHours = s.lastSuccessAt ? Math.max(0, (now - Date.parse(s.lastSuccessAt)) / 3_600_000) : undefined;
  let state: BackupState = 'OK', message = 'The last backup finished and was checked.';
  if (s.status === 'failed') { state = 'FAILED'; message = `The last backup failed: ${s.lastError || 'unknown error'}.`; }
  else if (ageHours === undefined) { state = 'NEVER'; message = 'No backup has finished yet.'; }
  else if (ageHours > staleAfterHours) { state = 'STALE'; message = `The last good backup is ${Math.round(ageHours)} hours old.`; }
  const offProblem = !!(s.offsite?.configured && s.offsite?.lastError);
  return { ...base, configured: true, state, problem: state !== 'OK' || offProblem, message: offProblem && state === 'OK' ? `Backups are fine, but copying them elsewhere failed: ${s.offsite.lastError}` : message,
    lastSuccessAt: s.lastSuccessAt || undefined, ageHours: ageHours === undefined ? undefined : Math.round(ageHours * 10) / 10, lastAttemptAt: s.lastAttemptAt, lastError: s.lastError || undefined,
    sets: s.sets, totalBytes: s.totalBytes, encrypted: s.encrypted, lastDb: s.lastDb, offsite: s.offsite && { configured: !!s.offsite.configured, lastOkAt: s.offsite.lastOkAt || undefined, lastError: s.offsite.lastError || undefined } };
}

@Injectable()
export class SystemService {
  backup(): BackupReport { return readBackupStatus(env.BACKUP_DIR, env.BACKUP_STALE_HOURS); }
}
