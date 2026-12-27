import { runAutoFill } from '../autofillCoordinator';
import { defaultFairPlayConfig, defaultPitchingConfig, emptyLineup, type Player } from '../model';
import { applyLittleLeaguePreset } from '../pitching';

// A roster as pasted or imported: names only, no ages or preferences.
const roster = (n: number): Player[] => Array.from({ length: n }, (_, i) => ({
  id: `P${i}`, firstName: `F${i}`, lastName: 'X', number: '', positionPreferences: {},
}));
const run = (n: number, rulesOn: boolean) => runAutoFill({
  scope: { kind: 'through', inning: 6 }, prompt: '', lineup: emptyLineup(7), players: roster(n), config: defaultFairPlayConfig(),
  pitchingConfig: rulesOn ? applyLittleLeaguePreset({ ...defaultPitchingConfig(), rulesEnabled: true }) : defaultPitchingConfig(), gameLogs: [],
});

describe('Auto-Fill on a new roster', () => {
  it.each([9, 12])('fills every spot for %i players with the default rules', (n) => {
    expect(run(n, false)).toMatchObject({ unfilledCount: 0, openSummary: null });
  });
  it('says pitcher stayed open when pitch count rules are on and nobody has an age', () => {
    const out = run(9, true);
    expect(out).toMatchObject({ unfilledCount: 7, openSummary: 'Pitcher is still open in 7 innings' });
    expect(out.incompleteMessage).toContain('no league age');
  });
  it('counts spots when several positions stay open', () => {
    expect(run(7, false).openSummary).toMatch(/^\d+ spots are still open$/);
  });
});
