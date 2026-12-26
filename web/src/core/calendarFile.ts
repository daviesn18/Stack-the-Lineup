// A schedule from an .ics file (iOS ScheduleImportView's file picker). Read on
// the device with the same parser the schedule-sync function runs on a linked
// calendar, so a file and a link give the same games.

import { buildGames, parseICal } from '../../supabase/functions/_shared/ical';

/** What merge_scheduled_games takes. */
export interface IncomingGame {
  uid: string; startsAt: string; opponent: string | null; location: string | null; rawSummary: string; isCancelled: boolean;
}

export type CalendarFile = { ok: true; games: IncomingGame[] } | { ok: false; reason: 'empty' | 'no_events' | 'all_past'; error: string };

/** Games from today on, without practices. `zone` is for times the file leaves without one. */
export function readCalendarFile(text: string, zone: string, now = new Date()): CalendarFile {
  const parsed = parseICal(text, zone);
  if (!parsed.ok) {
    return { ok: false, reason: parsed.error, error: parsed.error === 'empty' ? 'That file is empty.' : "There are no games in that file. Choose the .ics file from your team's schedule." };
  }
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const games = buildGames(parsed.events, today).slice(0, 500).map((e) => ({
    uid: e.uid, startsAt: e.date.toISOString(), opponent: e.opponent, location: e.location, rawSummary: e.rawSummary, isCancelled: e.isCancelled,
  }));
  return games.length ? { ok: true, games } : { ok: false, reason: 'all_past', error: 'That file has no games coming up.' };
}
