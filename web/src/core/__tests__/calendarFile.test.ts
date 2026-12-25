import { readCalendarFile } from '../calendarFile';

const event = (uid: string, start: string, summary: string, extra = '') =>
  `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART${start}\r\nSUMMARY:${summary}\r\n${extra}END:VEVENT\r\n`;
const file = (...events: string[]) => `BEGIN:VCALENDAR\r\n${events.join('')}END:VCALENDAR\r\n`;
const now = new Date(2026, 3, 10, 15, 0);
const zone = 'America/Los_Angeles';

describe('readCalendarFile', () => {
  it('takes games from today on, soonest first, without practices', () => {
    const r = readCalendarFile(file(
      event('late', ':20260501T010000Z', 'Mudcats @ Owls', 'LOCATION:Field 2\\, North\r\n'),
      event('past', ':20260401T010000Z', 'Mudcats vs Reds'),
      event('practice', ':20260420T010000Z', 'Team Practice'),
      event('soon', ';TZID=America/New_York:20260418T100000', 'Mudcats vs Hawks', 'STATUS:CANCELLED\r\n'),
    ), zone, now);
    expect(r).toEqual({ ok: true, games: [
      { uid: 'soon', startsAt: '2026-04-18T14:00:00.000Z', opponent: 'Hawks', location: null, rawSummary: 'Mudcats vs Hawks', isCancelled: true },
      { uid: 'late', startsAt: '2026-05-01T01:00:00.000Z', opponent: 'Owls', location: 'Field 2, North', rawSummary: 'Mudcats @ Owls', isCancelled: false },
    ] });
  });

  it('says why a file gives nothing', () => {
    expect(readCalendarFile('  ', zone, now)).toMatchObject({ ok: false, reason: 'empty' });
    expect(readCalendarFile('First,Last\nJake,Rivera', zone, now)).toMatchObject({ ok: false, reason: 'no_events' });
    expect(readCalendarFile(file(event('past', ':20260401T010000Z', 'Mudcats vs Reds')), zone, now)).toMatchObject({ ok: false, reason: 'all_past' });
  });
});
