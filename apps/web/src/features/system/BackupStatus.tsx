import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { dateTimeIST } from '@/lib/format';

const mb = (b?: number) => (b === undefined ? '' : b > 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const useBackupStatus = (enabled = true) => useQuery({ queryKey: ['backup-status'], enabled, queryFn: () => api<any>('/system/backup'), refetchInterval: 10 * 60_000, staleTime: 5 * 60_000 });

/** Red strip at the top of the app, shown to the admin only when the backup is failing or has stopped. */
export function BackupBanner() {
  const q = useBackupStatus();
  if (!q.data?.problem) return null;
  return <div role="alert" className="border-b border-danger bg-paper px-4 py-2 text-sm text-danger">Backup problem: {q.data.message} <a href="/system" className="underline">Details</a></div>;
}

export function SystemPage() {
  const q = useBackupStatus(), r = q.data;
  return (
    <div className="mx-auto max-w-3xl p-6">
      <h1 className="font-display text-2xl">System</h1>
      <h2 className="mt-6 font-medium">Backups</h2>
      {!r ? <p className="mt-2 text-sm text-muted">{q.isError ? (q.error as Error).message : 'Loading…'}</p> : (
        <div className={`mt-2 rounded-lg border bg-paper p-5 text-sm ${r.problem ? 'border-danger' : 'border-line'}`}>
          <div className={`font-medium ${r.problem ? 'text-danger' : ''}`}>{r.state === 'OK' ? 'Working' : r.state === 'NOT_SET_UP' ? 'Not reporting' : r.state === 'STALE' ? 'Out of date' : r.state === 'NEVER' ? 'No backup yet' : 'Failed'}</div>
          <p className="mt-1">{r.message}</p>
          {r.configured && <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1">
            <dt className="text-muted">Last good backup</dt><dd>{r.lastSuccessAt ? `${dateTimeIST(r.lastSuccessAt)} (${r.ageHours} h ago)` : 'never'}</dd>
            <dt className="text-muted">Last attempt</dt><dd>{r.lastAttemptAt ? dateTimeIST(r.lastAttemptAt) : ''}</dd>
            <dt className="text-muted">Backups kept</dt><dd>{r.sets} ({mb(r.totalBytes)})</dd>
            <dt className="text-muted">Latest database file</dt><dd>{r.lastDb?.file} {mb(r.lastDb?.bytes)}</dd>
            <dt className="text-muted">Encrypted</dt><dd>{r.encrypted ? 'Yes' : 'No — set BACKUP_PASSPHRASE to encrypt'}</dd>
            <dt className="text-muted">Copy kept elsewhere</dt><dd>{r.offsite?.configured ? (r.offsite.lastError ? `Failed: ${r.offsite.lastError}` : r.offsite.lastOkAt ? `OK (${dateTimeIST(r.offsite.lastOkAt)})` : 'Waiting') : 'Not set up — a backup on the same disk is not enough'}</dd>
          </dl>}
          <p className="mt-4 text-xs text-muted">A warning appears at the top of the app when no good backup has been made for {r.staleAfterHours} hours. To restore, see "Backups and restore" in the deployment guide.</p>
        </div>)}
    </div>);
}
