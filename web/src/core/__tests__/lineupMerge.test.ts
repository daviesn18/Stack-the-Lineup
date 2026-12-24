import { demoTeam } from '@/dev/demoTeam';

import { mergeLineup, sameLineup } from '../lineupMerge';
import { finalize, moveBatter, place, removePlayer, toggleAbsent } from '../lineupOps';

const d = demoTeam();
const base = d.lineup;
type L = typeof base;
const id = (n: string) => d.players.find((p) => p.firstName === n)!.id;
const merge = (mine: L, theirs: L, over = {}) =>
  mergeLineup({ base, mine, theirs, sameGame: true, players: d.players, config: d.team.fairPlayConfig, ...over });
const put = (l: L, who: string, inning: number, pos: Parameters<typeof place>[3]) => place(l, id(who), inning, pos) as L;

describe('mergeLineup', () => {
  it('puts my change on top when nobody else changed anything', () => {
    const mine = put(base, 'Eli', 0, 'P');
    const r = merge(mine, base);
    expect(r.conflicts).toEqual([]);
    expect(sameLineup(r.lineup, mine)).toBe(true);
  });

  it('keeps both when we changed different innings', () => {
    const r = merge(put(base, 'Eli', 0, 'P'), put(base, 'Tyler', 3, 'P'));
    expect(r.conflicts).toEqual([]);
    expect(r.lineup.innings[0].assignments[id('Eli')]).toBe('P');
    expect(r.lineup.innings[3].assignments[id('Tyler')]).toBe('P');
  });

  it('asks when we changed the same inning differently, and not when we agree', () => {
    const mine = put(base, 'Eli', 1, 'P');
    expect(merge(mine, put(base, 'Tyler', 1, 'P')).conflicts).toEqual(['inning 2']);
    expect(merge(mine, put(base, 'Eli', 1, 'P')).conflicts).toEqual([]);
  });

  it('takes theirs when I changed nothing', () => {
    const theirs = put(base, 'Tyler', 1, 'P');
    expect(merge(base, theirs)).toEqual({ lineup: theirs, conflicts: [] });
  });

  it('asks before putting positions on another game', () => {
    const mine = put(base, 'Eli', 0, 'P');
    expect(merge(mine, { ...base, opponent: 'Someone else' }).conflicts).toEqual(['which game this is']);
    expect(merge(mine, base, { sameGame: false }).conflicts).toEqual(['which game this is']);
    expect(merge(mine, { ...base, gameDate: new Date(2030, 1, 1), gameDateChosen: true }).conflicts).toEqual(['which game this is']);
  });

  it("doesn't mistake an unpicked date rolling over to today for a change", () => {
    const tomorrow = new Date(base.gameDate.getTime() + 86_400_000);
    expect(merge(put(base, 'Eli', 0, 'P'), { ...base, gameDate: tomorrow }).conflicts).toEqual([]);
  });

  it('asks before undoing a finalized lineup, or finalizing over a change', () => {
    expect(merge(put(base, 'Eli', 0, 'P'), finalize(base, 'Sam') as L).conflicts).toEqual(['whether it was finalized']);
    expect(merge(finalize(base, 'Me') as L, put(base, 'Tyler', 3, 'P')).conflicts).toEqual(['whether it was finalized']);
    expect(merge(finalize(base, 'Me') as L, base).conflicts).toEqual([]);
  });

  it('asks when the order or absences clash', () => {
    expect(merge(moveBatter(base, id('Eli'), 0) as L, moveBatter(base, id('Leo'), 0) as L).conflicts).toEqual(['the batting order']);
  });

  it('drops players who left the roster, and spots given to someone I marked absent', () => {
    const gone = id('Leo');
    const r = merge(put(base, 'Eli', 0, 'P'), removePlayer(base, gone) as L, { players: d.players.filter((p) => p.id !== gone) });
    expect(r.lineup.innings.some((i) => gone in i.assignments)).toBe(false);
    expect(r.lineup.battingOrder).not.toContain(gone);
    const away = merge(toggleAbsent({ ...base, innings: base.innings.map(() => ({ assignments: {} })) }, id('Jake')) as L, base);
    expect(away.lineup.innings.some((i) => id('Jake') in i.assignments)).toBe(false);
  });
});
