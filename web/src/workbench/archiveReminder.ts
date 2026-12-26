// The reminder to archive a finished game, shared by the web and Android
// (iOS: Archive Nudge in ContentView, Ready to Archive in GameLogsView).
// Season stats and pitcher rest only count archived games.

import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { signal } from '@/data/analytics';
import { isNudgeQuiet, nudgeDismissedAt, rememberNudgeDismissed } from '@/data/archiveNudge';
import { canEdit } from '@/data/sharing';

import { archiveMessage, readyToArchive } from './season';
import { useWorkbench } from './state';

/** The time, kept current across an app or tab left open overnight. */
function useNow(): [Date, (now: Date) => void] {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setNow(new Date()); });
    return () => sub.remove();
  }, []);
  return [now, setNow];
}

/** The open game is over, finalized and not archived, and this coach can archive it. */
export function useReadyToArchive(): boolean {
  const w = useWorkbench();
  const [now] = useNow();
  return canEdit(w.access) && readyToArchive(w.lineup, now);
}

/** Lineups already counted as reminded, so moving between screens doesn't count again. */
const counted = new Set<string>();

/** The reminder on the first screen: null when there's nothing to say, or the coach said "Not yet" today. */
export function useArchiveNudge(): { message: string; accept(): void; dismiss(): void } | null {
  const w = useWorkbench();
  const teamId = w.team.id;
  const [now, setNow] = useNow();
  const [dismissedAt, setDismissedAt] = useState(() => nudgeDismissedAt(teamId));
  const show = canEdit(w.access) && readyToArchive(w.lineup, now) && !isNudgeQuiet(dismissedAt, now);
  const lineupId = w.lineup.id;
  useEffect(() => {
    if (!show || counted.has(lineupId)) return;
    counted.add(lineupId);
    signal('archive.nudge.shown', { gameCount: 1 });
  }, [show, lineupId]);
  if (!show) return null;
  return {
    message: archiveMessage(w.lineup),
    accept: () => signal('archive.nudge.accepted'),
    dismiss: () => {
      const at = new Date();
      rememberNudgeDismissed(teamId, at.getTime());
      setDismissedAt(at.getTime());
      setNow(at);
      signal('archive.nudge.dismissed');
    },
  };
}
