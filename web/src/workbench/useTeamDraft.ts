// Saving a team's settings as the coach goes, shared by the web and Android.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import type { SyncStatus } from '@/data/lineupSync';
import { MAX_COACH_NAME, setMyCoachName } from '@/data/sharing';
import { useTeam } from '@/data/teamStore';

import { changeCount, draftFromTeam, draftProblems, savable, teamWithChanges, unfinished, type SettingsDraft } from './teamSettings';

/** Long enough to take a burst of clicks or typing as one save. */
const SAVE_AFTER_MS = 500;

/** Runs `save` shortly after each change while `due`, and right away when the page goes. */
function useSaveSoon(due: boolean, change: unknown, save: () => void) {
  const latest = useRef(save);
  useEffect(() => { latest.current = save; });
  useEffect(() => {
    if (!due) return;
    const timer = setTimeout(() => latest.current(), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [change, due]);
  // A layout effect, so this goes before the team itself closes (Android stops its syncing then).
  useLayoutEffect(() => () => latest.current(), []);
}

/**
 * The team's settings with this visit's edits on top, saved shortly after each
 * one and on the way out. `setProblems` hears what's half filled in and can't
 * be saved yet. On Android a change also waits while the phone has no
 * connection (`sync.behind`, always false on the web).
 */
export function useTeamDraft(setProblems: (problems: string[]) => void) {
  const { data, updateTeam, sync } = useTeam();
  const team = data!.team;
  const saved = useMemo(() => draftFromTeam(team), [team]);
  const [edits, setEdits] = useState<Partial<SettingsDraft>>({});
  const draft: SettingsDraft = { ...saved, ...edits };
  const ready = savable(saved, draft);
  const unsaved = changeCount(saved, ready) > 0;
  const editing = Object.keys(edits).length > 0;
  const problems = editing ? draftProblems(draft) : [];
  if (unsaved && sync.behind) problems.push(whyWaiting(sync));
  const waiting = problems.join('\n');

  useSaveSoon(unsaved && !sync.behind, edits, () => {
    if (!unsaved || sync.behind) return;
    updateTeam(teamWithChanges(team, saved, ready));
    setEdits(unfinished);
  });

  useEffect(() => { setProblems(waiting ? waiting.split('\n') : []); }, [waiting, setProblems]);
  useEffect(() => () => setProblems([]), [setProblems]);

  return { draft, problems, unsaved, editing, set: (p: Partial<SettingsDraft>) => setEdits((e) => ({ ...e, ...p })) };
}

const whyWaiting = (sync: SyncStatus) => (sync.conflicts
  ? "This team's lineup also changed on another device. Open the team to choose which to keep."
  : 'Waiting for a connection.');

/** A coach who joined sets their own name on the team, whatever else is the head coach's. */
export function useMyName(demo?: boolean) {
  const { data, refresh, reload, sync } = useTeam();
  const { team, access } = data!;
  const [typed, setTyped] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'saving' | string>('idle');
  const name = typed?.trim() ?? access.myName;
  const due = name !== access.myName && name.length > 0 && name.length <= MAX_COACH_NAME;

  useSaveSoon(due && !sync.behind, typed, () => {
    if (!due || demo || sync.behind) return;
    setState('saving');
    setMyCoachName(team.id, name).then(Platform.OS === 'android' ? reload : refresh).then(() => {
      setTyped((t) => (t?.trim() === name ? null : t));
      setState('idle');
    }).catch((e: Error) => setState(e.message));
  });

  const problem = typed === null ? null : !name ? 'Add your name.' : name.length > MAX_COACH_NAME ? `Use ${MAX_COACH_NAME} letters or fewer.` : null;
  const waiting = problem ?? (due && sync.behind ? whyWaiting(sync) : null);
  return {
    value: typed ?? access.myName, set: setTyped,
    /** What keeps it from being saved, if anything does. */
    waiting,
    help: waiting ?? (state === 'saving' ? 'Saving…' : state === 'idle' ? 'The other coaches see it, and it goes on lineups you finalize.' : state),
  };
}
