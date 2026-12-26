// Auto-Fill's swap pass: a spot nobody waiting may play is covered by moving a
// fielder this fill placed. Mirrors "Swap Pass" in AutoFillEngineTests.swift.

import { incompleteMessage } from '../autofillCoordinator';
import { fill } from '../autofillEngine';
import type { ConstraintSet, PlayerConstraint } from '../autofillTypes';
import {
  defaultFairPlayConfig, emptyLineup, isNonFielding, type FieldPosition, type Lineup, type Player,
} from '../model';

const RUNS = 200;
const player = (id: string, positionPreferences: Player['positionPreferences'] = {}): Player =>
  ({ id, firstName: id, lastName: 'Test', number: '0', positionPreferences });

/** Ten players. Only Ace may pitch, and Ace would rather play short. */
const oneArm = [
  player('Ace', { SS: 'Strength', P: 'Capable' }),
  ...Array.from({ length: 9 }, (_, i) => player(`N${i}`, { P: 'Never' })),
];

const run = (players: Player[], innings: number, constraints: PlayerConstraint[] = [], edit?: (l: Lineup) => void) => {
  const lineup = emptyLineup(innings);
  edit?.(lineup);
  return fill({
    scope: { kind: 'game' }, lineup, players, config: defaultFairPlayConfig(), gameLogs: [],
    constraints: { playerConstraints: constraints, patternRules: { benchInConsecutivePairs: false } } as ConstraintSet,
    referenceDate: lineup.gameDate,
  });
};
const times = (fn: () => void) => { for (let i = 0; i < RUNS; i++) fn(); };

describe('Auto-Fill swap pass', () => {
  it('moves the only pitcher to the mound, inning after inning', () => times(() => {
    const r = run(oneArm, 3);
    expect(r.unfilledSlots).toEqual([]);
    expect(r.lineup.innings.map((inn) => inn.assignments.Ace)).toEqual(['P', 'P', 'P']);
  }));

  it('covers positions other than pitcher', () => times(() => {
    const catcher = oneArm.map((p, i) => player(p.id, i === 0 ? { SS: 'Strength', C: 'Capable' } : { C: 'Never' }));
    const r = run(catcher, 1);
    expect(r.unfilledSlots).toEqual([]);
    expect(r.lineup.innings[0].assignments.Ace).toBe('C');
  }));

  it('leaves a coach-set player alone and says why the spot is open', () => times(() => {
    const r = run(oneArm, 1, [], (l) => { l.innings[0].assignments.Ace = 'SS'; });
    expect(r.lineup.innings[0].assignments.Ace).toBe('SS');
    expect(r.unfilledSlots).toEqual([{ inningIndex: 0, position: 'P', reason: 'playersNeededElsewhere' }]);
    expect(incompleteMessage(r, false)).toMatch(/^P could not be filled\. The players who could play there are needed/);
  }));

  it.each(['assign', 'prioritize'] as const)('leaves an instructed player alone (%s)', (intent) => times(() => {
    const r = run(oneArm, 1, [{ playerID: 'Ace', target: { kind: 'position', position: 'SS' }, inningRange: [0, 0], intent }]);
    // "Prioritize" only holds when short was still open on Ace's turn.
    const pos = r.lineup.innings[0].assignments.Ace;
    if (intent === 'assign') expect(pos).toBe('SS');
    if (pos === 'SS') expect(r.unfilledSlots.map((u) => u.position)).toEqual(['P']);
    else expect(r.unfilledSlots).toEqual([]);
  }));

  it('never pulls in a player the coach asked to bench', () => times(() => {
    const r = run(oneArm, 1, [{ playerID: 'Ace', target: { kind: 'bench' }, inningRange: [0, 0], intent: 'assign' }]);
    expect(r.lineup.innings[0].assignments.Ace).toBe('Bench');
    expect(r.unfilledSlots.map((u) => u.position)).toEqual(['P']);
  }));

  it('still reports a short roster as short', () => {
    const r = run(oneArm.slice(0, 7), 1);
    expect(new Set(r.unfilledSlots.map((u) => u.reason))).toEqual(new Set(['rosterTooSmall']));
  });

  it('fills a whole game for ten players without breaking a rule', () => times(() => {
    const players = [
      player('a', { P: 'Strength', '2B': 'Capable', C: 'Never' }), player('b', { '3B': 'Strength', SS: 'Strength' }),
      player('c', { C: 'Strength', RF: 'Never', P: 'Emergency' }), player('d', { LF: 'Strength', C: 'Never', P: 'Never' }),
      player('e', { '1B': 'Strength', P: 'Capable' }), player('f', { '2B': 'Strength' }), player('g', { CF: 'Strength' }),
      player('h', { P: 'Strength', SS: 'Capable' }), player('i', { '3B': 'Strength' }), player('j', { RF: 'Strength' }),
    ];
    const r = run(players, 7);
    expect(r.unfilledSlots).toEqual([]);
    for (const inn of r.lineup.innings) {
      const field = Object.values(inn.assignments).filter((x) => !isNonFielding(x));
      expect([field.length, new Set(field).size]).toEqual([9, 9]);
    }
    for (const p of players) {
      const row = r.lineup.innings.map((inn) => inn.assignments[p.id]) as FieldPosition[];
      expect(row.some((x) => p.positionPreferences[x] === 'Never')).toBe(false);
      expect(row.some((x, i) => x === 'Bench' && row[i - 1] === 'Bench')).toBe(false);
      const mound = row.flatMap((x, i) => (x === 'P' ? [i] : []));
      const between = row.slice(mound[0] ?? 0, (mound.at(-1) ?? -1) + 1);
      expect(between.every((x) => x === 'P' || x === 'Bench')).toBe(true);
    }
  }));
});
