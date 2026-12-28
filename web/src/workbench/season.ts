// Season numbers and pitch count rules shared by the web and Android screens.
// Pure, so neither screen pulls in the other's components.

import { displayName, isInfield, isOutfield, type FieldPosition, type GameLog, type Lineup, type Player } from '@/core/model';
import { hasGameDetails } from '@/core/newGame';

/** The innings actually played in an archived game. */
const playedInnings = (g: GameLog) => g.innings.slice(0, g.inningsPlayed || g.innings.length);

export interface PlayerTotals {
  /** Archived games they were on the roster for (iOS gamesPlayed). */
  games: number;
  innings: number; infield: number; outfield: number; bench: number;
  played: Set<FieldPosition>;
  /** Innings at each position. */
  at: Partial<Record<FieldPosition, number>>;
}

export function seasonTotals(players: Player[], logs: GameLog[]) {
  const out = new Map<string, PlayerTotals>();
  for (const p of players) out.set(p.id, { games: 0, innings: 0, infield: 0, outfield: 0, bench: 0, played: new Set(), at: {} });
  for (const g of logs) {
    // An imported game may have no snapshot, so whoever has a position counts too.
    for (const id of new Set([...g.playerSnapshot.map((s) => s.id), ...playedInnings(g).flatMap((inn) => Object.keys(inn.assignments))])) {
      const t = out.get(id);
      if (t) t.games++;
    }
    for (const inn of playedInnings(g)) {
      for (const [pid, pos] of Object.entries(inn.assignments)) {
        const t = out.get(pid);
        if (!t) continue;
        if (isInfield(pos)) t.infield++;
        else if (isOutfield(pos)) t.outfield++;
        else if (pos === 'Bench') t.bench++;
        t.innings++;
        t.at[pos] = (t.at[pos] ?? 0) + 1;
        t.played.add(pos);
      }
    }
  }
  return out;
}

/** Positions a player hasn't had yet, once there are three games to go on. Ones marked Never don't count (iOS positionGaps). */
export const neverPlayed = (p: Player, t: PlayerTotals, positions: FieldPosition[]): FieldPosition[] =>
  t.games < 3 ? [] : positions.filter((pos) => !t.at[pos] && p.positionPreferences[pos] !== 'Never');

/** The schema's limit (pitch_counts.pitches). */
export const MAX_PITCHES = 200;

export type Counts = Record<string, number | ''>;

/** Pitchers whose count is over the limit. */
export const overLimit = (ids: string[], counts: Counts) => ids.filter((id) => Number(counts[id] || 0) > MAX_PITCHES);

/** The counts to save: every listed pitcher, blank as 0. */
export const countsToSave = (ids: string[], counts: Counts) => Object.fromEntries(ids.map((id) => [id, Number(counts[id] || 0)]));

export interface Person { id: string; name: string; number: string }

/**
 * Everyone in an archived game: names from the roster as it was that day, with
 * the live roster covering anyone the snapshot lacks (a player added since, or
 * an imported game with no snapshot).
 */
export function peopleIn(log: GameLog, byId: Map<string, Player>) {
  const find = (id: string): Person => {
    const p = log.playerSnapshot.find((s) => s.id === id) ?? byId.get(id);
    return p ? { id, name: displayName(p), number: p.number } : { id, name: 'Former player', number: '' };
  };
  const batting = log.battingOrder.map(find);
  // The grid: batting order first, then anyone else on that day's roster or in the grid, by name.
  const others = new Set([...log.playerSnapshot.map((s) => s.id), ...log.innings.flatMap((inn) => Object.keys(inn.assignments))]);
  for (const id of log.battingOrder) others.delete(id);
  const grid = [...batting, ...[...others].map(find).sort((a, b) => a.name.localeCompare(b.name))];
  return { find, batting, grid };
}

/** Who to list for pitch counts: those recorded, or else whoever pitched in the innings played (iOS RetroactivePitchCountSheet). */
export function pitchersToCount(log: GameLog): string[] {
  const recorded = Object.entries(log.pitchCounts).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([id]) => id);
  if (recorded.length) return recorded;
  const pitched: string[] = [];
  for (const inn of log.innings.slice(0, log.inningsPlayed)) {
    for (const [id, pos] of Object.entries(inn.assignments)) if (pos === 'P' && !pitched.includes(id)) pitched.push(id);
  }
  return pitched;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** The open game was finalized and its day is over (iOS isPastAndFinalized), with something in it to archive. */
export const readyToArchive = (l: Lineup, now: Date) =>
  l.status === 'finalized' && startOfDay(l.gameDate) < startOfDay(now) && hasGameDetails(l);

/** The reminder's question (iOS nudgeAlertMessage). */
export function archiveMessage(l: Lineup): string {
  const day = l.gameDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return l.opponent ? `Your game against ${l.opponent} was on ${day}. Ready to archive it?` : `Your game on ${day} is ready to archive.`;
}

const WEEK = 7 * 86_400_000;

/** The next game's likely date: a week after this one (or after today, if it's past), at the same time of day, to the nearest quarter hour. */
export function defaultNextDate(current: Date): Date {
  const base = current.getTime() > Date.now() ? new Date(current) : new Date();
  const d = new Date(base.getTime() + WEEK);
  // A new team's first game is stamped with the moment it was made, like 1:36.
  const minutes = Math.min(Math.round((current.getHours() * 60 + current.getMinutes()) / 15) * 15, 23 * 60 + 45);
  d.setHours(0, minutes, 0, 0);
  return d;
}

/** GameChanger refreshes its feed every few hours, so a schedule older than this is pulled again. */
export const STALE_MS = 5 * 60 * 60 * 1000;

/** After an .ics file, which has nothing to stay in sync with. */
export function importedMessage(r: { added: number; updated: number }) {
  if (!r.added && !r.updated) return 'Those games are already in your schedule.';
  return [r.added && `Added ${r.added} ${r.added === 1 ? 'game' : 'games'}`, r.updated && `${r.added ? 'updated' : 'Updated'} ${r.updated}`].filter(Boolean).join(', ');
}

export function syncedMessage(r: { added: number; updated: number }) {
  if (!r.added && !r.updated) return 'Your schedule is up to date.';
  const parts = [r.added && `${r.added} new ${r.added === 1 ? 'game' : 'games'}`, r.updated && `${r.updated} updated`].filter(Boolean);
  return `Schedule synced: ${parts.join(', ')}.`;
}
