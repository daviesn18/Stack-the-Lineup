// schedule-sync: pulls a team's GameChanger calendar into scheduled_games.
//
// A browser can't fetch GameChanger's feed itself (no CORS), so the web's
// "Sync calendar" calls this. It fetches the link, parses it
// (_shared/ical.ts, a port of iOS ICalParser), and merges the games through
// merge_scheduled_games as the calling coach, so the database's own access
// checks decide who may sync and who may change the link.
//
// POST { teamId, url?, since, zone }
//   url    a newly pasted link (owner only); omitted, the stored link is used
//   since  the coach's start of today (ISO); earlier games are skipped, as on iOS
//   zone   the coach's IANA time zone, for times the feed leaves floating
// → 200 { added, updated, games } or 4xx/5xx { error } with a message to show.
//
// verify_jwt stays on (the default), but a publishable key passes the gateway
// too, so the function also requires a signed-in user before fetching anything.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { buildGames, calendarUrl, parseICal, publicHttpsUrl } from '../_shared/ical.ts';

const MAX_BYTES = 2_000_000;
const MAX_REDIRECTS = 3;

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });

const FEED_ERROR = "Couldn't get your schedule from GameChanger. The link may have expired: copy a fresh one and try again.";

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'POST only' });

  let body: { teamId?: string; url?: string; since?: string; zone?: string };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'Bad request' });
  }
  const since = new Date(body.since ?? '');
  if (!body.teamId || Number.isNaN(since.getTime())) return json(400, { error: 'Bad request' });
  const zone = safeZone(body.zone);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  });
  // The gateway lets a request carrying only the publishable key through, and
  // nothing should be fetched for someone who isn't signed in.
  const { data: { user } } = await db.auth.getUser();
  if (!user) return json(401, { error: 'Sign in to sync your calendar.' });

  // Who may sync, checked before anything is fetched: a coach who can edit the
  // team, and only the owner with a new link. merge_scheduled_games checks the
  // same again when it writes; this stops a stranger (or an editor with a link
  // of their own) from making the server fetch anything at all.
  const { data: team, error: teamError } = await db.from('teams')
    .select('owner_id, calendar_subscription_url').eq('id', body.teamId).maybeSingle();
  if (teamError || !team) return json(404, { error: 'Team not found' });
  const { data: canEdit, error: editError } = await db.rpc('can_edit_team', { t: body.teamId });
  if (editError || canEdit !== true) return json(404, { error: 'Team not found' });
  if (body.url && team.owner_id !== user.id) {
    // An assistant may send the stored link back (as the merge allows), not a new one.
    const pasted = calendarUrl(body.url);
    if (!pasted.ok || pasted.url !== team.calendar_subscription_url) {
      return json(403, { error: 'Only the head coach can change the calendar link.' });
    }
  }

  // The link: the one pasted, or the team's stored one.
  const link = body.url || team.calendar_subscription_url || '';
  if (!link) return json(400, { error: 'This team has no calendar link yet.' });
  const checked = calendarUrl(link);
  if (!checked.ok) return json(400, { error: checked.error });

  let text: string;
  try {
    text = await fetchFeed(checked.url);
  } catch (e) {
    console.error('schedule-sync fetch failed', (e as Error).message);
    return json(502, { error: FEED_ERROR });
  }
  const parsed = parseICal(text, zone);
  if (!parsed.ok) {
    return json(422, { error: parsed.error === 'empty' ? 'That calendar is empty.' : 'No games were found in that calendar.' });
  }
  const games = buildGames(parsed.events, since).slice(0, 500).map((e) => ({
    uid: e.uid, startsAt: e.date.toISOString(), opponent: e.opponent, location: e.location,
    rawSummary: e.rawSummary, isCancelled: e.isCancelled,
  }));

  const { data, error } = await db.rpc('merge_scheduled_games', {
    p_team_id: body.teamId, p_url: body.url ? checked.url : null, p_games: games,
  });
  if (error) {
    if (error.hint === 'owner_only') return json(403, { error: 'Only the head coach can change the calendar link.' });
    if (error.code === '42501') return json(404, { error: 'Team not found' });
    console.error('schedule-sync merge failed', error.message);
    return json(500, { error: "Couldn't save the schedule. Try again." });
  }
  return json(200, { ...(data as Record<string, number>), games: games.length });
});

function safeZone(zone: string | undefined): string {
  try {
    if (zone) {
      new Intl.DateTimeFormat('en-US', { timeZone: zone });
      return zone;
    }
  } catch { /* fall through */ }
  return 'America/Los_Angeles';
}

/** GETs the feed, re-checking every redirect hop and capping time and size. */
async function fetchFeed(start: string): Promise<string> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      headers: { accept: 'text/calendar, */*;q=0.5', 'user-agent': 'StackTheLineup-ScheduleSync/1.0' },
    });
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get('location');
      await res.body?.cancel();
      if (!next) throw new Error(`redirect ${res.status} without location`);
      // The first hop was a GameChanger host (calendarUrl); a redirect may
      // land on its CDN, so later hops need only be public https.
      const checked = publicHttpsUrl(new URL(next, url).toString());
      if (!checked.ok) throw new Error('redirect to a disallowed host');
      url = checked.url;
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`HTTP ${res.status}`);
    }
    const reader = res.body!.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        throw new Error('feed too large');
      }
      chunks.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.byteLength; }
    return new TextDecoder().decode(all);
  }
  throw new Error('too many redirects');
}
