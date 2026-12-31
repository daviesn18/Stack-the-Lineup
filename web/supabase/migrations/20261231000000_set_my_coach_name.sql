-- A coach who joined a team can change the name the other coaches see
-- (two-device test of 4.0 build 53, 2026-12-31).
--
-- accept_team_invite copies a name once, often a device name like "iPad", and
-- team_members has no write grants, so nothing could correct it. This changes
-- the caller's own row and nothing else: not their role, and not anyone
-- else's name. A View only coach may use it too. The head coach's name is the
-- team's coach_name, which they already edit.
--
-- Lineups already finalized keep the name they were finalized with.
-- Must be live before the app version that calls it.

create function public.set_my_coach_name(p_team uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := (select auth.uid());
  n text := btrim(coalesce(p_name, ''));
begin
  if u is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if n = '' or char_length(n) > 60 then
    raise exception 'A name needs 1 to 60 characters' using errcode = '22023', hint = 'bad_name';
  end if;
  update public.team_members set name = n where team_id = p_team and user_id = u;
  if not found then
    raise exception 'Not a coach on this team' using errcode = 'P0002', hint = 'not_a_coach';
  end if;
end $$;

revoke execute on function public.set_my_coach_name(uuid, text) from public, anon, authenticated;
grant execute on function public.set_my_coach_name(uuid, text) to authenticated;
