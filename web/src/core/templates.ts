// Lineup templates, as pure functions (iOS LineupStore's template methods and
// TemplateLockEditorView). A template is a full batting order plus position
// locks: a player at a field position for a range of innings. Everything a
// lock doesn't cover stays open for the coach or Auto-Fill.
//
//  * applyTemplate rebuilds the open lineup from a template (Apply template).
//  * withDefaultTemplate fills an empty grid from the team's default template
//    at the start of a new game, leaving the batting order alone.
//  * a cell still holding the player the default template put there is
//    "default-assigned"; changing it asks first (overrideOf).
//  * locksFromCells turns the cells a coach locked into PositionLocks, one per
//    player and position per run of consecutive innings.

import {
  FIELD_POSITIONS, isNonFielding, type FieldPosition, type GameLog, type InningAssignment, type Lineup, type LineupTemplate,
  type Player, type PlayerID, type PositionLock,
} from './model';

export interface Cell { position: FieldPosition; inning: number }

/**
 * One fielder per position (iOS deduplicatingFieldingPositions): when two
 * players hold the same field spot, the one higher in `preference` keeps it
 * and the other is left unassigned. Bench and ABS are shared.
 */
export function dedupeFielding(inn: InningAssignment, preference: PlayerID[]): InningAssignment {
  const rank = (id: PlayerID) => { const i = preference.indexOf(id); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
  const ordered = Object.entries(inn.assignments)
    .sort(([a], [b]) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
  const seen = new Set<FieldPosition>();
  const out: Record<PlayerID, FieldPosition> = {};
  for (const [pid, pos] of ordered) {
    if (isNonFielding(pos)) out[pid] = pos;
    else if (!seen.has(pos)) { seen.add(pos); out[pid] = pos; }
  }
  return { assignments: out };
}

/** The template's locks as innings, for players still on the roster, deduplicated by batting order. */
function lockedInnings(t: LineupTemplate, players: Player[], inningCount: number, preference: PlayerID[]): InningAssignment[] {
  const onRoster = new Set(players.map((p) => p.id));
  const innings: InningAssignment[] = Array.from({ length: inningCount }, () => ({ assignments: {} }));
  for (const lock of t.positionLocks) {
    // A player who left the roster is skipped silently; that cell stays open (iOS).
    if (!onRoster.has(lock.playerID)) continue;
    for (let i = Math.max(0, lock.innings[0]); i <= lock.innings[1] && i < inningCount; i++) {
      innings[i].assignments[lock.playerID] = lock.position;
    }
  }
  return innings.map((inn) => dedupeFielding(inn, preference));
}

/**
 * Rebuilds the open lineup from a template (iOS applyTemplate). Keeps the
 * game's date and opponent; replaces the batting order (minus players who
 * left) and every position; everyone is present and the lineup is a draft.
 * Only the team's default template marks the cells as default-assigned.
 */
export function applyTemplate<L extends Lineup>(l: L, t: LineupTemplate, players: Player[], inningCount: number, defaultTemplateId?: string): L {
  const onRoster = new Set(players.map((p) => p.id));
  const battingOrder = t.battingOrder.filter((id) => onRoster.has(id));
  const { lastFinalizedBy: _by, lastFinalizedAt: _at, defaultTemplateID: _d, ...rest } = l;
  return {
    ...rest,
    battingOrder,
    innings: lockedInnings(t, players, inningCount, battingOrder),
    absentPlayerIDs: [],
    status: 'draft',
    ...(t.id === defaultTemplateId ? { defaultTemplateID: t.id } : {}),
  } as unknown as L;
}

/**
 * The start of a new game (iOS applyDefaultTemplatePositions): the default
 * template's locks fill the grid, and the batting order carries over as usual.
 * Returns `l` unchanged when there's no default template.
 */
export function withDefaultTemplate<L extends Lineup>(l: L, t: LineupTemplate | undefined, players: Player[], inningCount: number): L {
  if (!t) return l;
  return { ...l, innings: lockedInnings(t, players, inningCount, l.battingOrder), defaultTemplateID: t.id };
}

/** The team's default template, if it still exists. */
export const defaultTemplate = (templates: LineupTemplate[], id: string | undefined) =>
  id ? templates.find((t) => t.id === id) : undefined;

/** Default first, then newest first (iOS lineupTemplates). */
export function sortTemplates(templates: LineupTemplate[], defaultId: string | undefined): LineupTemplate[] {
  return [...templates].sort((a, b) => {
    if ((a.id === defaultId) !== (b.id === defaultId)) return a.id === defaultId ? -1 : 1;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });
}

/** Who holds a field spot in an inning (absent players hold nothing). */
export function holderAt(l: Lineup, inning: number, position: FieldPosition): PlayerID | undefined {
  const a = l.innings[inning]?.assignments ?? {};
  return Object.keys(a).find((pid) => a[pid] === position && !l.absentPlayerIDs.includes(pid));
}

/**
 * The player the default template put at this cell, while the lineup came
 * from that template and the cell still holds them (iOS defaultTemplatePlayer).
 * Undefined once the coach has changed the cell, so it only asks once.
 */
export function defaultTemplatePlayer(l: Lineup, templates: LineupTemplate[], inning: number, position: FieldPosition): PlayerID | undefined {
  const t = defaultTemplate(templates, l.defaultTemplateID);
  if (!t || isNonFielding(position)) return undefined;
  const locked = t.positionLocks
    .filter((k) => k.position === position && k.innings[0] <= inning && inning <= k.innings[1])
    .map((k) => k.playerID);
  const occupant = holderAt(l, inning, position);
  return occupant && locked.includes(occupant) ? occupant : undefined;
}

export type Override =
  /** The player being moved is where the default template put them. */
  | { kind: 'moving'; templateName: string; pid: PlayerID; from: FieldPosition }
  /** Someone the default template placed holds the spot being taken. */
  | { kind: 'replacing'; templateName: string; occupant: PlayerID };

/**
 * Whether putting `pid` at `to` (null = unassign) in `inning` changes a cell
 * the default template filled (iOS overridesDefaultTemplate). Moving a player
 * off their template spot, or taking a spot the template gave someone else,
 * both count; a no-op doesn't.
 */
export function overrideOf(
  l: Lineup, templates: LineupTemplate[], pid: PlayerID, inning: number, to: FieldPosition | null,
): Override | null {
  const t = defaultTemplate(templates, l.defaultTemplateID);
  if (!t) return null;
  const from = l.innings[inning]?.assignments[pid];
  if (from === to || (from === undefined && to === null)) return null;
  if (from && defaultTemplatePlayer(l, templates, inning, from) === pid) {
    return { kind: 'moving', templateName: t.name, pid, from };
  }
  if (to && !isNonFielding(to)) {
    const occupant = defaultTemplatePlayer(l, templates, inning, to);
    if (occupant && occupant !== pid) return { kind: 'replacing', templateName: t.name, occupant };
  }
  return null;
}

/** Every field cell with a player in it, for the given positions. */
export function filledCells(l: Lineup, positions: FieldPosition[]): Cell[] {
  const out: Cell[] = [];
  for (let inning = 0; inning < l.innings.length; inning++) {
    for (const position of positions) if (holderAt(l, inning, position)) out.push({ position, inning });
  }
  return out;
}

export const cellKey = (c: Cell) => `${c.position}:${c.inning}`;

/** Sorted inning numbers as consecutive runs: [0,1,3,4,5] → [[0,1],[3,5]]. */
export function runs(innings: number[]): [number, number][] {
  const sorted = [...new Set(innings)].sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i === last[1] + 1) last[1] = i;
    else out.push([i, i]);
  }
  return out;
}

/**
 * The locked cells of a lineup as PositionLocks (iOS buildPositionLocks):
 * grouped by position and player, one lock per run of consecutive innings.
 * Cells with nobody in them are ignored.
 */
export function locksFromCells(l: Lineup, cells: Cell[], newId: () => string): PositionLock[] {
  const grouped = new Map<string, { position: FieldPosition; playerID: PlayerID; innings: number[] }>();
  for (const c of cells) {
    if (isNonFielding(c.position)) continue;
    const pid = holderAt(l, c.inning, c.position);
    if (!pid) continue;
    const key = `${c.position}|${pid}`;
    const g = grouped.get(key) ?? { position: c.position, playerID: pid, innings: [] };
    g.innings.push(c.inning);
    grouped.set(key, g);
  }
  const out: PositionLock[] = [];
  for (const g of grouped.values()) {
    for (const r of runs(g.innings)) out.push({ id: newId(), playerID: g.playerID, position: g.position, innings: r });
  }
  return out.sort((a, b) => FIELD_POSITIONS.indexOf(a.position as never) - FIELD_POSITIONS.indexOf(b.position as never)
    || a.innings[0] - b.innings[0]);
}

/**
 * "P: Jake R. (1-2), Sam T. (3)" per position, field positions in order (iOS
 * lockSummary). Innings are shown 1-based.
 */
export function lockSummary(t: LineupTemplate, players: Player[], nameOf: (p: Player) => string): string[] {
  const byId = new Map(players.map((p) => [p.id, p]));
  const lines: string[] = [];
  for (const position of FIELD_POSITIONS) {
    const locks = t.positionLocks.filter((k) => k.position === position).sort((a, b) => a.innings[0] - b.innings[0]);
    if (!locks.length) continue;
    const parts = locks.map((k) => {
      const p = byId.get(k.playerID);
      const range = k.innings[0] === k.innings[1] ? `${k.innings[0] + 1}` : `${k.innings[0] + 1}-${k.innings[1] + 1}`;
      return `${p ? nameOf(p) : 'Removed player'} (${range})`;
    });
    lines.push(`${position}: ${parts.join(', ')}`);
  }
  return lines;
}

/**
 * An archived game as a lineup for the current roster and game length (iOS
 * lineupFromGameLog), so it can be saved as a template: players who left are
 * dropped, extra innings are cut, and late-arrival (ABS) cells come back open.
 */
export function lineupFromGameLog(log: GameLog, players: Player[], inningCount: number): Lineup {
  const onRoster = new Set(players.map((p) => p.id));
  const innings: InningAssignment[] = Array.from({ length: inningCount }, (_, i) => {
    const a: Record<PlayerID, FieldPosition> = {};
    for (const [pid, pos] of Object.entries(log.innings[i]?.assignments ?? {})) {
      if (onRoster.has(pid) && pos !== 'ABS') a[pid] = pos;
    }
    return { assignments: a };
  });
  return {
    gameDate: log.gameDate, opponent: log.opponent, battingOrder: log.battingOrder.filter((id) => onRoster.has(id)),
    innings, absentPlayerIDs: [], status: 'draft',
  };
}

/**
 * Copies an archived game's batting order and positions onto the open lineup
 * (iOS applyGameLog). Keeps the open game's date and opponent. `inUse` is the
 * team's field spots now, so a fourth outfielder doesn't come back to a team
 * that no longer plays one.
 */
export function copyGameLog<L extends Lineup>(l: L, log: GameLog, players: Player[], inningCount: number, inUse: FieldPosition[]): L {
  const { battingOrder, innings } = lineupFromGameLog(log, players, inningCount);
  const { lastFinalizedBy: _by, lastFinalizedAt: _at, defaultTemplateID: _d, ...rest } = l;
  return {
    ...rest, battingOrder, absentPlayerIDs: [], status: 'draft',
    innings: innings.map((inn) => dedupeFielding({
      assignments: Object.fromEntries(Object.entries(inn.assignments).filter(([, pos]) => isNonFielding(pos) || inUse.includes(pos))),
    }, battingOrder)),
  } as unknown as L;
}

/** What copying an archived game replaces, for the question before it does. */
export function copyMessage(l: Lineup, log: GameLog, players: Player[]): string {
  const onRoster = new Set(players.map((p) => p.id));
  const left = log.battingOrder.some((id) => !onRoster.has(id));
  return [
    `This replaces the batting order and positions in ${l.opponent.trim() ? `your game vs ${l.opponent.trim()}` : 'your current game'}.`,
    l.absentPlayerIDs.some((id) => onRoster.has(id)) && 'Anyone marked absent goes back in the lineup.',
    left && 'Players no longer on your roster are skipped.',
  ].filter(Boolean).join(' ');
}

/** A name for a template saved from an archived game (iOS). */
export const templateNameForLog = (log: GameLog) =>
  log.opponent.trim() ? `vs. ${log.opponent.trim()} lineup`
    : `${log.gameDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} lineup`;

/** Whether applying a template would replace something (iOS currentGameHasLineup). */
export const lineupHasContent = (l: Lineup) =>
  l.battingOrder.length > 0 || l.innings.some((inn) => Object.values(inn.assignments).some((p) => !isNonFielding(p)));

/** What applying a template wipes, for the question before it does (iOS TemplatePickerView.overwriteMessage). */
export function overwriteMessage(l: Lineup, name: string): string {
  const hasPositions = l.innings.some((inn) => Object.values(inn.assignments).some((p) => p !== 'Bench' && p !== 'ABS'));
  const existing = hasPositions
    ? 'Your current game already has a batting order and players assigned to positions.'
    : 'Your current game already has a batting order.';
  const replaced = hasPositions
    ? `Applying “${name}” clears every position you've assigned and replaces the batting order.`
    : `Applying “${name}” replaces it.`;
  return `${existing} ${replaced} Only the template's locked assignments are filled in. The rest of the field is unassigned.`;
}

/** Explains "Use for every new game" while saving, naming the default it would replace (iOS defaultFooter). */
export function defaultTemplateHelp(lockCount: number, on: boolean, currentDefault: string | undefined, name: string): string {
  if (!lockCount) return 'Lock at least one cell below to use this template for every new game.';
  if (!on) return 'Fills in these locked assignments whenever you start a new game. You can still change any of them game by game.';
  if (currentDefault !== undefined && currentDefault !== name) {
    return `These locked assignments will fill in automatically when you start a new game, replacing “${currentDefault}” as your default template.`;
  }
  return 'These locked assignments will fill in automatically when you start a new game. Your batting order carries over from the previous game as usual.';
}
