import { defaultFairPlayConfig, defaultPitchingConfig } from '@/core/model';
import { applyLittleLeaguePreset } from '@/core/pitching';
import type { TeamInfo } from '@/data/teamStore';

import {
  missingAgesNote, changeCount, clampToGame, draftFromTeam, draftProblems, littleLeagueRows, nextBracket, positionsCleared, savable, teamFromDraft, teamSummary, teamWithChanges, tierCells, unfinished,
  type BracketRow,
} from '../teamSettings';

const team = (): TeamInfo => ({
  id: 'T', name: 'Mudcats', colorHex: '1b2c5d', coachName: 'Coach', gameInningCount: 7,
  fairPlayConfig: defaultFairPlayConfig(), pitchingConfig: applyLittleLeaguePreset({ ...defaultPitchingConfig(), rulesEnabled: true }),
});

describe('team settings draft', () => {
  it('round-trips a team with no changes', () => {
    const t = team();
    const d = draftFromTeam(t);
    expect(changeCount(d, d)).toBe(0);
    const back = teamFromDraft(t, d);
    expect(back.fairPlayConfig).toEqual(t.fairPlayConfig);
    expect(back.pitchingConfig.ageLimits).toEqual(t.pitchingConfig.ageLimits);
    expect(back.colorHex).toBe('1B2C5D');
  });

  it('pausing fair play turns the rules off and keeps the coach values', () => {
    const t = team();
    const d = { ...draftFromTeam(t), fp: false };
    const paused = teamFromDraft(t, d);
    expect(teamSummary(paused).fair).toBe('Off');
    expect(paused.fairPlayConfig.pausedRules?.minimumFieldingInnings).toBe(4);
    const again = draftFromTeam(paused);
    expect(again.fp).toBe(false);
    expect(again.fair.minimumFieldingInnings).toBe(4);
    const resumed = teamFromDraft(paused, { ...again, fp: true });
    expect(resumed.fairPlayConfig).toEqual(t.fairPlayConfig);
  });

  it('pausing leaves the positions on the field alone', () => {
    const t = team();
    t.fairPlayConfig = { ...t.fairPlayConfig, noPitcher: true, outfielderCount: 4 };
    const paused = teamFromDraft(t, { ...draftFromTeam(t), fp: false }).fairPlayConfig;
    expect(paused.noPitcher).toBe(true);
    expect(paused.outfielderCount).toBe(4);
  });

  it('shows and keeps rules an iPhone turned back on over a web pause', () => {
    const t = team();
    const paused = teamFromDraft(t, { ...draftFromTeam(t), fp: false });
    // The iPhone's own rules, with the web's saved values left behind.
    const fair = { ...defaultFairPlayConfig(), equalBenchTime: true, minimumFieldingInnings: 2 };
    const fromPhone = { ...paused, fairPlayConfig: { ...paused.fairPlayConfig, ...fair } };
    const d = draftFromTeam(fromPhone);
    expect(d.fp).toBe(true);
    expect(d.fair).toEqual(fair);
    expect(teamSummary(fromPhone).fair).toBe('Custom');
    expect(teamFromDraft(fromPhone, { ...d, name: 'Renamed' }).fairPlayConfig).toEqual(fair);
  });

  it('stays paused when an iPhone changes only the positions on the field', () => {
    const t = team();
    const paused = teamFromDraft(t, { ...draftFromTeam(t), fp: false });
    const d = draftFromTeam({ ...paused, fairPlayConfig: { ...paused.fairPlayConfig, noPitcher: true, outfielderCount: 4 } });
    expect(d.fp).toBe(false);
    expect(d.fair.minimumFieldingInnings).toBe(4);
    expect(d.fair.noPitcher).toBe(true);
  });

  it('counts changes per setting, one per bracket row', () => {
    const d = draftFromTeam(team());
    const e = { ...d, name: 'X', gameLen: 6, brackets: d.brackets.slice(1).map((r, i) => (i === 0 ? { ...r, max: 80 } : r)) };
    expect(changeCount(d, e)).toBe(4);
  });

  it('clamps minimums to a shorter game', () => {
    const f = clampToGame({ ...defaultFairPlayConfig(), minimumFieldingInnings: 6, catcherToPitcherThreshold: 5 }, 4);
    expect(f.minimumFieldingInnings).toBe(4);
    expect(f.catcherToPitcherThreshold).toBe(4);
  });

  it('sums up how a team plays in the iPhone\'s words', () => {
    const t = { ...team(), gameInningCount: 6, fairPlayConfig: defaultFairPlayConfig() };
    const d = draftFromTeam(t);
    const after = (c: Partial<typeof d>) => teamSummary(teamFromDraft(t, { ...d, ...c }));
    expect(after({}).format).toBe('6 innings, 9 fielders');
    expect(after({ fair: { ...d.fair, noPitcher: true, outfielderCount: 4 } })).toMatchObject({ format: '6 innings, 9 fielders', fair: 'Default' });
    expect(after({ gameLen: 3, fair: clampToGame(d.fair, 3) }).fair).toBe('Default');
    expect(after({ fair: { ...d.fair, equalBenchTime: true } }).fair).toBe('Custom');
    expect(after({ fp: false }).fair).toBe('Off');
    const preset = { pc: true, cap: false, brackets: littleLeagueRows() };
    expect(after(preset).pitch).toBe('Little League');
    expect(after({ ...preset, cap: true }).pitch).toBe('Custom');
    expect(after({ ...preset, brackets: preset.brackets.slice(1) }).pitch).toBe('Custom');
    expect(after({ ...preset, pc: false }).pitch).toBe('Off');
  });
});

describe('age bracket table', () => {
  const row = (max: number | '', t: BracketRow['t']): BracketRow => ({ bracket: '9-10', max, t });

  it('shows each tier range up to the next filled tier or the daily max', () => {
    expect(tierCells(row(75, [21, 36, 51, 66]))).toEqual([
      { kind: 'range', text: '21–35' }, { kind: 'range', text: '36–50' }, { kind: 'range', text: '51–65' }, { kind: 'range', text: '66–75' },
    ]);
    expect(tierCells(row(50, [21, 36, '', '']))).toEqual([
      { kind: 'range', text: '21–35' }, { kind: 'range', text: '36–50' }, { kind: 'skipped' }, { kind: 'skipped' },
    ]);
  });

  it('flags out-of-order and empty tiers', () => {
    expect(tierCells(row(75, [21, 20, '', ''])).map((c) => c.kind)).toEqual(['check', 'check', 'skipped', 'skipped']);
    expect(tierCells(row(30, [21, 36, '', ''])).map((c) => c.kind)).toEqual(['range', 'check', 'skipped', 'skipped']);
  });

  it('blocks saving a bracket with a problem', () => {
    const d = draftFromTeam(team());
    expect(draftProblems(d)).toEqual([]);
    expect(draftProblems({ ...d, brackets: [row('', [21, 36, '', ''])] })).toHaveLength(1);
    expect(draftProblems({ ...d, brackets: [row(75, ['', 36, '', ''])] })).toHaveLength(1);
    expect(draftProblems({ ...d, name: ' ' })).toHaveLength(1);
  });

  it('adds the next bracket, copying the one before it', () => {
    const rows: BracketRow[] = [{ bracket: '9-10', max: 70, t: [20, 35, '', ''] }];
    expect(nextBracket(rows)).toEqual({ bracket: '11-12', max: 70, t: [20, 35, '', ''] });
    expect(nextBracket([])?.bracket).toBe('7-8');
    const all = draftFromTeam(team()).brackets;
    expect(nextBracket(all)).toBeNull();
  });

  it('saves skipped tiers as absent', () => {
    const t = team();
    const d = draftFromTeam(t);
    const out = teamFromDraft(t, { ...d, brackets: [row(75, [21, 36, '', ''])] });
    expect(out.pitchingConfig.ageLimits).toEqual({ '9-10': { dailyMax: 75, restDay1Min: 21, restDay2Min: 36 } });
  });
});

describe('missingAgesNote', () => {
  const player = (leagueAge?: number) => ({ id: String(leagueAge), firstName: 'A', lastName: 'B', number: '', positionPreferences: {}, leagueAge });
  it('is silent with no players, or when everyone has an age', () => {
    expect(missingAgesNote([])).toBeNull();
    expect(missingAgesNote([player(10)])).toBeNull();
  });
  it('says who is left out', () => {
    expect(missingAgesNote([player(), player()])).toMatch(/^No players have a league age/);
    expect(missingAgesNote([player(10), player()])).toMatch(/^1 player has no league age/);
    expect(missingAgesNote([player(10), player(), player()])).toMatch(/^2 players have no league age/);
  });
});

describe('saving as the coach goes', () => {
  const saved = draftFromTeam(team());

  it('saves everything else while the name is blank', () => {
    const d = { ...saved, name: '  ', color: 'FF0000' };
    expect(savable(saved, d)).toEqual({ ...saved, color: 'FF0000' });
  });

  it('keeps the saved weekly cap and age bracket until the new ones are filled in', () => {
    const first = saved.brackets[0];
    const d = { ...saved, cap: true, capN: 0, brackets: [{ ...first, max: 0 }, ...saved.brackets.slice(1)] };
    const ready = savable(saved, d);
    expect(ready.brackets).toEqual(saved.brackets);
    expect(ready.capN).toBe(saved.capN);
    expect(ready.cap).toBe(true);
  });

  it('holds back a new age bracket until it is filled in', () => {
    const row: BracketRow = { ...saved.brackets[0], bracket: saved.brackets[0].bracket, max: 0 };
    const fewer = { ...saved, brackets: saved.brackets.slice(1) };
    expect(savable(fewer, { ...fewer, brackets: [row, ...fewer.brackets] }).brackets).toEqual(fewer.brackets);
  });

  it('removes a bracket the coach removed', () => {
    expect(savable(saved, { ...saved, brackets: saved.brackets.slice(1) }).brackets).toEqual(saved.brackets.slice(1));
  });

  it('keeps only half-typed and half-filled edits on screen after a save', () => {
    expect(unfinished({ name: 'Red ', color: 'FF0000', coach: 'Ana' })).toEqual({ name: 'Red ' });
    expect(unfinished({ name: '' })).toEqual({ name: '' });
    expect(unfinished({ name: 'Red Sox', brackets: saved.brackets })).toEqual({});
    const half = [{ ...saved.brackets[0], max: 0 }];
    expect(unfinished({ brackets: half })).toEqual({ brackets: half });
  });

  it('leaves the rules exactly as stored when only the name changed', () => {
    const t = { ...team(), pitchingConfig: defaultPitchingConfig() };
    const d = draftFromTeam(t);
    const renamed = teamWithChanges(t, d, { ...d, name: 'Red Sox' });
    expect(renamed.name).toBe('Red Sox');
    expect(renamed.pitchingConfig).toBe(t.pitchingConfig);
    expect(renamed.fairPlayConfig).toBe(t.fairPlayConfig);
    expect(teamWithChanges(t, d, { ...d, pc: !d.pc }).pitchingConfig.rulesEnabled).toBe(!t.pitchingConfig.rulesEnabled);
  });

  it('finds the positions a change would clear, and only ones someone plays', () => {
    const fair = defaultFairPlayConfig();
    const innings = [{ assignments: { a: 'P' as const, b: 'LF' as const } }];
    expect(positionsCleared(innings, fair, { ...fair, noPitcher: true })).toEqual(['P']);
    expect(positionsCleared(innings, fair, { ...fair, noCatcher: true })).toEqual([]);
    expect(positionsCleared(innings, fair, fair)).toEqual([]);
  });
});
