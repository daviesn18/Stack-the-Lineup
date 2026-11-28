-- GameChanger calendar sync (the web's "Sync calendar"; iOS ScheduleImportView).
--
-- The schedule-sync Edge Function fetches the team's calendar link, parses it,
-- and hands the games to merge_scheduled_games, which applies iOS's
-- mergeScheduledGames rule in one transaction: games are matched on their
-- calendar UID, a new UID is added, a changed one is updated in place (its id,
-- and so its saved lineup, stays), and nothing already imported is deleted. A
-- cancelled game stays, marked cancelled.

-- When the team's calendar was last pulled, so the web can re-sync a stale
-- schedule when a coach opens the team (GameChanger refreshes its feed every
-- few hours). Stamped per team, not per game, so an unchanged schedule doesn't
-- rewrite every game row.
alter table public.teams add column calendar_synced_at timestamptz;

-- Two devices importing the same feed. scheduled_games allows one row per
-- (team_id, ical_uid), and each importer picks its own ids. If the web syncs
-- first and an iPhone imports the same GameChanger feed before it has pulled
-- those rows, the iPhone's upsert (on id) hits the unique index, the push is
-- rejected, and that team's iPhone sync stops sending every change, lineups
-- included. So an incoming row replaces another row for the same game, as
-- long as nothing points at that row yet: no lineup (whose scheduled_game_id
-- would be cleared) and no archived game. A row with a lineup or archived game
-- is left alone and the insert fails as before.
--
-- An upsert fires BEFORE INSERT even when it becomes an update; then there's
-- no other row for the UID and nothing is removed. It runs as the caller, so
-- the delete goes through the same edit policy as the insert.
create function public.replace_duplicate_scheduled_game() returns trigger
language plpgsql set search_path = '' as $$
begin
  delete from public.scheduled_games s
  where s.team_id = new.team_id and s.ical_uid = new.ical_uid and s.id <> new.id
    and not exists (select 1 from public.lineups l where l.scheduled_game_id = s.id)
    and not exists (select 1 from public.game_logs g where g.scheduled_game_id = s.id);
  return new;
end $$;

create trigger replace_duplicate before insert on public.scheduled_games
  for each row execute function public.replace_duplicate_scheduled_game();

revoke execute on function public.replace_duplicate_scheduled_game() from public, anon, authenticated;

-- p_games: [{"uid", "startsAt", "opponent", "location", "rawSummary", "isCancelled"}].
-- p_url: the link to store, or null to sync from the stored one. Only the
-- owner changes a team's settings, so a new link needs the owner; any coach
-- who can edit can sync from the link already stored.
create function public.merge_scheduled_games(p_team_id uuid, p_url text, p_games jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t       public.teams;
  added   int := 0;
  updated int := 0;
begin
  select * into t from public.teams where id = p_team_id and deleted_at is null;
  if not found or not public.can_edit_team(t.id) then
    raise exception 'Team not found' using errcode = '42501';
  end if;
  if p_url is not null and p_url is distinct from t.calendar_subscription_url
     and t.owner_id is distinct from (select auth.uid()) then
    raise exception 'Only the head coach can change the calendar link' using errcode = '42501', hint = 'owner_only';
  end if;

  with incoming as (
    select g->>'uid' as uid, (g->>'startsAt')::timestamptz as starts_at,
           nullif(g->>'opponent', '') as opponent, nullif(g->>'location', '') as location,
           coalesce(g->>'rawSummary', '') as raw_summary, coalesce((g->>'isCancelled')::boolean, false) as is_cancelled
    from jsonb_array_elements(coalesce(p_games, '[]')) g
    where coalesce(g->>'uid', '') <> ''
  ),
  changed as (
    update public.scheduled_games s set
      starts_at = i.starts_at, opponent = i.opponent, location = i.location,
      raw_summary = i.raw_summary, is_cancelled = i.is_cancelled, last_synced_at = now(),
      deleted_at = null
    from incoming i
    where s.team_id = t.id and s.ical_uid = i.uid
      and (s.starts_at, s.opponent, s.location, s.is_cancelled, s.deleted_at is null)
          is distinct from (i.starts_at, i.opponent, i.location, i.is_cancelled, true)
    returning s.id
  )
  select count(*) into updated from changed;

  with incoming as (
    select distinct on (g->>'uid') g->>'uid' as uid, (g->>'startsAt')::timestamptz as starts_at,
           nullif(g->>'opponent', '') as opponent, nullif(g->>'location', '') as location,
           coalesce(g->>'rawSummary', '') as raw_summary, coalesce((g->>'isCancelled')::boolean, false) as is_cancelled
    from jsonb_array_elements(coalesce(p_games, '[]')) g
    where coalesce(g->>'uid', '') <> ''
  ),
  fresh as (
    insert into public.scheduled_games
      (id, team_id, ical_uid, starts_at, opponent, location, raw_summary, is_cancelled, last_synced_at)
    select gen_random_uuid(), t.id, i.uid, i.starts_at, i.opponent, i.location, i.raw_summary, i.is_cancelled, now()
    from incoming i
    where not exists (select 1 from public.scheduled_games s where s.team_id = t.id and s.ical_uid = i.uid)
    returning id
  )
  select count(*) into added from fresh;

  update public.teams set
    calendar_subscription_url = coalesce(p_url, calendar_subscription_url),
    calendar_synced_at = now()
  where id = t.id;

  return jsonb_build_object('added', added, 'updated', updated);
end $$;

-- Owner only: stop syncing. The imported games and their lineups stay.
create function public.unlink_calendar(p_team_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.teams set calendar_subscription_url = null, calendar_synced_at = null
  where id = p_team_id and owner_id = (select auth.uid()) and deleted_at is null;
  if not found then
    raise exception 'Only the head coach can change the calendar link' using errcode = '42501', hint = 'owner_only';
  end if;
end $$;

revoke execute on function public.merge_scheduled_games(uuid, text, jsonb), public.unlink_calendar(uuid)
  from public, anon;
grant execute on function public.merge_scheduled_games(uuid, text, jsonb), public.unlink_calendar(uuid)
  to authenticated;
