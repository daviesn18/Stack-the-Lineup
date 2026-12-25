// What the defense screen's sheets list, kept apart from the screen so it can
// be unit-tested. Same order as the web's picker.

import { isNonFielding, type FieldPosition, type Lineup, type Player, type PositionPreferenceTier } from '@/core/model';

import { TIER_RANK } from '../workbench/theme';

export interface PickerRow {
  player: Player;
  /** Where they are this inning; undefined when they have no spot. */
  now: FieldPosition | undefined;
  /** Their preference for this position; undefined when unset or when preferences are locked. */
  tier: PositionPreferenceTier | undefined;
}

/**
 * Who could play `pos` in `inning`, best fit first: by preference, then
 * players who are sitting. Whoever holds the spot now goes last.
 */
export function pickerRows({ lineup, active, inning, pos, showPreferences }: {
  lineup: Lineup; active: Player[]; inning: number; pos: FieldPosition; showPreferences: boolean;
}): PickerRow[] {
  const at = lineup.innings[inning]?.assignments ?? {};
  const shared = isNonFielding(pos);
  const rank = (r: PickerRow) => TIER_RANK[r.tier ?? 'none'] * 10
    + (r.now === undefined || r.now === 'Bench' ? 0 : 1)
    + (!shared && r.now === pos ? 100 : 0);
  return active
    .map((player): PickerRow => ({
      player, now: at[player.id], tier: showPreferences ? player.positionPreferences[pos] : undefined,
    }))
    // Bench and ABS hold any number of players, so listing who's already there does nothing.
    .filter((r) => !(shared && r.now === pos))
    .sort((a, b) => rank(a) - rank(b));
}

export type InningState = 'done' | 'partial' | 'empty';

export const inningState = (open: number, total: number, players: number): InningState =>
  open === 0 && players > 0 ? 'done' : open === total || players === 0 ? 'empty' : 'partial';

/** Bench rows in the by-position table: enough for the fullest bench, and at least one. */
export function benchRowCount(lineup: Lineup, active: Player[], fieldSpots: number): number {
  const sitting = lineup.innings.map((inn) => active.filter((p) => inn.assignments[p.id] === 'Bench').length);
  return Math.max(1, active.length - fieldSpots, ...sitting);
}

/** Each inning's width: an even share of the room (a gap before each), but never under `min`; past that the table scrolls. */
export const columnWidth = ({ width, count, gap, min }: { width: number; count: number; gap: number; min: number }): number =>
  Math.max(min, Math.floor((width - gap * count) / count));

/**
 * Where a range fill stops by default: the last inning with anyone in it, or all
 * but the last inning of an empty game (the iPhone's rule). When every inning up
 * to there is already full, the whole game, so the button always has work to do.
 */
export const defaultLastInning = (lineup: Lineup, hasOpen: (inning: number) => boolean): number => {
  const used = lineup.innings.map((inn) => Object.keys(inn.assignments).length > 0).lastIndexOf(true);
  if (used < 0) return Math.max(0, lineup.innings.length - 2);
  return lineup.innings.slice(0, used + 1).some((_, i) => hasOpen(i)) ? used : lineup.innings.length - 1;
};
