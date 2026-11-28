import { nextGameLineup } from '../newGame';
import { effectiveGameDate, emptyLineup } from '../model';

const now = new Date(2026, 10, 28, 14, 30);

describe('effectiveGameDate', () => {
  test('a past date nobody picked reads as today, at the same time of day', () => {
    expect(effectiveGameDate(new Date(2026, 10, 22, 15, 55), false, now)).toEqual(new Date(2026, 10, 28, 15, 55));
  });

  test('a past date a coach picked stays put', () => {
    const picked = new Date(2026, 10, 22, 15, 55);
    expect(effectiveGameDate(picked, true, now)).toBe(picked);
  });

  test('earlier today, or later, is left alone even if unpicked', () => {
    const earlier = new Date(2026, 10, 28, 8, 7);
    const later = new Date(2026, 11, 3, 10);
    expect(effectiveGameDate(earlier, false, now)).toBe(earlier);
    expect(effectiveGameDate(later, false, now)).toBe(later);
  });
});

test('the next game is a picked date', () => {
  const next = nextGameLineup({ ...emptyLineup(6), id: 'L' }, 6, { opponent: 'Tigard', gameDate: new Date(2026, 11, 1) });
  expect(next.gameDateChosen).toBe(true);
});
