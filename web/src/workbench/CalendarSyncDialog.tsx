// Sync calendar: link a team's GameChanger calendar, pull it again, or stop
// syncing (iOS ScheduleImportView). The fetch and merge happen server-side in
// the schedule-sync Edge Function; see data/teamStore syncCalendar.

import { useState } from 'react';

import { canChangeSettings } from '@/data/sharing';
import { useTeam } from '@/data/teamStore';

import { Dialog, Group } from './controls';
import { plural } from './gameStatus';
import { PrimaryButton, SecondaryButton, SUB } from './Shell';
import { useWorkbench } from './state';
import { C } from './theme';

const STEPS = [
  'In GameChanger, open your team and go to Settings.',
  'Tap Schedule Sync, then Sync Schedule to your calendar.',
  'Tap Copy Calendar Link.',
  'Paste the link below.',
];

export function syncedMessage(r: { added: number; updated: number }) {
  if (!r.added && !r.updated) return 'Your schedule is up to date.';
  const parts = [r.added && `${plural(r.added, 'new game')}`, r.updated && `${r.updated} updated`].filter(Boolean);
  return `Schedule synced: ${parts.join(', ')}.`;
}

export function CalendarSyncDialog({ onClose }: { onClose(): void }) {
  const w = useWorkbench();
  const { data, syncCalendar, unlinkCalendar } = useTeam();
  const stored = data?.calendar.url ?? null;
  const owner = !!data && canChangeSettings(data.access);
  const [url, setUrl] = useState(stored ?? '');
  const [busy, setBusy] = useState<'sync' | 'unlink' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const typed = url.trim();
  const newLink = owner && typed !== '' && typed !== stored;
  const canSync = !busy && (newLink || !!stored);

  const sync = async () => {
    if (!canSync) return;
    setBusy('sync');
    setError(null);
    const r = await syncCalendar(newLink ? typed : undefined);
    setBusy(null);
    if (!r.ok) { if (r.error) setError(r.error); return; }
    w.showToast(syncedMessage(r));
    onClose();
  };

  const unlink = async () => {
    setBusy('unlink');
    setError(null);
    const r = await unlinkCalendar();
    setBusy(null);
    if (!r.ok) { if (r.error) setError(r.error); return; }
    w.showToast('Stopped syncing your calendar. Imported games stay.');
    onClose();
  };

  return (
    <Dialog title={stored ? 'Sync calendar' : 'Import your schedule'} subtitle="From GameChanger" onClose={onClose} width={560}
      footer={<>
        {stored && owner && (
          <button className="h-link" onClick={unlink} disabled={!!busy} style={{ fontSize: 14, color: C.red }}>
            {busy === 'unlink' ? 'Stopping…' : 'Stop syncing'}
          </button>
        )}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <SecondaryButton onClick={onClose}>Cancel</SecondaryButton>
          <PrimaryButton height={32} onClick={sync} disabled={!canSync}>
            {busy === 'sync' ? 'Syncing…' : stored && !newLink ? 'Sync now' : 'Import schedule'}
          </PrimaryButton>
        </span>
      </>}>
      <form onSubmit={(e) => { e.preventDefault(); sync(); }} style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {STEPS.map((s, i) => (
            <li key={s} style={{ display: 'flex', gap: 12, alignItems: 'baseline', fontSize: 14 }}>
              <span className="num" style={{ flexShrink: 0, width: 22, height: 22, borderRadius: 11, background: C.blue, color: '#fff', fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
        <Group label="Calendar link">
          <div style={{ padding: '10px 12px' }}>
            <input className="field" aria-label="Calendar link" value={url} onChange={(e) => setUrl(e.target.value)}
              placeholder="webcal://…" autoFocus={owner && !stored} readOnly={!owner} spellCheck={false}
              style={{ width: '100%', boxSizing: 'border-box' }} />
          </div>
        </Group>
        <div style={{ fontSize: 13, color: SUB, lineHeight: '18px' }}>
          {!owner && <>Only the head coach can change the link. </>}
          New games and reschedules update in place. Lineups you&apos;ve already planned aren&apos;t touched, and we check
          for changes each time you open the team.
          {data?.calendar.syncedAt && <> Last synced {ago(data.calendar.syncedAt)}.</>}
        </div>
        {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.red }}>{error}</p>}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function ago(d: Date) {
  const min = Math.round((Date.now() - d.getTime()) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${plural(min, 'minute')} ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${plural(h, 'hour')} ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
