// A team's pages in Settings edit a draft of the team row, saved as the coach
// goes. This is the pure part: team row → draft, draft → team row, what can be
// saved yet, and the age-bracket table's ranges and warnings.

import { activeFieldPositions } from '@/core/fairPlay';
import { defaultFairPlayConfig, type FairPlayConfig, type FieldPosition, type PitchingAgeBracket, type PitchingLimits, type Player, type RollingWindowType } from '@/core/model';
import { bracketFor, LITTLE_LEAGUE_PRESET } from '@/core/pitching';
import type { TeamInfo } from '@/data/teamStore';

/** The team color choices, name and hex (upper case, no #). Navy is the default. */
export const TEAM_COLORS: [string, string][] = [
  ['Red', 'FF3B30'], ['Orange', 'FF9500'], ['Yellow', 'FFCC00'], ['Green', '34C759'], ['Teal', '30B0C7'], ['Blue', '007AFF'],
  ['Indigo', '5856D6'], ['Purple', 'AF52DE'], ['Pink', 'FF2D55'], ['Brown', 'A2845E'], ['Gray', '8E8E93'], ['Black', '000000'],
  ['Navy', '1B2C5D'],
];

export const BRACKETS: PitchingAgeBracket[] = ['7-8', '9-10', '11-12', '13-14', '15-16'];

/** The fair-play fields that pausing turns off. Positions (P, C, outfielders) stay as they are. */
const RULE_KEYS = [
  'noConsecutiveBench', 'noConsecutivePosition', 'equalBenchTime', 'noRepeatPositions',
  'minimumFieldingInnings', 'minimumInfieldInnings', 'minimumOutfieldInnings',
  'catcherToPitcherThreshold', 'pitcherToCatcherThreshold',
] as const;

const rulesOff = (c: FairPlayConfig): FairPlayConfig => ({
  ...c, noConsecutiveBench: false, noConsecutivePosition: false, equalBenchTime: false, noRepeatPositions: false,
  minimumFieldingInnings: 0, minimumInfieldInnings: 0, minimumOutfieldInnings: 0,
  catcherToPitcherThreshold: 0, pitcherToCatcherThreshold: 0,
});

/**
 * The coach's own values while fair play is paused, or undefined when it isn't.
 * A rule that's on outranks saved values: an iPhone can turn rules back on and
 * leave pausedRules behind. Same rule as iOS FairPlayConfig.hasRuleOn.
 */
const pausedValues = (c: FairPlayConfig): FairPlayConfig['pausedRules'] =>
  RULE_KEYS.some((k) => c[k]) ? undefined : c.pausedRules;

type Num = number | '';
export interface BracketRow { bracket: PitchingAgeBracket; max: Num; t: [Num, Num, Num, Num] }

export interface SettingsDraft {
  name: string;
  coach: string;
  /** Six hex digits, upper case, no #. */
  color: string;
  gameLen: number;
  /** Master switch. Off keeps `fair`'s rule values and saves them as paused. */
  fp: boolean;
  /** The coach's rule values, whether or not they're paused. */
  fair: FairPlayConfig;
  pc: boolean;
  cap: boolean;
  capN: Num;
  capReset: RollingWindowType;
  brackets: BracketRow[];
}

export function draftFromTeam(team: TeamInfo): SettingsDraft {
  const c = team.fairPlayConfig;
  const { pausedRules: _, ...live } = c;
  const paused = pausedValues(c);
  const p = team.pitchingConfig;
  return {
    name: team.name,
    coach: team.coachName,
    color: team.colorHex.toUpperCase(),
    gameLen: team.gameInningCount,
    fp: !paused,
    fair: paused ? { ...live, ...paused } : live,
    pc: p.rulesEnabled,
    cap: p.weeklyLimitEnabled,
    capN: p.weeklyLimit || 100,
    capReset: p.rollingWindowType,
    brackets: BRACKETS.filter((b) => p.ageLimits[b]).map((b) => rowFromLimits(b, p.ageLimits[b]!)),
  };
}

const rowFromLimits = (bracket: PitchingAgeBracket, l: PitchingLimits): BracketRow => ({
  bracket, max: l.dailyMax, t: [l.restDay1Min, l.restDay2Min, l.restDay3Min ?? '', l.restDay4Min ?? ''],
});

/** The draft as a team row. Call only when `draftProblems` is empty. */
export function teamFromDraft(team: TeamInfo, d: SettingsDraft): TeamInfo {
  const { pausedRules: _, ...fair } = d.fair;
  const fairPlayConfig: FairPlayConfig = d.fp
    ? fair
    : { ...rulesOff(fair), pausedRules: Object.fromEntries(RULE_KEYS.map((k) => [k, fair[k]])) };
  const ageLimits: Partial<Record<PitchingAgeBracket, PitchingLimits>> = {};
  for (const r of d.brackets) {
    const [t1, t2, t3, t4] = r.t;
    const l: PitchingLimits = { dailyMax: Number(r.max), restDay1Min: Number(t1), restDay2Min: Number(t2) };
    if (t3 !== '') l.restDay3Min = t3;
    if (t4 !== '') l.restDay4Min = t4;
    ageLimits[r.bracket] = l;
  }
  return {
    ...team,
    name: d.name.trim(),
    coachName: d.coach.trim(),
    colorHex: d.color,
    gameInningCount: d.gameLen,
    fairPlayConfig,
    pitchingConfig: {
      ...team.pitchingConfig,
      rulesEnabled: d.pc,
      weeklyLimitEnabled: d.cap,
      weeklyLimit: d.capN === '' ? 0 : d.capN,
      rollingWindowType: d.capReset,
      ageLimits,
    },
  };
}

/** One entry per setting a coach would call a change; a bracket row counts once. */
function flatten(d: SettingsDraft): Map<string, string> {
  const f = d.fair;
  const m = new Map<string, string>(Object.entries({
    name: d.name.trim(), coach: d.coach.trim(), color: d.color, gameLen: d.gameLen, fp: d.fp,
    noP: f.noPitcher, noC: f.noCatcher, of: f.outfielderCount,
    b2b: f.noConsecutiveBench, eqBench: f.equalBenchTime, noRepeat: f.noRepeatPositions,
    minField: f.minimumFieldingInnings, minIF: f.minimumInfieldInnings, minOF: f.minimumOutfieldInnings,
    c2p: f.catcherToPitcherThreshold, p2c: f.pitcherToCatcherThreshold,
    pc: d.pc, cap: d.cap, capN: d.capN, capReset: d.capReset,
  }).map(([k, v]) => [k, String(v)]));
  for (const r of d.brackets) m.set(`br:${r.bracket}`, JSON.stringify([r.max, r.t]));
  return m;
}

export function changeCount(saved: SettingsDraft, draft: SettingsDraft): number {
  const a = flatten(saved);
  const b = flatten(draft);
  let n = 0;
  for (const k of new Set([...a.keys(), ...b.keys()])) if (a.get(k) !== b.get(k)) n++;
  return n;
}

/** How a team plays, in a few words each (iOS formatSummary, fairPlaySummary, pitchingSummary). */
export function teamSummary(team: TeamInfo): Record<'format' | 'fair' | 'pitch', string> {
  const d = draftFromTeam(team);
  const same = (a: FairPlayConfig, b: FairPlayConfig) => RULE_KEYS.every((k) => (a[k] || 0) === (b[k] || 0));
  const on = d.fp && RULE_KEYS.some((k) => d.fair[k]);
  return {
    format: `${d.gameLen} innings, ${activeFieldPositions(d.fair).length} fielders`,
    fair: !on ? 'Off' : same(d.fair, clampToGame(resetFairPlay(d.fair), d.gameLen)) ? 'Default' : 'Custom',
    pitch: !d.pc ? 'Off' : !d.cap && JSON.stringify(d.brackets) === JSON.stringify(littleLeagueRows()) ? 'Little League' : 'Custom',
  };
}

/** Fair play defaults, keeping the field (P, C, outfielders) as it is. */
export const resetFairPlay = (f: FairPlayConfig): FairPlayConfig => ({
  ...defaultFairPlayConfig(), noPitcher: f.noPitcher, noCatcher: f.noCatcher, outfielderCount: f.outfielderCount,
  leagueRuleset: f.leagueRuleset,
});

/** Keeps every minimum and threshold within a shorter game. */
export function clampToGame(f: FairPlayConfig, len: number): FairPlayConfig {
  const c = (n: number) => Math.min(n, len);
  return {
    ...f,
    minimumFieldingInnings: c(f.minimumFieldingInnings), minimumInfieldInnings: c(f.minimumInfieldInnings),
    minimumOutfieldInnings: c(f.minimumOutfieldInnings), catcherToPitcherThreshold: c(f.catcherToPitcherThreshold),
    pitcherToCatcherThreshold: c(f.pitcherToCatcherThreshold),
  };
}

export type TierCell = { kind: 'range'; text: string } | { kind: 'skipped' } | { kind: 'check' };

/**
 * What each rest tier covers: its start to one below the next filled tier's
 * start, or to the daily max. A tier that starts at or below an earlier one,
 * or covers nothing, needs a look.
 */
export function tierCells(r: BracketRow): TierCell[] {
  return r.t.map((start, i) => {
    if (start === '') return { kind: 'skipped' };
    const prev = r.t.slice(0, i).filter((x): x is number => x !== '');
    if (prev.some((p) => start <= p)) return { kind: 'check' };
    const next = r.t.slice(i + 1).find((x): x is number => x !== '');
    const end = next !== undefined ? next - 1 : r.max === '' ? undefined : r.max;
    if (end === undefined) return { kind: 'range', text: `${start}+` };
    if (end < start) return { kind: 'check' };
    return { kind: 'range', text: `${start}–${end}` };
  });
}

function bracketProblem(r: BracketRow): string | null {
  const label = `Ages ${r.bracket}`;
  if (!r.max) return `${label} needs a daily max.`;
  if (r.t[0] === '' || r.t[1] === '') return `${label} needs where 1 and 2 rest days start.`;
  return tierCells(r).some((c) => c.kind === 'check') ? `Check the order of ${label}'s rest days.` : null;
}

/** What's half filled in, or [] when the whole draft can be saved. */
export function draftProblems(d: SettingsDraft): string[] {
  const out: string[] = [];
  if (!d.name.trim()) out.push('Add a team name.');
  if (d.pc && d.cap && !d.capN) out.push('Set the max pitches per week.');
  for (const r of d.brackets) { const p = bracketProblem(r); if (p) out.push(p); }
  return out;
}

/**
 * The draft with anything half filled in put back to what's saved, so a blank
 * name or an unfinished age bracket never holds up the rest.
 */
export function savable(saved: SettingsDraft, d: SettingsDraft): SettingsDraft {
  return {
    ...d,
    name: d.name.trim() ? d.name : saved.name,
    capN: d.capN || saved.capN,
    brackets: d.brackets.flatMap((r) => (bracketProblem(r) ? saved.brackets.filter((s) => s.bracket === r.bracket) : [r])),
  };
}

/**
 * The team row with the coach's changes and nothing else. Writing the draft out
 * also fills in rules an older row leaves blank; on its own that isn't a change,
 * and saving it would put back rules another device just changed.
 */
export function teamWithChanges(team: TeamInfo, saved: SettingsDraft, d: SettingsDraft): TeamInfo {
  const before = teamFromDraft(team, saved), next = teamFromDraft(team, d);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return {
    ...next,
    ...(same(before.fairPlayConfig, next.fairPlayConfig) ? { fairPlayConfig: team.fairPlayConfig } : {}),
    ...(same(before.pitchingConfig, next.pitchingConfig) ? { pitchingConfig: team.pitchingConfig } : {}),
  };
}

/**
 * The edits to keep on screen after a save: what couldn't be saved yet, and
 * text still being typed ("Red " on the way to "Red Sox").
 */
export function unfinished(e: Partial<SettingsDraft>): Partial<SettingsDraft> {
  const out: Partial<SettingsDraft> = {};
  if (e.name !== undefined && (!e.name || e.name !== e.name.trim())) out.name = e.name;
  if (e.coach !== undefined && e.coach !== e.coach.trim()) out.coach = e.coach;
  if (e.capN !== undefined && !e.capN) out.capN = e.capN;
  if (e.brackets?.some(bracketProblem)) out.brackets = e.brackets;
  return out;
}

/** Players and positions a change would take off the lineup being built: asked about first. */
export function positionsCleared(innings: { assignments: Record<string, FieldPosition> }[], before: FairPlayConfig, after: FairPlayConfig): FieldPosition[] {
  const kept = new Set(activeFieldPositions(after));
  const gone = activeFieldPositions(before).filter((p) => !kept.has(p));
  return gone.filter((p) => innings.some((inn) => Object.values(inn.assignments).includes(p)));
}

/**
 * The next bracket to add: the first missing one after the last bracket in the
 * table (or the first missing overall), copying the bracket before it.
 */
export function nextBracket(rows: BracketRow[]): BracketRow | null {
  const have = new Set(rows.map((r) => r.bracket));
  const last = Math.max(-1, ...rows.map((r) => BRACKETS.indexOf(r.bracket)));
  const b = BRACKETS.slice(last + 1).find((x) => !have.has(x)) ?? BRACKETS.find((x) => !have.has(x));
  if (!b) return null;
  const before = [...rows].sort((x, y) => BRACKETS.indexOf(x.bracket) - BRACKETS.indexOf(y.bracket))
    .filter((r) => BRACKETS.indexOf(r.bracket) < BRACKETS.indexOf(b)).pop();
  return before ? { bracket: b, max: before.max, t: [...before.t] } : rowFromLimits(b, LITTLE_LEAGUE_PRESET[b]);
}

export const sortBrackets = (rows: BracketRow[]) =>
  [...rows].sort((a, b) => BRACKETS.indexOf(a.bracket) - BRACKETS.indexOf(b.bracket));

export const littleLeagueRows = (): BracketRow[] => BRACKETS.map((b) => rowFromLimits(b, LITTLE_LEAGUE_PRESET[b]));

/** Who the pitch count rules keep off the mound for want of a league age, or null. */
export function missingAgesNote(players: Player[]): string | null {
  const n = players.filter((p) => p.leagueAge === undefined).length;
  if (!n) return null;
  if (n === players.length) return "No players have a league age yet, so Auto-Fill can't choose a pitcher.";
  return `${n} ${n === 1 ? 'player has' : 'players have'} no league age, so Auto-Fill won't have ${n === 1 ? 'them' : 'any of them'} pitch.`;
}

/** The bracket most of the roster's league ages fall in. */
export function teamBracket(players: Player[]): PitchingAgeBracket | undefined {
  const n = new Map<PitchingAgeBracket, number>();
  for (const p of players) {
    const b = p.leagueAge === undefined ? undefined : bracketFor(p.leagueAge);
    if (b) n.set(b, (n.get(b) ?? 0) + 1);
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}
