// What the Android app keeps on the phone so it works without a signal: each
// team as last seen (with lineup changes not sent yet), the team list, and
// whether the coach has Pro. In the app's private storage, under the coach's
// account, and erased when they sign out.

import type { SavedTeam, SyncData } from './lineupSync';

const PREFIX = 'stl.phone.';
const DATES = new Set(['gameDate', 'lastFinalizedAt', 'archivedAt', 'date', 'lastSyncedAt', 'syncedAt', 'createdAt', 'joinedAt']);
const revive = (k: string, v: unknown) => (DATES.has(k) && typeof v === 'string' ? new Date(v) : v);

const store = (): Storage | undefined => { try { return globalThis.localStorage; } catch { return undefined; } };
const keyOf = (userId: string, what: string) => `${PREFIX}${userId.toUpperCase()}.${what}`;

function get<T>(key: string): T | null {
  try {
    const raw = store()?.getItem(key);
    return raw ? (JSON.parse(raw, revive) as T) : null;
  } catch {
    return null;
  }
}
/** Throws when the phone can't store it (full), so a change is never said to be kept when it isn't. */
const put = (key: string, value: unknown) => store()?.setItem(key, JSON.stringify(value));

const teamKey = (userId: string, teamId: string) => keyOf(userId, `team.${teamId.toUpperCase()}`);
export const readTeam = <D extends SyncData>(userId: string, teamId: string) => get<SavedTeam<D>>(teamKey(userId, teamId));
export const writeTeam = <D extends SyncData>(userId: string, teamId: string, saved: SavedTeam<D>) => put(teamKey(userId, teamId), saved);
export const forgetTeam = (userId: string, teamId: string) => store()?.removeItem(teamKey(userId, teamId));

export const readList = <T>(userId: string, what: 'teams' | 'pro') => get<T>(keyOf(userId, what));
export function writeList(userId: string, what: 'teams' | 'pro', value: unknown): void {
  try { put(keyOf(userId, what), value); } catch { /* only a convenience */ }
}

const keys = () => {
  const s = store();
  return s ? Array.from({ length: s.length }, (_, i) => s.key(i)).filter((k): k is string => !!k?.startsWith(PREFIX)) : [];
};

/** The teams this phone has a copy of. */
export function copiedTeams(userId: string): string[] {
  const prefix = keyOf(userId, 'team.');
  return keys().filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
}

/** Erases everything, or everything but one coach's. */
export function erase(exceptUserId?: string): void {
  const kept = exceptUserId && keyOf(exceptUserId, '');
  for (const k of keys()) if (!kept || !k.startsWith(kept)) store()?.removeItem(k);
}
