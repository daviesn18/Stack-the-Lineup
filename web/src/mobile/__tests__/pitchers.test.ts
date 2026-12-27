import { defaultPitchingConfig, emptyLineup, type GameLog, type Player } from '@/core/model';
import { applyLittleLeaguePreset } from '@/core/pitching';

import { blockedPitchers, inningList, pitcherRows, pitchInfo, pitchWarning } from '../pitchers';

const player = (id: string, leagueAge?: number, positionPreferences: Player['positionPreferences'] = {}): Player =>
  ({ id, firstName: id, lastName: '', number: '', positionPreferences, ...(leagueAge ? { leagueAge } : {}) });
const game = (day: number, pitchCounts: Record<string, number>) => ({ gameDate: new Date(2026, 4, day, 18), pitchCounts }) as unknown as GameLog;

const fresh = player('fresh', 10);
const tired = player('tired', 10);
const capped = player('capped', 10);
const ageless = player('ageless');
const adult = player('adult', 17);
const never = player('never', 10, { P: 'Never' });
const active = [tired, ageless, capped, fresh, adult, never];
// Saturday, May 16, 2026. 40 pitches on Thursday means two days of rest: back on Sunday.
const rules = {
  gameLogs: [game(14, { tired: 40 }), game(12, { capped: 20 })], gameDate: new Date(2026, 4, 16, 10),
  config: applyLittleLeaguePreset({ ...defaultPitchingConfig(), rulesEnabled: true, weeklyLimitEnabled: true, weeklyLimit: 80 }),
};

it('pitchInfo says what each player can do, and never makes an unchecked player sound cleared', () => {
  expect(pitchInfo(fresh, rules)).toEqual({ text: '75 pitches left', blocked: false, tone: 'ok' });
  expect(pitchInfo(capped, rules)).toEqual({ text: '60 pitches left', blocked: false, tone: 'low' });
  expect(pitchInfo(tired, rules)).toEqual({ text: 'Rests until Sun, May 17', blocked: true, tone: 'stop' });
  expect(pitchInfo(ageless, rules)).toMatchObject({ text: 'No league age', blocked: true });
  expect(pitchInfo(adult, rules)).toMatchObject({ text: 'No limit set for their age', blocked: false });
  expect(pitchInfo(never, rules)).toMatchObject({ text: '75 pitches left' });
  expect(pitchInfo(fresh, { ...rules, config: { ...rules.config, weeklyLimit: 50 } })).toEqual({ text: '50 pitches left', blocked: false, tone: 'ok' });
  expect(pitchInfo(tired, { ...rules, config: { ...rules.config, rulesEnabled: false } })).toBeNull();
});

it('pitcherRows puts who can throw first and leaves out Never', () => {
  const l = emptyLineup(3);
  l.innings[0].assignments = { tired: 'P' };
  l.innings[2].assignments = { tired: 'P' };
  const rows = pitcherRows(l, active, rules);
  expect(rows.map((r) => r.player.id)).toEqual(['fresh', 'capped', 'adult', 'tired', 'ageless']);
  expect(rows[3]).toMatchObject({ thrown: 40, innings: [0, 2] });
});

describe('blockedPitchers', () => {
  const l = emptyLineup(2);
  l.innings[0].assignments = { fresh: 'P', tired: 'SS' };
  l.innings[1].assignments = { tired: 'P', fresh: 'SS' };
  const ids = (pid: string, innings: number[], pos: Parameters<typeof blockedPitchers>[1]['pos']) =>
    blockedPitchers(l, { pid, innings, pos }, active, rules).map((p) => p.id);
  it('catches a resting player picked for pitcher', () => expect(ids('tired', [0], 'P')).toEqual(['tired']));
  it('catches one swapped to pitcher by moving the current pitcher', () => expect(ids('fresh', [0], 'SS')).toEqual(['tired']));
  it('says nothing when they were already pitching, or come off', () => {
    expect(ids('tired', [1], 'P')).toEqual([]);
    expect(ids('tired', [1], null)).toEqual([]);
    expect(ids('fresh', [1], 'P')).toEqual([]);
  });
});

it('words', () => {
  expect(pitchWarning(tired, rules).text).toContain('can pitch again Sun, May 17');
  expect(pitchWarning(ageless, rules).title).toBe('ageless has no league age');
  expect(inningList([0])).toBe('Inning 1');
  expect(inningList([0, 2])).toBe('Innings 1, 3');
});
