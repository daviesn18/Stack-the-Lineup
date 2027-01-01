// The teams Settings lists, shared by the web and Android.

import { useCallback, useEffect, useMemo, useState } from 'react';

import { isOwner, ownerDisplayName } from '@/data/sharing';
import { listTeams } from '@/data/teams';
import type { TeamData } from '@/data/teamStore';

export interface ListedTeam { id: string; name: string; colorHex: string; sharedBy: string | null; coachCount: number }

const listed = (d: TeamData): ListedTeam => ({
  id: d.team.id, name: d.team.name, colorHex: d.team.colorHex,
  sharedBy: isOwner(d.access) ? null : ownerDisplayName(d.access), coachCount: d.access.coaches.length,
});

/**
 * `open` is the team the coach is working on; `known` is a list kept from last
 * time, shown until the real one is here. `demo` lists `demoTeams` instead.
 */
export function useSettingsTeams({ open, known, demo, demoTeams }: { open?: TeamData; known?: ListedTeam[] | null; demo?: boolean; demoTeams?: TeamData[] }) {
  const [fetched, setFetched] = useState<ListedTeam[] | null>(known ?? null);
  const [settled, setSettled] = useState<'loading' | 'ready' | 'failed'>('loading');
  // The open team and any other that's been visited, as they are now: the list was read once.
  const [live, setLive] = useState<Record<string, ListedTeam>>({});

  useEffect(() => {
    if (demo) return;
    let on = true;
    listTeams().then((t) => { if (on) { setFetched(t); setSettled('ready'); } }, () => { if (on) setSettled('failed'); });
    return () => { on = false; };
  }, [demo]);

  const teams = useMemo(() => {
    const all = fetched ?? (demoTeams ?? []).map(listed);
    const mine = open ? listed(open) : null;
    const list = mine && !all.some((t) => t.id === mine.id) ? [mine, ...all] : all;
    return list.map((t) => (t.id === mine?.id ? mine : live[t.id] ?? t));
  }, [fetched, demoTeams, open, live]);

  const seen = useCallback((d: TeamData) => {
    const t = listed(d);
    setLive((l) => (JSON.stringify(l[t.id]) === JSON.stringify(t) ? l : { ...l, [t.id]: t }));
  }, []);
  const forget = useCallback((id: string) => setFetched((t) => t?.filter((x) => x.id !== id) ?? t), []);

  return { teams, loading: !fetched && settled === 'loading' && !demo, failed: !fetched && settled === 'failed', seen, forget };
}
