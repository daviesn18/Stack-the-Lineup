import { emptyLineup, type Player } from '@/core/model';

import { inningState, pickerRows } from '../spots';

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
