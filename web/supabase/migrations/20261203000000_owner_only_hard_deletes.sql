-- Assistant coaches can't permanently delete a team's data, or move it out.
--
-- Found in the Dec 2026 security review. Every child table had one policy for
-- all writes (team_write: can_edit_team), so an editor could hard-delete the
-- team's players, lineups, templates and archived games, which nothing can
-- bring back, and could change a row's team_id to move it into a team of their
-- own. Shared Teams drives Pro, so one careless or angry assistant mustn't be
-- able to wipe a season.
--
-- What the apps actually do (checked in both, Dec 2026):
--   * players, lineups, lineup_templates and game_logs are only ever
--     soft-deleted (deleted_at), on the web and on iPhone. Their hard delete
--     becomes owner-only; editors keep soft-deleting as before.
--   * lineup_cells, template_locks, scheduled_games and pitch_counts are
--     hard-deleted as part of normal editing (save_innings, replace_pitch_counts,
--     a cleared schedule, a removed lock) and are rebuilt by the next edit or
--     sync. They stay as they are.
--   * Nothing ever changes a row's team_id. Now nothing can, owner included:
--     a row belongs to the team it was made in.
-- The owner deleting the whole team still cascades to everything (foreign-key
-- cascades don't go through row-level security).

-- True when the caller owns the team.
create function public.is_team_owner(t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teams where id = t and owner_id = (select auth.uid()))
$$;
revoke execute on function public.is_team_owner(uuid) from public, anon;
grant execute on function public.is_team_owner(uuid) to authenticated;

-- The four tables whose rows are history: split team_write so DELETE is the owner's.
do $$
declare t text;
begin
  foreach t in array array['players', 'lineups', 'lineup_templates', 'game_logs'] loop
    execute format('drop policy team_write on public.%I', t);
    execute format('create policy team_insert on public.%I for insert to authenticated
                      with check (public.can_edit_team(team_id))', t);
    execute format('create policy team_update on public.%I for update to authenticated
                      using (public.can_edit_team(team_id)) with check (public.can_edit_team(team_id))', t);
    execute format('create policy team_delete on public.%I for delete to authenticated
                      using (public.is_team_owner(team_id))', t);
  end loop;
end $$;

-- A row's team never changes, on every table that carries one.
create function public.guard_row_team() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.team_id is distinct from old.team_id then
    raise exception 'A row can''t move to another team' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.guard_row_team() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['players', 'scheduled_games', 'lineup_templates', 'template_locks',
                           'lineups', 'lineup_cells', 'game_logs', 'pitch_counts'] loop
    execute format('create trigger guard_row_team before update of team_id on public.%I
                      for each row execute function public.guard_row_team()', t);
  end loop;
end $$;
