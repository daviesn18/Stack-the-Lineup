// The schedule-sync function's pure parts: parsing a GameChanger feed and
// checking the pasted link (no network or database).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { buildGames, calendarUrl, parseICal, parseOpponent, publicHttpsUrl } from '../functions/_shared/ical';

const LA = 'America/Los_Angeles';

const feed = (...events: string[]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap((e) => ['BEGIN:VEVENT', e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');

describe('parseICal', () => {
  test('reads a UTC game with its opponent and location, unfolding long lines', () => {
    const r = parseICal(feed('UID:gc-1\r\nDTSTART:20261205T180000Z\r\nSUMMARY:Tigers @ Red\r\n  Sox\r\nLOCATION:Field 3\\, Main Park'), LA);
    assert.ok(r.ok);
    assert.deepEqual(r.events, [{
      uid: 'gc-1', date: new Date('2026-12-05T18:00:00Z'), opponent: 'Red Sox',
      location: 'Field 3, Main Park', rawSummary: 'Tigers @ Red Sox', isCancelled: false,
    }]);
  });

  test("a TZID time is that zone's wall clock, across DST", () => {
    const r = parseICal(feed(
      'UID:a\r\nDTSTART;TZID=America/New_York:20261205T100000\r\nSUMMARY:x',
      'UID:b\r\nDTSTART;TZID=America/New_York:20260705T100000\r\nSUMMARY:x',
    ), LA);
    assert.ok(r.ok);
    assert.equal(r.events[0].date.toISOString(), '2026-12-05T15:00:00.000Z');
    assert.equal(r.events[1].date.toISOString(), '2026-07-05T14:00:00.000Z');
  });

  test("floating and date-only times use the coach's zone", () => {
    const r = parseICal(feed('UID:a\r\nDTSTART:20261205T093000\r\nSUMMARY:x', 'UID:b\r\nDTSTART;VALUE=DATE:20261206\r\nSUMMARY:x'), LA);
    assert.ok(r.ok);
    assert.equal(r.events[0].date.toISOString(), '2026-12-05T17:30:00.000Z');
    assert.equal(r.events[1].date.toISOString(), '2026-12-06T08:00:00.000Z');
  });

  test('cancelled games are kept and marked; events without a UID or date are skipped', () => {
    const r = parseICal(feed('UID:a\r\nDTSTART:20261205T180000Z\r\nSTATUS:CANCELLED', 'DTSTART:20261205T180000Z', 'UID:c'), LA);
    assert.ok(r.ok);
    assert.equal(r.events.length, 1);
    assert.equal(r.events[0].isCancelled, true);
  });

  test('empty and event-less files are errors', () => {
    assert.deepEqual(parseICal('  ', LA), { ok: false, error: 'empty' });
    assert.deepEqual(parseICal('BEGIN:VCALENDAR\nEND:VCALENDAR', LA), { ok: false, error: 'no_events' });
  });
});

test('parseOpponent follows ICalParser', () => {
  assert.equal(parseOpponent('Yankees vs. Red Sox'), 'Red Sox');
  assert.equal(parseOpponent('Yankees versus Red Sox'), 'Red Sox');
  assert.equal(parseOpponent('@ Red Sox'), 'Red Sox');
  assert.equal(parseOpponent('vs Red Sox'), 'Red Sox');
  assert.equal(parseOpponent('Red Sox Game'), null);
});

test('buildGames keeps today onwards, drops practices, soonest first', () => {
  const r = parseICal(feed(
    'UID:late\r\nDTSTART:20261210T180000Z\r\nSUMMARY:vs Owls',
    'UID:past\r\nDTSTART:20261101T180000Z\r\nSUMMARY:vs Hawks',
    'UID:bp\r\nDTSTART:20261206T180000Z\r\nSUMMARY:Team Practice',
    'UID:soon\r\nDTSTART:20261205T180000Z\r\nSUMMARY:vs Eagles',
  ), LA);
  assert.ok(r.ok);
  assert.deepEqual(buildGames(r.events, new Date('2026-11-28T08:00:00Z')).map((e) => e.uid), ['soon', 'late']);
});

describe('calendarUrl', () => {
  test('webcal links become https', () => {
    assert.deepEqual(calendarUrl(' webcal://api.team-manager.gc.com/ics-calendar-documents/user/x.ics?teamId=1 '),
      { ok: true, url: 'https://api.team-manager.gc.com/ics-calendar-documents/user/x.ics?teamId=1' });
  });

  test('only public https hosts', () => {
    for (const bad of ['http://example.com/a.ics', 'https://localhost/a.ics', 'https://127.0.0.1/a.ics',
      'https://[::1]/a.ics', 'https://example.com:8443/a.ics', 'https://user:pw@example.com/a.ics', 'not a link', 'file:///etc/passwd']) {
      assert.equal(calendarUrl(bad).ok, false, bad);
    }
  });

  test("only GameChanger's hosts, so the server can't be aimed elsewhere", () => {
    for (const good of ['https://gc.com/a.ics', 'webcal://api.team-manager.gc.com/a.ics', 'https://API.GC.COM./a.ics']) {
      assert.equal(calendarUrl(good).ok, true, good);
    }
    for (const bad of ['https://example.com/a.ics', 'https://evilgc.com/a.ics', 'https://gc.com.evil.example/a.ics',
      'https://169.254.169.254.nip.io/latest/meta-data', 'https://calendar.google.com/calendar/ical/x/basic.ics']) {
      const r = calendarUrl(bad);
      assert.equal(r.ok, false, bad);
    }
  });

  test('a redirect hop needs only a public https host (a CDN), never a private one', () => {
    assert.equal(publicHttpsUrl('https://d1234.cloudfront.net/a.ics').ok, true);
    for (const bad of ['http://d1234.cloudfront.net/a.ics', 'https://127.0.0.1/a.ics', 'https://metadata.internal/x']) {
      assert.equal(publicHttpsUrl(bad).ok, false, bad);
    }
  });
});
