// merge_scheduled_games / unlink_calendar (20261128000100_schedule_sync.sql):
// iOS's mergeScheduledGames rule, and who may sync. Run with `npm run test:db`.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';

import { asUser, createUser, freshDb, uuid } from './harness.mjs';

let db;
before(async () => { db = await freshDb(); });
after(async () => { await db.close(); });

const URL1 = 'https://api.team-manager.gc.com/ics-calendar-documents/user/a.ics';
const game = (uid, startsAt, extra = {}) => ({ uid, startsAt, opponent: 'Owls', location: 'Field 1', rawSummary: 'vs Owls', isCancelled: false, ...extra });

async function team() {
  const owner = await createUser(db);
  const editor = await createUser(db);
  const viewer = await createUser(db);
  const id = uuid();
  await asUser(db, owner, (d) => d.query(`insert into public.teams (id, name) values ($1, 'Cubs')`, [id]));
  await db.query(`insert into public.team_members (team_id, user_id, role) values ($1, $2, 'editor'), ($1, $3, 'viewer')`, [id, editor, viewer]);
  return { id, owner, editor, viewer };
}

const merge = (user, teamId, url, games) => asUser(db, user, async (d) =>
  (await d.query('select public.merge_scheduled_games($1, $2, $3::jsonb) as r', [teamId, url, JSON.stringify(games)])).rows[0].r);

const games = (teamId) => db.query(
  `select id, ical_uid, starts_at, opponent, is_cancelled from public.scheduled_games where team_id = $1 order by starts_at`, [teamId],
).then((r) => r.rows);

test('adds new games, updates changed ones in place, and leaves the rest alone', async () => {
  const t = await team();
  assert.deepEqual(await merge(t.owner, t.id, URL1, [game('a', '2026-12-05T18:00:00Z'), game('b', '2026-12-12T18:00:00Z')]),
    { added: 2, updated: 0 });
  const [a] = await games(t.id);

  // GameChanger reschedules a, cancels b, adds c; a game missing from the feed is kept.
  assert.deepEqual(await merge(t.owner, t.id, null, [
    game('a', '2026-12-06T18:00:00Z'), game('b', '2026-12-12T18:00:00Z', { isCancelled: true }), game('c', '2026-12-19T18:00:00Z'),
  ]), { added: 1, updated: 2 });
  const after = await games(t.id);
  assert.equal(after.length, 3);
  assert.equal(after[0].id, a.id, "a rescheduled game keeps its id, so its saved lineup stays");
  assert.equal(after[0].starts_at.toISOString(), '2026-12-06T18:00:00.000Z');
  assert.equal(after[1].is_cancelled, true);

  // An unchanged feed changes nothing.
  assert.deepEqual(await merge(t.owner, t.id, null, [game('c', '2026-12-19T18:00:00Z')]), { added: 0, updated: 0 });
});

test('stores the link and when it synced', async () => {
  const t = await team();
  await merge(t.owner, t.id, URL1, []);
  const { rows } = await db.query('select calendar_subscription_url, calendar_synced_at from public.teams where id = $1', [t.id]);
  assert.equal(rows[0].calendar_subscription_url, URL1);
  assert.ok(rows[0].calendar_synced_at);
});

test('an editor syncs from the stored link but cannot change it; a viewer or stranger cannot sync', async () => {
  const t = await team();
  await merge(t.owner, t.id, URL1, []);
  assert.deepEqual(await merge(t.editor, t.id, null, [game('a', '2026-12-05T18:00:00Z')]), { added: 1, updated: 0 });
  assert.deepEqual(await merge(t.editor, t.id, URL1, []), { added: 0, updated: 0 }, 'resending the same link is fine');
  await assert.rejects(merge(t.editor, t.id, 'https://example.com/other.ics', []), /Only the head coach/);
  await assert.rejects(merge(t.viewer, t.id, null, []), /Team not found/);
  await assert.rejects(merge(await createUser(db), t.id, null, []), /Team not found/);
});

test('unlinking clears the link (owner only) and keeps the games', async () => {
  const t = await team();
  await merge(t.owner, t.id, URL1, [game('a', '2026-12-05T18:00:00Z')]);
  await assert.rejects(asUser(db, t.editor, (d) => d.query('select public.unlink_calendar($1)', [t.id])), /Only the head coach/);
  await asUser(db, t.owner, (d) => d.query('select public.unlink_calendar($1)', [t.id]));
  const { rows } = await db.query('select calendar_subscription_url from public.teams where id = $1', [t.id]);
  assert.equal(rows[0].calendar_subscription_url, null);
  assert.equal((await games(t.id)).length, 1);
});

// ---------------------------------------------------------------------------
// The same game from two importers (replace_duplicate_scheduled_game)
// ---------------------------------------------------------------------------

/** The iPhone's push: an upsert on id, with its own id for the game. */
const iphonePush = (user, teamId, id, uid) => asUser(db, user, (d) => d.query(
  `insert into public.scheduled_games (id, team_id, ical_uid, starts_at, raw_summary) values ($1, $2, $3, '2026-12-05T18:00:00Z', 'vs Owls')
   on conflict (id) do update set starts_at = excluded.starts_at, deleted_at = null`,
  [id, teamId, uid],
));

const idsFor = (teamId, uid) =>
  db.query('select id from public.scheduled_games where team_id = $1 and ical_uid = $2', [teamId, uid]).then((r) => r.rows.map((x) => x.id));

test("an iPhone importing a game the web already added replaces the web's unused copy", async () => {
  const t = await team();
  await merge(t.owner, t.id, URL1, [game('x', '2026-12-05T18:00:00Z')]);
  const phoneId = uuid();
  await iphonePush(t.editor, t.id, phoneId, 'x');
  assert.deepEqual(await idsFor(t.id, 'x'), [phoneId]);
  // Its next push is an ordinary update of its own row.
  await iphonePush(t.editor, t.id, phoneId, 'x');
  assert.deepEqual(await idsFor(t.id, 'x'), [phoneId]);
});

test('a copy with a lineup or an archived game is kept, and the duplicate is refused', async () => {
  const t = await team();
  await merge(t.owner, t.id, URL1, [game('x', '2026-12-05T18:00:00Z'), game('y', '2026-12-12T18:00:00Z')]);
  const [x] = await idsFor(t.id, 'x');
  const [y] = await idsFor(t.id, 'y');
  await asUser(db, t.owner, async (d) => {
    await d.query(`insert into public.lineups (id, team_id, scheduled_game_id) values ($1, $2, $3)`, [uuid(), t.id, x]);
    await d.query(`insert into public.game_logs (id, team_id, game_date, innings_played, scheduled_game_id) values ($1, $2, now(), 6, $3)`,
      [uuid(), t.id, y]);
  });
  await assert.rejects(iphonePush(t.editor, t.id, uuid(), 'x'), (e) => e.code === '23505');
  await assert.rejects(iphonePush(t.editor, t.id, uuid(), 'y'), (e) => e.code === '23505');
  assert.deepEqual(await idsFor(t.id, 'x'), [x]);
  assert.deepEqual(await idsFor(t.id, 'y'), [y]);
});

test("a viewer's push removes nothing", async () => {
  const t = await team();
  await merge(t.owner, t.id, URL1, [game('x', '2026-12-05T18:00:00Z')]);
  const before = await idsFor(t.id, 'x');
  await assert.rejects(iphonePush(t.viewer, t.id, uuid(), 'x'));
  assert.deepEqual(await idsFor(t.id, 'x'), before);
});
