// The time half of a game's date and time: a 12-hour clock in quarter hours.

const pad = (n: number) => String(n).padStart(2, '0');

/** Minutes a game can start on: every quarter hour. */
export const GAME_MINUTES = [0, 15, 30, 45];
/** The minutes to offer, keeping one already set off the quarter hour (a synced game at 5:50). */
export function minuteOptions(current: number): number[] {
  return GAME_MINUTES.includes(current) ? GAME_MINUTES : [...GAME_MINUTES, current].sort((a, b) => a - b);
}
/** An "HH:MM" (24 hour) value with its 12-hour clock parts changed. */
export function withTimeParts(time: string, change: { hour?: number; minute?: number; pm?: boolean }): string {
  const { hour, minute, pm } = { ...timeParts(time), ...change };
  return `${pad((hour % 12) + (pm ? 12 : 0))}:${pad(minute)}`;
}
export function timeParts(time: string) {
  const [h, minute] = time.split(':').map(Number);
  return { hour: h % 12 || 12, minute, pm: h >= 12 };
}
