// GameChanger calendar feeds: the pure parts of the schedule-sync function,
// kept here so Node's tests run them unchanged (no Deno, network or database).
//
// parseICal is a port of the iPhone's ICalParser.swift (RFC 5545 subset):
// folded lines, DTSTART in UTC, with a TZID, or date-only; "A @ B" / "A vs B"
// opponents; STATUS:CANCELLED. buildGames is ScheduleImportView's filter:
// today onwards, no practices.

export interface ParsedEvent {
  uid: string;
  date: Date;
  opponent: string | null;
  location: string | null;
  rawSummary: string;
  isCancelled: boolean;
}

export type ParseResult = { ok: true; events: ParsedEvent[] } | { ok: false; error: 'empty' | 'no_events' };

/**
 * Parses an .ics document. `fallbackZone` is the coach's IANA time zone, used
 * for floating and date-only times (iOS uses the device's zone).
 */
export function parseICal(text: string, fallbackZone: string): ParseResult {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: 'empty' };
  const unfolded = trimmed.replace(/\r?\n[ \t]/g, '');
  const events: ParsedEvent[] = [];
  let props: Map<string, string> | null = null;
  for (const raw of unfolded.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === 'BEGIN:VEVENT') props = new Map();
    else if (line === 'END:VEVENT') {
      const e = props && buildEvent(props, fallbackZone);
      if (e) events.push(e);
      props = null;
    } else if (props) {
      const colon = line.indexOf(':');
      if (colon <= 0) continue;
      const key = line.slice(0, colon).toUpperCase();
      const value = line.slice(colon + 1).trim();
      if (!value) continue;
      props.set(key, value);
      const base = key.split(';')[0];
      if (base !== key) props.set(base, value);
    }
  }
  return events.length ? { ok: true, events } : { ok: false, error: 'no_events' };
}

function buildEvent(props: Map<string, string>, fallbackZone: string): ParsedEvent | null {
  const uid = props.get('UID');
  if (!uid) return null;
  const tzKey = [...props.keys()].find((k) => k.startsWith('DTSTART;TZID='));
  const zone = tzKey ? validZone(tzKey.slice('DTSTART;TZID='.length).split(';')[0]) : null;
  const dtstart = (tzKey && props.get(tzKey)) ?? props.get('DTSTART');
  const date = dtstart ? parseDate(dtstart, zone ?? fallbackZone) : null;
  if (!date) return null;
  const rawSummary = unescape(props.get('SUMMARY') ?? '');
  const location = props.has('LOCATION') ? unescape(props.get('LOCATION')!) || null : null;
  return {
    uid, date, location, rawSummary,
    opponent: parseOpponent(rawSummary),
    isCancelled: props.get('STATUS')?.toUpperCase() === 'CANCELLED',
  };
}

function validZone(zone: string): string | null {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
}

function parseDate(value: string, zone: string): Date | null {
  const v = value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, h = '0', mi = '0', s = '0', z] = m;
  const parts = [+y, +mo - 1, +d, +h, +mi, +s] as const;
  if (z) return new Date(Date.UTC(...parts));
  return zonedTime(parts, zone);
}

/** A wall-clock time in an IANA zone, as an instant (DST-aware, no libraries). */
export function zonedTime(p: readonly [number, number, number, number, number, number], zone: string): Date {
  const asUtc = Date.UTC(...p);
  let t = asUtc - offsetMs(asUtc, zone);
  // Once more at the corrected instant, for times near a DST change.
  t = asUtc - offsetMs(t, zone);
  return new Date(t);
}

function offsetMs(instant: number, zone: string): number {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const n: Record<string, number> = {};
  for (const { type, value } of f.formatToParts(new Date(instant))) n[type] = +value;
  return Date.UTC(n.year, n.month - 1, n.day, n.hour, n.minute, n.second) - Math.floor(instant / 1000) * 1000;
}

/** ICalParser.parseOpponent: "Yankees @ Red Sox", "vs Red Sox", … → "Red Sox"; otherwise null. */
export function parseOpponent(summary: string): string | null {
  const s = summary.trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  for (const p of ['@', ' vs. ', ' vs ', ' versus ']) {
    const i = lower.indexOf(p);
    if (i < 0) continue;
    const after = s.slice(i + p.length).trim();
    if (after) return after;
  }
  // "vs Red Sox" at the very start has no leading space to match " vs ".
  const lead = /^(?:vs\.?|versus)\s+(.+)$/i.exec(s);
  return lead ? lead[1].trim() : null;
}

/** ICalParser.practiceKeywords (also core/schedule.ts PRACTICE_KEYWORDS). */
const PRACTICE_KEYWORDS = [
  'practice', 'batting practice', 'bp', 'team practice',
  'infield', 'skills', 'clinic', 'workout', 'scrimmage',
  'tryout', 'try-out', 'warm-up', 'warmup',
];
export const isPractice = (summary: string) => {
  const lower = summary.toLowerCase();
  return PRACTICE_KEYWORDS.some((k) => lower.includes(k));
};

const unescape = (s: string) =>
  s.replace(/\\([,;\\nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));

/** The games to merge: from `since` (the coach's start of today) on, no practices. */
export function buildGames(events: ParsedEvent[], since: Date): ParsedEvent[] {
  return events
    .filter((e) => e.date >= since && !isPractice(e.rawSummary))
    .sort((a, b) => a.date.getTime() - b.date.getTime());
}

/** GameChanger's own hosts: gc.com and its subdomains (api.team-manager.gc.com today). */
export const isGameChangerHost = (host: string) => {
  const h = host.toLowerCase().replace(/\.$/, '');
  return h === 'gc.com' || h.endsWith('.gc.com');
};

type UrlCheck = { ok: true; url: string } | { ok: false; error: string };

/**
 * The link a coach pasted, as the https URL to fetch, or why it can't be used.
 * GameChanger hands out webcal:// links, and only GameChanger's hosts are
 * fetched: the server makes the request, so an open "fetch any link" would let
 * any signed-in user aim it at hosts of their choosing, including names that
 * resolve to private addresses (Dec 2026 security review).
 */
export function calendarUrl(raw: string): UrlCheck {
  const checked = publicHttpsUrl(raw);
  if (checked.ok && !isGameChangerHost(new URL(checked.url).hostname)) {
    return { ok: false, error: 'Only GameChanger calendar links can be synced. Copy the link from GameChanger and paste it here.' };
  }
  return checked;
}

/**
 * A public https URL, or why not: no IP literals, localhost, other ports or
 * credentials. Where a GameChanger feed may redirect (a CDN, say); the first
 * hop must pass calendarUrl.
 */
export function publicHttpsUrl(raw: string): UrlCheck {
  const text = raw.trim().replace(/^webcals?:\/\//i, 'https://');
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return { ok: false, error: "That doesn't look like a link. Copy the calendar link from GameChanger and paste it here." };
  }
  if (u.protocol !== 'https:') return { ok: false, error: 'Calendar links start with webcal:// or https://.' };
  const host = u.hostname.toLowerCase();
  if (u.port || u.username || u.password || !host.includes('.') || host === 'localhost' || host.endsWith('.localhost')
    || /^[\d.]+$/.test(host) || host.startsWith('[') || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, error: "That link can't be used. Copy the calendar link from GameChanger and paste it here." };
  }
  return { ok: true, url: u.toString() };
}
