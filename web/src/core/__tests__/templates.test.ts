import { emptyLineup, type GameLog, type Lineup, type LineupTemplate, type Player } from '../model';
import {
  applyTemplate, copyGameLog, copyMessage, dedupeFielding, defaultTemplateHelp, defaultTemplatePlayer, filledCells, lineupFromGameLog, lineupHasContent, locksFromCells,
  lockSummary, overrideOf, overwriteMessage, runs, sortTemplates, templateNameForLog, withDefaultTemplate,
} from '../templates';

const P = (id: string, firstName: string, lastName = ''): Player => ({ id, firstName, lastName, number: '', positionPreferences: {} });
const players = [P('A', 'Ann', 'Lee'), P('B', 'Bo', 'Ray'), P('C', 'Cy', 'Ng')];

const template = (over: Partial<LineupTemplate> = {}): LineupTemplate => ({
  id: 'T1', name: 'Saturday', battingOrder: ['B', 'A', 'C'], createdAt: new Date(2026, 9, 1),
  positionLocks: [
    { id: 'k1', playerID: 'A', position: 'P', innings: [0, 1] },
    { id: 'k2', playerID: 'B', position: 'C', innings: [0, 2] },
  ],
  ...over,
});

const lineup = (over: Partial<Lineup> = {}): Lineup & { id: string } => ({
  ...emptyLineup(3), id: 'L', opponent: 'Tigers', gameDate: new Date(2026, 10, 7, 10), gameDateChosen: true,
  battingOrder: ['A', 'B', 'C'], ...over,
});

describe('applyTemplate', () => {
  it('rebuilds the lineup from the template, keeping the game', () => {
    const before = lineup({
      innings: [{ assignments: { C: 'SS' } }, { assignments: {} }, { assignments: {} }],
      absentPlayerIDs: ['C'], status: 'finalized', lastFinalizedBy: 'Nick', lastFinalizedAt: new Date(),
    });
    const out = applyTemplate(before, template(), players, 3);
    expect(out.id).toBe('L');
    expect(out.opponent).toBe('Tigers');
    expect(out.gameDateChosen).toBe(true);
    expect(out.battingOrder).toEqual(['B', 'A', 'C']);
    expect(out.innings).toEqual([
      { assignments: { A: 'P', B: 'C' } }, { assignments: { A: 'P', B: 'C' } }, { assignments: { B: 'C' } },
    ]);
    expect(out.absentPlayerIDs).toEqual([]);
    expect(out.status).toBe('draft');
    expect(out.lastFinalizedBy).toBeUndefined();
    expect(out.defaultTemplateID).toBeUndefined();
  });

  it('skips players who left the roster and fits the game length', () => {
    const t = template({ battingOrder: ['X', 'A'], positionLocks: [
      { id: 'k1', playerID: 'X', position: 'SS', innings: [0, 5] },
      { id: 'k2', playerID: 'A', position: 'P', innings: [1, 8] },
    ] });
    const out = applyTemplate(lineup(), t, players, 3);
    expect(out.battingOrder).toEqual(['A']);
    expect(out.innings).toEqual([{ assignments: {} }, { assignments: { A: 'P' } }, { assignments: { A: 'P' } }]);
  });

  it('marks the cells only when it is the default template', () => {
    expect(applyTemplate(lineup(), template(), players, 3, 'T1').defaultTemplateID).toBe('T1');
    expect(applyTemplate(lineup({ defaultTemplateID: 'T1' }), template({ id: 'T2' }), players, 3, 'T1').defaultTemplateID).toBeUndefined();
  });

  it('keeps one fielder per spot, preferring the batting order', () => {
    const t = template({ battingOrder: ['B', 'A'], positionLocks: [
      { id: 'k1', playerID: 'A', position: 'P', innings: [0, 0] },
      { id: 'k2', playerID: 'B', position: 'P', innings: [0, 0] },
    ] });
    expect(applyTemplate(lineup(), t, players, 3).innings[0]).toEqual({ assignments: { B: 'P' } });
  });
});

describe('withDefaultTemplate', () => {
  it('fills the grid and keeps the batting order', () => {
    const out = withDefaultTemplate(lineup(), template(), players, 3);
    expect(out.battingOrder).toEqual(['A', 'B', 'C']);
    expect(out.innings[0]).toEqual({ assignments: { A: 'P', B: 'C' } });
    expect(out.defaultTemplateID).toBe('T1');
  });

  it('does nothing without a default', () => {
    const l = lineup();
    expect(withDefaultTemplate(l, undefined, players, 3)).toBe(l);
  });
});

describe('dedupeFielding', () => {
  it('shares Bench and ABS, and breaks ties on id', () => {
    expect(dedupeFielding({ assignments: { B: 'Bench', A: 'Bench', C: 'ABS' } }, [])).toEqual({ assignments: { A: 'Bench', B: 'Bench', C: 'ABS' } });
    expect(dedupeFielding({ assignments: { B: 'SS', A: 'SS' } }, [])).toEqual({ assignments: { A: 'SS' } });
  });
});

describe('default-assigned cells', () => {
  const templates = [template()];
  const fromDefault = () => withDefaultTemplate(lineup(), template(), players, 3);

  it('knows who the template put where, until the cell changes', () => {
    const l = fromDefault();
    expect(defaultTemplatePlayer(l, templates, 0, 'P')).toBe('A');
    expect(defaultTemplatePlayer(l, templates, 2, 'P')).toBeUndefined();
    const moved = { ...l, innings: [{ assignments: { C: 'P' as const, B: 'C' as const } }, ...l.innings.slice(1)] };
    expect(defaultTemplatePlayer(moved, templates, 0, 'P')).toBeUndefined();
  });

  it('is off when the lineup did not come from the default', () => {
    expect(defaultTemplatePlayer({ ...fromDefault(), defaultTemplateID: undefined }, templates, 0, 'P')).toBeUndefined();
    expect(overrideOf({ ...fromDefault(), defaultTemplateID: undefined }, templates, 'A', 0, 'SS')).toBeNull();
  });

  it('asks before moving a template player or taking their spot', () => {
    const l = fromDefault();
    expect(overrideOf(l, templates, 'A', 0, 'SS')).toEqual({ kind: 'moving', templateName: 'Saturday', pid: 'A', from: 'P' });
    expect(overrideOf(l, templates, 'A', 0, null)).toEqual({ kind: 'moving', templateName: 'Saturday', pid: 'A', from: 'P' });
    expect(overrideOf(l, templates, 'C', 0, 'P')).toEqual({ kind: 'replacing', templateName: 'Saturday', occupant: 'A' });
    expect(overrideOf(l, templates, 'A', 0, 'P')).toBeNull();
    expect(overrideOf(l, templates, 'C', 0, 'SS')).toBeNull();
    expect(overrideOf(l, templates, 'C', 2, 'P')).toBeNull();
  });
});

describe('locksFromCells', () => {
  const l = lineup({
    innings: [{ assignments: { A: 'P', B: 'C' } }, { assignments: { A: 'P', B: 'C' } }, { assignments: { A: 'SS', B: 'C', C: 'P' } }],
  });
  let n = 0;
  const id = () => `id${++n}`;

  it('groups by player and position, one lock per run of innings', () => {
    const cells = [
      { position: 'P' as const, inning: 0 }, { position: 'P' as const, inning: 1 }, { position: 'P' as const, inning: 2 },
      { position: 'C' as const, inning: 0 }, { position: 'C' as const, inning: 2 }, { position: '1B' as const, inning: 0 },
    ];
    const locks = locksFromCells(l, cells, id).map(({ id: _i, ...k }) => k);
    expect(locks).toEqual([
      { playerID: 'A', position: 'P', innings: [0, 1] },
      { playerID: 'C', position: 'P', innings: [2, 2] },
      { playerID: 'B', position: 'C', innings: [0, 0] },
      { playerID: 'B', position: 'C', innings: [2, 2] },
    ]);
  });

  it('lists filled field cells and ignores absent players', () => {
    expect(filledCells(lineup({ innings: [{ assignments: { A: 'P', B: 'Bench' } }] }), ['P', 'C'])).toEqual([{ position: 'P', inning: 0 }]);
    expect(filledCells(lineup({ absentPlayerIDs: ['A'], innings: [{ assignments: { A: 'P' } }] }), ['P'])).toEqual([]);
  });

  it('merges inning runs', () => {
    expect(runs([5, 0, 1, 3, 4])).toEqual([[0, 1], [3, 5]]);
    expect(runs([])).toEqual([]);
  });
});

describe('listing', () => {
  it('puts the default first, then newest', () => {
    const t = (id: string, day: number) => template({ id, createdAt: new Date(2026, 9, day) });
    expect(sortTemplates([t('a', 1), t('b', 3), t('c', 2)], 'a').map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('summarizes locks by position', () => {
    const t = template({ positionLocks: [
      { id: 'k1', playerID: 'B', position: 'C', innings: [0, 2] },
      { id: 'k2', playerID: 'C', position: 'P', innings: [2, 2] },
      { id: 'k3', playerID: 'A', position: 'P', innings: [0, 1] },
      { id: 'k4', playerID: 'X', position: 'SS', innings: [0, 0] },
    ] });
    expect(lockSummary(t, players, (p) => p.firstName)).toEqual(['P: Ann (1-2), Cy (3)', 'C: Bo (1-3)', 'SS: Removed player (1)']);
  });

  it('knows when there is a lineup to replace', () => {
    expect(lineupHasContent(lineup({ battingOrder: [] }))).toBe(false);
    expect(lineupHasContent(lineup({ battingOrder: [], innings: [{ assignments: { A: 'Bench' } }] }))).toBe(false);
    expect(lineupHasContent(lineup())).toBe(true);
  });
});

describe('from an archived game', () => {
  const log: GameLog = {
    id: 'G', gameDate: new Date(2026, 9, 3), opponent: 'Lions', inningsPlayed: 4, battingOrder: ['X', 'A', 'B'],
    innings: [{ assignments: { A: 'P', X: 'C', B: 'ABS' } }, { assignments: { A: 'SS', B: 'Bench' } }, { assignments: {} }, { assignments: { A: 'P' } }],
    playerSnapshot: [], archivedAt: new Date(), pitchCounts: {}, archivedBy: '', notes: '',
  };

  it('fits the current roster and game length, dropping ABS', () => {
    const l = lineupFromGameLog(log, players, 3);
    expect(l.battingOrder).toEqual(['A', 'B']);
    expect(l.innings).toEqual([{ assignments: { A: 'P' } }, { assignments: { A: 'SS', B: 'Bench' } }, { assignments: {} }]);
  });

  it('copies onto the open game, keeping its date and opponent', () => {
    const open = lineup({ absentPlayerIDs: ['C'], status: 'finalized', lastFinalizedBy: 'Nick', defaultTemplateID: 'T1' });
    const l = copyGameLog(open, log, players, 3, ['P', 'SS']);
    expect(l).toMatchObject({ id: 'L', opponent: 'Tigers', gameDate: open.gameDate, battingOrder: ['A', 'B'], absentPlayerIDs: [], status: 'draft' });
    expect(l.innings).toEqual([{ assignments: { A: 'P' } }, { assignments: { A: 'SS', B: 'Bench' } }, { assignments: {} }]);
    expect(l.lastFinalizedBy).toBeUndefined();
    expect(l.defaultTemplateID).toBeUndefined();
    // A spot the team no longer plays comes back open; the bench is kept.
    expect(copyGameLog(open, log, players, 3, ['P']).innings[1].assignments).toEqual({ B: 'Bench' });
  });

  it('says what copying replaces, and mentions absences and old players only when there are some', () => {
    const now = { ...log, battingOrder: ['A'] };
    expect(copyMessage(lineup(), now, players)).toBe('This replaces the batting order and positions in your game vs Tigers.');
    expect(copyMessage(lineup({ opponent: '', absentPlayerIDs: ['C'] }), { ...log, battingOrder: ['A', 'GONE'] }, players))
      .toBe('This replaces the batting order and positions in your current game. Anyone marked absent goes back in the lineup. Players no longer on your roster are skipped.');
  });

  it('names it after the opponent', () => {
    expect(templateNameForLog(log)).toBe('vs. Lions lineup');
    expect(templateNameForLog({ ...log, opponent: ' ' })).toBe('Oct 3, 2026 lineup');
  });
});

describe('wording', () => {
  it('says what applying would wipe', () => {
    expect(overwriteMessage(lineup(), 'Saturday')).toContain('Applying “Saturday” replaces it.');
    const placed = lineup({ innings: [{ assignments: { A: 'P' } }] });
    expect(overwriteMessage(placed, 'Saturday')).toContain('clears every position');
    expect(overwriteMessage(lineup({ innings: [{ assignments: { A: 'Bench' } }] }), 'Saturday')).not.toContain('clears every position');
  });

  it('names the default it would replace', () => {
    expect(defaultTemplateHelp(0, true, 'Sunday', 'Saturday')).toContain('Lock at least one');
    expect(defaultTemplateHelp(2, false, 'Sunday', 'Saturday')).toContain('whenever you start a new game');
    expect(defaultTemplateHelp(2, true, 'Sunday', 'Saturday')).toContain('replacing “Sunday”');
    expect(defaultTemplateHelp(2, true, undefined, 'Saturday')).not.toContain('replacing');
  });
});
