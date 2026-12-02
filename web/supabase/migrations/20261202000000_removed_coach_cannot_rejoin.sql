-- A coach the head coach removed can't rejoin from the same link.
--
-- Found in the Dec 2026 security review: remove_team_member deleted the
-- member row but left the team's one invite link live, so the removed coach
-- could open the link again and be straight back in, with only a "joined"
-- push to tell the owner.
--
-- Now a removal records which link was live at the time. That link no longer
-- lets that coach in: the preview shows nothing and accept_team_invite returns
-- null, which both apps already show as "this invite doesn't work". Every
-- other coach keeps using the link. Making a NEW link is the owner choosing to
-- let people in afresh, so it clears the team's removals. Leaving a team on your own isn't a removal: you
-- can rejoin.

create table public.team_member_removals (
  team_id    uuid not null references public.teams on delete cascade,
  user_id    uuid not null references auth.users on delete cascade,
  -- The link that was live when they were removed; null when there was none.
  invite_id  uuid references public.team_invites on delete cascade,
  removed_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

alter table public.team_member_removals enable row level security;
revoke all on public.team_member_removals from anon, authenticated;

-- True when this user was removed from this team while this link was live.
create function public.removed_under_invite(p_team uuid, p_user uuid, p_invite uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.team_member_removals r
    where r.team_id = p_team and r.user_id = p_user and r.invite_id = p_invite
  )
$$;

-- Same as 20261124000000 plus the removal record.
create or replace function public.remove_team_member(p_team uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.teams := public.require_owned_team(p_team);
begin
  delete from public.team_members where team_id = t.id and user_id = p_user;
  insert into public.team_member_removals (team_id, user_id, invite_id)
  values (t.id, p_user,
          (select i.id from public.team_invites i where i.team_id = t.id and i.revoked_at is null))
  on conflict (team_id, user_id) do update
    set invite_id = excluded.invite_id, removed_at = now();
end $$;

-- Same as 20261124000000; a new link also clears the team's removals.
create or replace function public.create_team_invite(p_team uuid, p_role text default 'editor') returns text
language plpgsql security definer set search_path = '' as $$
declare
  t     public.teams := public.require_owned_team(p_team);
  token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if p_role not in ('editor','viewer') then
    raise exception 'Unknown role %', p_role using errcode = '22023';
  end if;
  if not public.user_has_pro(t.owner_id) then
    raise exception 'Sharing a team needs Stack the Lineup Pro' using errcode = 'P0001', hint = 'pro_required';
  end if;
  update public.team_invites set revoked_at = now() where team_id = t.id and revoked_at is null;
  insert into public.team_invites (team_id, token, role, created_by) values (t.id, token, p_role, t.owner_id);
  update public.team_members set role = p_role where team_id = t.id;
  delete from public.team_member_removals where team_id = t.id;
  return token;
end $$;

-- Same as 20261124000000; a removed coach sees no team behind the link. Not
-- counted as a failed guess: the token is real.
create or replace function public.team_invite_preview(p_token text)
returns table (team_id uuid, team_name text, color_hex text, owner_name text, role text, is_member boolean)
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := (select auth.uid());
begin
  if u is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if public.invite_attempts_exceeded(u) then
    raise exception 'Too many tries. Wait a few minutes and try again.' using errcode = 'P0001', hint = 'rate_limited';
  end if;
  if exists (select 1 from public.team_invites i
             where i.token = p_token and i.revoked_at is null
               and public.removed_under_invite(i.team_id, u, i.id)) then
    return;
  end if;
  return query
    select t.id, t.name, t.color_hex,
           coalesce(nullif(btrim(t.coach_name), ''), public.coach_display_name(t.owner_id)),
           i.role,
           (t.owner_id = u or exists (select 1 from public.team_members m where m.team_id = t.id and m.user_id = u))
    from public.team_invites i join public.teams t on t.id = i.team_id
    where i.token = p_token and i.revoked_at is null and t.deleted_at is null;
  if not found then
    insert into public.team_invite_attempts (user_id) values (u);
  end if;
end $$;

-- Same as 20261124000000; null for a coach removed while this link was live.
create or replace function public.accept_team_invite(p_token text, p_name text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := (select auth.uid());
  i public.team_invites;
  t public.teams;
begin
  if u is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if public.invite_attempts_exceeded(u) then
    raise exception 'Too many tries. Wait a few minutes and try again.' using errcode = 'P0001', hint = 'rate_limited';
  end if;
  select * into i from public.team_invites where token = p_token and revoked_at is null;
  if found then
    select * into t from public.teams where id = i.team_id and deleted_at is null;
  end if;
  if i.id is null or t.id is null then
    insert into public.team_invite_attempts (user_id) values (u);
    return null;
  end if;
  if t.owner_id = u then
    return t.id;
  end if;
  if public.removed_under_invite(t.id, u, i.id) then
    return null;
  end if;
  insert into public.team_members (team_id, user_id, role, name, invite_id)
  values (t.id, u, i.role,
          coalesce(nullif(btrim(coalesce(p_name, '')), ''), public.coach_display_name(u)),
          i.id)
  on conflict (team_id, user_id) do nothing;
  return t.id;
end $$;

-- Internal helper; the four client functions keep their grants (CREATE OR
-- REPLACE doesn't change them).
revoke execute on function public.removed_under_invite(uuid, uuid, uuid) from public, anon, authenticated;
