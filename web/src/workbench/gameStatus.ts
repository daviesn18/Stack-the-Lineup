// Derived game-prep status shared by Home, the sidebar and the game page:
// who's coming, fair play, finalized, and how ready the game is.

import { openPositions } from '@/core/fairPlay';
import type { Lineup } from '@/core/model';
import { canEdit } from '@/data/sharing';

import type { Workbench } from './state';

export const gameTitle = (l: Lineup) => (l.opponent ? `vs ${l.opponent}` : 'Next game');

export const gameWhen = (d: Date) =>
  `${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} · ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;

/** "Fall 2026": Mar-Jul is spring, Aug-Nov fall, the rest winter. */
export function seasonLabel(d: Date) {
  const m = d.getMonth();
  const season = m >= 2 && m <= 6 ? 'Spring' : m >= 7 && m <= 10 ? 'Fall' : 'Winter';
  return `${season} ${d.getFullYear()}`;
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function gameStatus(w: Pick<Workbench, 'lineup' | 'players' | 'active' | 'issues' | 'team'>) {
  const here = w.active.length;
  const total = w.players.length;
  const finalized = w.lineup.status === 'finalized';
  // Until the first position is set there's nothing to check: every spot is open by definition.
  const started = w.lineup.innings.some((inn) => Object.keys(inn.assignments).length > 0);
  const issueCount = started ? w.issues.length : 0;
  const fpOk = started && issueCount === 0;
  const open = w.lineup.innings.reduce((n, _, i) => n + openPositions(w.lineup, i, w.players, w.team.fairPlayConfig).length, 0);
  // Everyone is coming, in roster order, until the coach says otherwise. With nobody to play, nothing is set.
  const peopleSet = here > 0;
  // A quarter each: attendance, batting order, fair play, finalized.
  const readiness = peopleSet ? 50 + (fpOk ? 25 : 0) + (finalized ? 25 : 0) : 0;
  const attendanceMeta = total === 0 ? 'No players yet' : `${here} of ${total} coming`;
  const battingMeta = peopleSet ? plural(here, 'batter') : 'No batters yet';
  return { here, total, peopleSet, attendanceMeta, battingMeta, fpOk, finalized, started, open, readiness, issueCount };
}

/** A team still working toward its first lineup: Home shows setup steps instead of game readiness. */
export function needsSetup(w: Pick<Workbench, 'lineup' | 'gameLogs' | 'savedGames' | 'access'>) {
  return canEdit(w.access)
    && w.gameLogs.length === 0
    && w.lineup.status !== 'finalized'
    && !w.lineup.innings.some((inn) => Object.keys(inn.assignments).length > 0)
    && !Object.values(w.savedGames).some((g) => g.hasContent);
}
