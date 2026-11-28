// lineups.game_date_chosen: whether a coach picked the game date
// (20261128000000_lineup_game_date_chosen.sql). Run with `npm run test:db`.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';

import { asUser, createUser, freshDb, uuid } from './harness.mjs';

let db, coach, team;
before(async () => {
  db = await freshDb();
  coach = await createUser(db);
  team = uuid();
  await asUser(db, coach, (d) => d.query(`insert into public.teams (id, name) values ($1, 'Tigers')`, [team]));
});
after(async () => {
  await db.close();
});

const chosen = (d, id) =>
  d.query(`select game_date_chosen from public.lineups where id = $1`, [id]).then((r) => r.rows[0].game_date_chosen);

async function newLineup(d, extra = '') {
  const id = uuid();
  await d.query(`insert into public.lineups (id, team_id) values ($1, $2)${extra}`, [id, team]);
  return id;
}

test("a new lineup's default date isn't a picked one", async () => {
  await asUser(db, coach, async (d) => {
    assert.equal(await chosen(d, await newLineup(d)), false);
  });
});

test('changing the date marks it picked, and other edits leave it alone', async () => {
  await asUser(db, coach, async (d) => {
    const id = await newLineup(d);
    await d.query(`update public.lineups set opponent = 'Eagles', batting_order = '{}' where id = $1`, [id]);
    assert.equal(await chosen(d, id), false);
    await d.query(`update public.lineups set game_date = '2026-11-20T17:00:00Z' where id = $1`, [id]);
    assert.equal(await chosen(d, id), true);
  });
});

test("iOS re-sending the date rounded to milliseconds isn't a pick", async () => {
  await asUser(db, coach, async (d) => {
    const id = uuid();
    await d.query(`insert into public.lineups (id, team_id, game_date) values ($1, $2, '2026-11-22T23:55:12.345678Z')`, [id, team]);
    // The iOS sync upserts every lineup, unchanged ones included.
    await d.query(
      `insert into public.lineups (id, team_id, game_date) values ($1, $2, '2026-11-22T23:55:12.346Z')
       on conflict (id) do update set game_date = excluded.game_date`,
      [id, team],
    );
    assert.equal(await chosen(d, id), false);
  });
});

test("a lineup made for a scheduled game takes the schedule's date as picked", async () => {
  await asUser(db, coach, async (d) => {
    const game = uuid();
    await d.query(
      `insert into public.scheduled_games (id, team_id, ical_uid, starts_at) values ($1, $2, 'uid-1', '2026-12-05T18:00:00Z')`,
      [game, team],
    );
    const id = uuid();
    await d.query(
      `insert into public.lineups (id, team_id, scheduled_game_id, game_date) values ($1, $2, $3, '2026-12-05T18:00:00Z')`,
      [id, team, game],
    );
    assert.equal(await chosen(d, id), true);
  });
});

test('a picked date stays picked', async () => {
  await asUser(db, coach, async (d) => {
    const id = await newLineup(d);
    await d.query(`update public.lineups set game_date_chosen = true where id = $1`, [id]);
    await d.query(`update public.lineups set opponent = 'Owls' where id = $1`, [id]);
    assert.equal(await chosen(d, id), true);
  });
});
