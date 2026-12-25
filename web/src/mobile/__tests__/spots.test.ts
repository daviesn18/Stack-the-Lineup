import { emptyLineup, type Player } from '@/core/model';

import { benchRowCount, columnWidth, defaultLastInning, inningState, pickerRows } from '../spots';

const player = (id: string, positionPreferences: Player['positionPreferences'] = {}): Player =>
  ({ id, firstName: id, lastName: '', number: '', positionPreferences });

const active = [
  player('never', { P: 'Never' }), player('holder', { P: 'Strength' }), player('plain'),
  player('playing', { P: 'Strength' }), player('sitting', { P: 'Strength' }),
];
const lineup = emptyLineup(2);
lineup.innings[0].assignments = { holder: 'P', playing: 'SS', sitting: 'Bench', never: 'ABS' };
const ids = (over: Partial<Parameters<typeof pickerRows>[0]> = {}) =>
  pickerRows({ lineup, active, inning: 0, pos: 'P', showPreferences: true, ...over }).map((r) => r.player.id);

describe('pickerRows', () => {
  it('puts strong players who are sitting first, and the current holder last', () => {
    expect(ids()).toEqual(['sitting', 'playing', 'plain', 'never', 'holder']);
  });
  it('ignores and hides preferences when they are locked', () => {
    const rows = pickerRows({ lineup, active, inning: 0, pos: 'P', showPreferences: false });
    expect(rows.every((r) => r.tier === undefined)).toBe(true);
    expect(rows.map((r) => r.player.id)).toEqual(['plain', 'sitting', 'never', 'playing', 'holder']);
  });
  it("leaves out players already absent when picking who's absent", () => {
    expect(ids({ pos: 'ABS' })).not.toContain('never');
  });
});

it('inningState', () => {
  expect(inningState(0, 9, 10)).toBe('done');
  expect(inningState(3, 9, 10)).toBe('partial');
  expect(inningState(9, 9, 10)).toBe('empty');
  expect(inningState(0, 9, 0)).toBe('empty');
});

it('benchRowCount fits the fullest bench', () => {
  const l = emptyLineup(2);
  expect(benchRowCount(l, active, 9)).toBe(1);
  expect(benchRowCount(l, active, 2)).toBe(3);
  l.innings[1].assignments = { never: 'Bench', holder: 'Bench', gone: 'Bench' };
  expect(benchRowCount(l, active, 9)).toBe(2);
});

it('columnWidth shares the room, then stops shrinking', () => {
  expect(columnWidth({ width: 324, count: 6, gap: 4, min: 46 })).toBe(50);
  expect(columnWidth({ width: 300, count: 9, gap: 4, min: 46 })).toBe(46);
});

it('defaultLastInning stops at the last inning in use, or one short of an empty game', () => {
  expect(defaultLastInning(emptyLineup(7), () => true)).toBe(5);
  expect(defaultLastInning(emptyLineup(1), () => true)).toBe(0);
  const l = emptyLineup(7);
  l.innings[2].assignments = { plain: 'C' };
  expect(defaultLastInning(l, (i) => i === 1)).toBe(2);
  // Innings 1 to 3 are full, so offer the rest of the game.
  expect(defaultLastInning(l, (i) => i > 2)).toBe(6);
});
