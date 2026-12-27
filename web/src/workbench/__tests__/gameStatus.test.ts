import { toggleAbsent } from '@/core/lineupOps';
import { demoTeam, newDemoTeam } from '@/dev/demoTeam';

import { gameStatus, needsSetup } from '../gameStatus';

jest.mock('@/data/supabase', () => ({ supabase: {} }));

const status = (d: ReturnType<typeof demoTeam>) =>
  gameStatus({ ...d, active: d.players.filter((p) => !d.lineup.absentPlayerIDs.includes(p.id)), issues: [] });

describe('gameStatus readiness', () => {
  it('is 0% with no players, not half done', () => {
    expect(status(newDemoTeam())).toMatchObject({ readiness: 0, peopleSet: false, attendanceMeta: 'No players yet', battingMeta: 'No batters yet' });
  });

  it('counts attendance and batting order once there are players', () => {
    expect(status({ ...newDemoTeam(), players: demoTeam().players })).toMatchObject({ readiness: 50, attendanceMeta: '10 of 10 coming' });
  });

  it('is 0% when everyone is absent', () => {
    const d = demoTeam();
    const lineup = { ...d.lineup, ...d.players.reduce((l, p) => toggleAbsent(l, p.id), d.lineup as Parameters<typeof toggleAbsent>[0]) };
    expect(status({ ...d, lineup })).toMatchObject({ readiness: 0, attendanceMeta: '0 of 10 coming' });
  });
});

describe('needsSetup', () => {
  const fresh = newDemoTeam();
  const demo = demoTeam();
  it('holds from an empty team until the first position is set', () => {
    expect(needsSetup(fresh)).toBe(true);
    expect(needsSetup({ ...fresh, lineup: demo.lineup })).toBe(false);
  });
  it('skips teams with archived games or another saved lineup', () => {
    expect(needsSetup({ ...fresh, gameLogs: demo.gameLogs })).toBe(false);
    expect(needsSetup({ ...fresh, savedGames: demo.savedGames })).toBe(false);
  });
  it('skips coaches who can only view', () => {
    expect(needsSetup({ ...fresh, access: { ...fresh.access, role: 'viewer' } })).toBe(false);
  });
});
