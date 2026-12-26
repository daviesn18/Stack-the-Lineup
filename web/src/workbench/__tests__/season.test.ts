import { emptyLineup, type GameLog, type Lineup, type Player } from '@/core/model';

import { archiveMessage, neverPlayed, readyToArchive, seasonTotals } from '../season';

const p = (id: string, extra: Partial<Player> = {}): Player => ({ id, firstName: id, lastName: 'X', number: '', positionPreferences: {}, ...extra });
const log = (id: string, inningsPlayed: number, innings: Record<string, any>[], people: string[]): GameLog => ({
  id, gameDate: new Date(), archivedAt: new Date(), opponent: '', inningsPlayed, battingOrder: people, notes: '', pitchCounts: {},
  innings: emptyLineup(innings.length).innings.map((_, i) => ({ assignments: innings[i] })),
  playerSnapshot: people.map((x) => ({ id: x, firstName: x, lastName: 'X', number: '' })),
} as GameLog);

describe('seasonTotals', () => {
  const logs = [
    log('g1', 2, [{ A: 'P', B: 'Bench' }, { A: 'P', B: 'LF' }, { A: 'C', B: 'SS' }], ['A', 'B']),
    log('g2', 1, [{ A: 'LF', gone: 'P' }], ['A', 'gone']),
  ];
  const t = seasonTotals([p('A'), p('B'), p('C')], logs);
  it('counts innings at each position, only in the innings played', () => {
    expect(t.get('A')).toMatchObject({ games: 2, innings: 3, infield: 2, outfield: 1, bench: 0, at: { P: 2, LF: 1 } });
    expect(t.get('B')).toMatchObject({ games: 1, innings: 2, infield: 0, outfield: 1, bench: 1, at: { Bench: 1, LF: 1 } });
  });
  it('has nothing for someone who has not played, and leaves out former players', () => {
    expect(t.get('C')).toMatchObject({ games: 0, innings: 0, at: {} });
    expect(t.has('gone')).toBe(false);
  });
});

it('neverPlayed waits for three games and skips positions marked Never', () => {
  const a = p('A', { positionPreferences: { C: 'Never' } });
  const totals = (games: number) => ({ ...seasonTotals([a], []).get('A')!, games, at: { P: 1 } });
  expect(neverPlayed(a, totals(2), ['P', 'C', 'SS'])).toEqual([]);
  expect(neverPlayed(a, totals(3), ['P', 'C', 'SS'])).toEqual(['SS']);
});

describe('readyToArchive', () => {
  const now = new Date(2026, 4, 17, 8, 0);
  const game = (over: Partial<Lineup> = {}): Lineup => ({ ...emptyLineup(6), opponent: 'Tigers', status: 'finalized', gameDate: new Date(2026, 4, 16, 17, 30), ...over });

  it('is a finalized game from an earlier day, as on iPhone', () => {
    expect(readyToArchive(game(), now)).toBe(true);
    expect(readyToArchive(game({ status: 'draft' }), now)).toBe(false);
  });

  it('waits until the day after the game', () => {
    expect(readyToArchive(game(), new Date(2026, 4, 16, 23, 59))).toBe(false);
    expect(readyToArchive(game(), new Date(2026, 4, 17, 0, 0))).toBe(true);
  });

  it('is never a game with nothing in it', () => {
    expect(readyToArchive(game({ opponent: '' }), now)).toBe(false);
  });

  it('asks about the game by name when it has one', () => {
    expect(archiveMessage(game())).toBe('Your game against Tigers was on May 16, 2026. Ready to archive it?');
    expect(archiveMessage(game({ opponent: '' }))).toBe('Your game on May 16, 2026 is ready to archive.');
  });
});
