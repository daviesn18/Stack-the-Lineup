-- Two things the two-phone test of 4.0 turned up (2026-12-29).
--
-- 1. Editors finalize. A head coach who is away needs an assistant to handle
--    the whole game, so "Only the owner finalizes" (Merge 4, decision 4) is
--    dropped: anyone who can edit the team can finalize. Viewers still can't,
--    because row-level security refuses every write of theirs.
-- 2. save_cells changes only the positions a coach changed. save_innings
--    replaces the whole inning, so two coaches working on the same inning
--    could erase each other.
--
-- Must be live before the app and web versions that use it. Older versions
-- keep working: save_innings stays, and they still hide Finalize themselves.

-- ----------------------------------------------------------------------------
-- 1. Finalizing
-- ----------------------------------------------------------------------------
-- What the guard still does for a coach who isn't the owner:
--   * a lineup that's ALREADY finalized may be sent again (the iOS sync upserts
--     whole rows), and keeps who finalized it and when;
--   * a finalize with no name gets the name they joined with. Otherwise the
--     notification would fall back to the head coach's name.

create or replace function public.guard_lineup_finalize() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  u     uuid := (select auth.uid());
  owner uuid;
  cur   public.lineups;
begin
  if new.status <> 'finalized' or u is null then
    return new;
  end if;
  select owner_id into owner from public.teams where id = new.team_id;
  if owner is not distinct from u then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    cur := old;
  else
    select * into cur from public.lineups where id = new.id;
  end if;
  if cur.id is not null and cur.status = 'finalized' then
    new.last_finalized_by := cur.last_finalized_by;
    new.last_finalized_at := cur.last_finalized_at;
    return new;
  end if;
  if nullif(btrim(new.last_finalized_by), '') is null then
    new.last_finalized_by := coalesce(
      (select nullif(btrim(m.name), '') from public.team_members m where m.team_id = new.team_id and m.user_id = u),
      'An assistant coach');
  end if;
  return new;
end $$;

-- ----------------------------------------------------------------------------
-- 2. save_cells: change some players' positions, leaving everyone else's.
--   p_changes = {"0": {"<player uuid>": "SS", "<player uuid>": null}, "3": {...}}
--   null takes the player out of that inning.
-- A fielding position has one player, so whoever held it gives it up, unless
-- the same change moves them somewhere else. The row lock makes two coaches
-- saving at once take turns.
-- ----------------------------------------------------------------------------

create function public.save_cells(p_lineup_id uuid, p_changes jsonb)
returns void
language plpgsql set search_path = '' as $$
declare
  l public.lineups := public.require_editable_lineup(p_lineup_id);
  k text;
  v jsonb;
begin
  if jsonb_typeof(p_changes) is distinct from 'object' then
    raise exception 'changes must be an object keyed by inning index' using errcode = '22023';
  end if;
  select * into l from public.lineups where id = l.id for update;

  for k, v in select key, value from jsonb_each(p_changes) loop
    if k !~ '^[0-9]+$' or k::int >= l.inning_count then
      raise exception 'Inning % is outside this lineup (% innings)', k, l.inning_count
        using errcode = '22023';
    end if;
    if jsonb_typeof(v) is distinct from 'object' then
      raise exception 'Inning % must be an object of player id to position', k using errcode = '22023';
    end if;

    delete from public.lineup_cells c
    where c.lineup_id = l.id and c.inning = k::smallint
      and (c.player_id in (select e.key::uuid from jsonb_each_text(v) e)
           or (c.position::text not in ('Bench', 'ABS')
               and c.position::text in (select e.value from jsonb_each_text(v) e where e.value is not null)));
    insert into public.lineup_cells (lineup_id, team_id, inning, player_id, position)
    select l.id, l.team_id, k::smallint, e.key::uuid, e.value
    from jsonb_each_text(v) e where e.value is not null;
  end loop;

  perform public.revert_to_draft(l.id);
end $$;

revoke execute on function public.save_cells(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_cells(uuid, jsonb) to authenticated;
