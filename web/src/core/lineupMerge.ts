// Putting lineup changes made without a connection onto whatever the lineup
// has become since. Three versions: `base` (what this phone last knew was
// saved), `mine` (base plus this coach's changes) and `theirs` (what's saved
// now). Anything only one side changed is kept. Anything both changed
// differently is a conflict, for the coach to settle: a shared team must never
// lose another coach's work without someone saying so.

import { benchUnplaced, completeBattingOrder } from './lineupOps';
import type { FairPlayConfig, InningAssignment, Lineup, Player } from './model';

const cells = (inn: InningAssignment | undefined) =>
  JSON.stringify(Object.entries(inn?.assignments ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)));
const finalized = (l: Lineup) => JSON.stringify([l.status, l.lastFinalizedBy ?? null, l.lastFinalizedAt?.getTime() ?? null]);

/** Whether two versions of a lineup hold the same things. */
export function sameLineup(a: Lineup, b: Lineup): boolean {
  return a === b || (
    a.innings.length === b.innings.length && a.innings.every((inn, i) => cells(inn) === cells(b.innings[i]))
    && a.battingOrder.join() === b.battingOrder.join() && a.absentPlayerIDs.join() === b.absentPlayerIDs.join()
    && a.opponent === b.opponent && a.gameDate.getTime() === b.gameDate.getTime() && !!a.gameDateChosen === !!b.gameDateChosen
    && finalized(a) === finalized(b) && a.defaultTemplateID === b.defaultTemplateID
  );
}

export interface MergeInput<L extends Lineup> {
  base: L; mine: L; theirs: L;
  /** Whether the lineup still belongs to the scheduled game it did. */
  sameGame: boolean;
  /** The roster as it is now; anyone else is dropped. */
  players: Player[];
  config: FairPlayConfig;
}

export interface MergeResult<L extends Lineup> {
  /** Theirs with everything this coach changed on top. */
  lineup: L;
  /** What both sides changed, in a coach's words ("inning 2"). Empty: safe to save. */
  conflicts: string[];
}

export function mergeLineup<L extends Lineup>({ base, mine, theirs, sameGame, players, config }: MergeInput<L>): MergeResult<L> {
  if (sameLineup(base, mine)) return { lineup: theirs, conflicts: [] };

  const conflicts: string[] = [];
  /** True when mine should be used; notes a conflict when theirs changed it too, to something else. */
  const pick = (label: string, of: (l: Lineup) => unknown) => {
    const [b, m, t] = [of(base), of(mine), of(theirs)];
    if (b === m) return false;
    if (t !== b && t !== m) conflicts.push(label);
    return true;
  };

  const merged: L = { ...theirs };
  const length = pick('the number of innings', (l) => l.innings.length) ? mine.innings.length : theirs.innings.length;
  merged.innings = Array.from({ length }, (_, i) =>
    (pick(`inning ${i + 1}`, (l) => cells(l.innings[i])) ? mine.innings[i] : theirs.innings[i]) ?? { assignments: {} });
  if (pick('the batting order', (l) => l.battingOrder.join())) merged.battingOrder = mine.battingOrder;
  if (pick("who's absent", (l) => l.absentPlayerIDs.join())) merged.absentPlayerIDs = mine.absentPlayerIDs;
  if (pick('the template', (l) => l.defaultTemplateID)) merged.defaultTemplateID = mine.defaultTemplateID;

  // The lineup can be carried on to another game (archived, or rescheduled).
  // Positions set for the old one mustn't land on the new one unasked.
  const mineOpponent = pick('the opponent', (l) => l.opponent);
  if (mineOpponent) merged.opponent = mine.opponent;
  // A date nobody picked is shown as today, so it "changes" by itself overnight.
  const picked = (l: Lineup) => (l.gameDateChosen ? l.gameDate.getTime() : null);
  const mineDate = pick('the date', picked);
  if (mineDate) { merged.gameDate = mine.gameDate; merged.gameDateChosen = mine.gameDateChosen; }
  const moved = !sameGame
    || (!mineOpponent && theirs.opponent !== base.opponent)
    || (!mineDate && picked(theirs) !== picked(base));
  if (moved) conflicts.push('which game this is');

  // Editing returns a lineup to draft, and finalizing means "this one, as I see
  // it": neither may quietly undo, or cover, something the other coach did.
  const theyFinalized = finalized(theirs) !== finalized(base) && finalized(theirs) !== finalized(mine);
  const iFinalized = mine.status === 'finalized' && finalized(mine) !== finalized(base);
  const cover = iFinalized && !sameLineup(theirs, base) && !sameLineup(theirs, mine);
  if (theyFinalized || cover) conflicts.push('whether it was finalized');
  merged.status = mine.status;
  merged.lastFinalizedBy = mine.lastFinalizedBy;
  merged.lastFinalizedAt = mine.lastFinalizedAt;

  return { lineup: tidy(merged, players, config), conflicts };
}

/** Drops players who left the roster, and absent players' spots, then fills in the order and the bench. */
function tidy<L extends Lineup>(l: L, players: Player[], config: FairPlayConfig): L {
  const known = new Set(players.map((p) => p.id));
  const absent = l.absentPlayerIDs.filter((id) => known.has(id));
  const here = (id: string) => known.has(id) && !absent.includes(id);
  const clean: L = {
    ...l,
    absentPlayerIDs: absent,
    innings: l.innings.map((inn) => ({ assignments: Object.fromEntries(Object.entries(inn.assignments).filter(([id]) => here(id))) })),
  };
  return { ...clean, ...benchUnplaced(completeBattingOrder(clean, players), players, config) };
}
