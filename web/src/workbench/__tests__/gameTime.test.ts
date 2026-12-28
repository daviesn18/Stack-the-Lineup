import { minuteOptions, timeParts, withTimeParts } from '../gameTime';
import { defaultNextDate } from '../season';

test('minutes are quarter hours, plus an odd one the game already has', () => {
  expect(minuteOptions(30)).toEqual([0, 15, 30, 45]);
  expect(minuteOptions(50)).toEqual([0, 15, 30, 45, 50]);
});

test('12-hour parts change without disturbing the rest', () => {
  expect(timeParts('00:15')).toEqual({ hour: 12, minute: 15, pm: false });
  expect(timeParts('13:30')).toEqual({ hour: 1, minute: 30, pm: true });
  expect(withTimeParts('13:30', { minute: 45 })).toBe('13:45');
  expect(withTimeParts('13:30', { pm: false })).toBe('01:30');
  expect(withTimeParts('13:30', { hour: 12 })).toBe('12:30');
  expect(withTimeParts('09:00', { hour: 12 })).toBe('00:00');
});

test('the next game is a week on, at the nearest quarter hour', () => {
  const next = (h: number, m: number) => {
    const from = new Date(2099, 4, 4, h, m);
    const d = defaultNextDate(from);
    return [d.getDate() - from.getDate(), d.getHours(), d.getMinutes()];
  };
  expect(next(13, 36)).toEqual([7, 13, 30]);
  expect(next(13, 53)).toEqual([7, 14, 0]);
  expect(next(18, 15)).toEqual([7, 18, 15]);
  expect(next(23, 58)).toEqual([7, 23, 45]);
});
