// What Android says about who can pitch, kept apart from the screens so it can
// be unit-tested. The rules themselves are core/pitching; everything here is
// for the open lineup's game day.

import { place } from '@/core/lineupOps';
import type { FieldPosition, GameLog, Lineup, PitchingConfig, Player } from '@/core/model';
import { blocksAssignment, pitchesRemaining, pitchingSummaryRows, status, type PitchEligibilityStatus } from '@/core/pitching';

export interface PitchInfo {
  /** "75 pitches left", "Rests until Sun, Dec 27". */
  text: string;
  /** Must rest, or can't be checked: ask before they're put at pitcher. */
  blocked: boolean;
  tone: 'ok' | 'low' | 'stop';
}

export interface PitchRules { gameLogs: GameLog[]; config: PitchingConfig; gameDate: Date }

const day = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

/** One player's line. null when the team's pitching rules are off. */
export function pitchInfo(p: Player, { gameLogs, config, gameDate }: PitchRules): PitchInfo | null {
  if (!config.rulesEnabled) return null;
  const s = status(p, gameLogs, config, gameDate);
  if (s.kind === 'mustRest') return { text: `Rests until ${day(s.until)}`, blocked: true, tone: 'stop' };
  if (s.kind === 'unknownAge') return { text: 'No league age', blocked: true, tone: 'stop' };
  // pitchesRemaining has no answer for a player marked Never, but a coach can still pick them.
  const left = pitchesRemaining({ ...p, positionPreferences: { ...p.positionPreferences, P: undefined } }, gameLogs, config, gameDate);
  // Nothing was checked (their age has no limits), so don't make it sound like a yes.
  if (left === null) return { text: 'No limit set for their age', blocked: false, tone: 'ok' };
  // A weekly cap under the daily one limits everybody, so only point out players who've used some of it.
  const [{ pitchesInWindow }] = pitchingSummaryRows(gameLogs, [p], config, gameDate);
  return { text: `${left} ${left === 1 ? 'pitch' : 'pitches'} left`, blocked: false, tone: s.kind === 'limited' && pitchesInWindow > 0 ? 'low' : 'ok' };
}

export interface PitcherRow { player: Player; info: PitchInfo | null; /** Thrown in the team's weekly window, before this game. */ thrown: number; /** 0-based. */ innings: number[] }

/** Everyone not marked Never at pitcher: who can throw first, most pitches left first (the iPhone's order). */
export function pitcherRows(lineup: Lineup, active: Player[], rules: PitchRules): PitcherRow[] {
  const rows = pitchingSummaryRows(rules.gameLogs, active.filter((p) => p.positionPreferences.P !== 'Never'), rules.config, rules.gameDate);
  const resting = (s: PitchEligibilityStatus) => (blocksAssignment(s) ? 1 : 0);
  return rows
    .sort((a, b) => resting(a.status) - resting(b.status) || b.available - a.available)
    .map((r) => ({
      player: r.player, info: pitchInfo(r.player, rules), thrown: r.pitchesInWindow,
      innings: lineup.innings.flatMap((inn, i) => (inn.assignments[r.player.id] === 'P' ? [i] : [])),
    }));
}

/**
 * Players a placement would newly put at pitcher who must rest or can't be
 * checked. That includes someone swapped there by moving the current pitcher.
 */
export function blockedPitchers(lineup: Lineup, move: { pid: string; innings: number[]; pos: FieldPosition | null }, active: Player[], rules: PitchRules): Player[] {
  const after = move.innings.reduce((l, i) => place(l, move.pid, i, move.pos), lineup);
  return active.filter((p) => move.innings.some((i) => after.innings[i]?.assignments[p.id] === 'P' && lineup.innings[i]?.assignments[p.id] !== 'P')
    && pitchInfo(p, rules)?.blocked);
}

/** The question before assigning them anyway. */
export function pitchWarning(p: Player, rules: PitchRules): { title: string; text: string } {
  const s = status(p, rules.gameLogs, rules.config, rules.gameDate);
  return s.kind === 'mustRest'
    ? { title: `${p.firstName} needs rest`, text: `Under your pitching rules, ${p.firstName} can pitch again ${day(s.until)}.` }
    : { title: `${p.firstName} has no league age`, text: `Pitch limits go by age, so we can't check whether ${p.firstName} can pitch. Add it on the Players tab.` };
}

/** "Innings 1, 3" */
export const inningList = (innings: number[]) => `${innings.length === 1 ? 'Inning' : 'Innings'} ${innings.map((i) => i + 1).join(', ')}`;
