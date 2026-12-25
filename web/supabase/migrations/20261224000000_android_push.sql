-- Notifications for shared teams on Android (design: docs/merge5-push-design.md).
--
-- Android's tokens come from Firebase: longer than the iPhone's, with capitals
-- that matter, so they're kept exactly as given. send_push now includes them,
-- marked with their platform. A push Worker from before Android support skips
-- them (they aren't hex), so this and the Worker can go out in either order.
--
-- Replacing a function keeps its execute rights: coaches may still call only
-- the two token functions.

create or replace function public.register_device_token(p_token text, p_platform text, p_apns_env text, p_app_version text default '')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := (select auth.uid());
  t text := btrim(coalesce(p_token, ''));
begin
  if u is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_platform is distinct from 'android' then
    t := lower(t);
  end if;
  -- (A pattern can't count past 255, so Android's length is checked apart.)
  if t !~ (case when p_platform = 'android' then '^[A-Za-z0-9_:-]+$' else '^[0-9a-f]{32,255}$' end)
     or (p_platform = 'android' and length(t) not between 64 and 1024) then
    raise exception 'Not a device token' using errcode = '22023';
  end if;
  insert into public.device_tokens (token, user_id, platform, apns_env, app_version, updated_at)
  values (t, u, p_platform, p_apns_env, left(coalesce(p_app_version, ''), 40), now())
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, apns_env = excluded.apns_env,
        app_version = excluded.app_version, updated_at = now();
  delete from public.device_tokens where updated_at < now() - interval '60 days';
end $$;

create or replace function public.unregister_device_token(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t text := btrim(coalesce(p_token, ''));
begin
  delete from public.device_tokens
  where user_id = (select auth.uid())
    and token = case when platform = 'android' then t else lower(t) end;
end $$;

create or replace function public.send_push(p_users uuid[], p_event text, p_team uuid, p_metadata jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  url    text;
  secret text;
  tokens jsonb;
begin
  select decrypted_secret into url    from vault.decrypted_secrets where name = 'push_worker_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_worker_secret';
  if url is null or secret is null then
    return;
  end if;
  select coalesce(jsonb_agg(
      jsonb_build_object('token', d.token, 'env', d.apns_env)
      || case when d.platform = 'android' then jsonb_build_object('platform', 'android') else '{}'::jsonb end
    ), '[]'::jsonb)
    into tokens
  from public.device_tokens d
  where d.user_id = any(p_users);
  if jsonb_array_length(tokens) = 0 then
    return;
  end if;
  perform net.http_post(
    url := rtrim(url, '/') || '/v2/send',
    body := jsonb_build_object(
      'eventType', p_event,
      'teamID', upper(p_team::text),
      'metadata', p_metadata,
      'tokens', tokens),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    timeout_milliseconds := 5000);
exception when others then
  raise warning 'send_push(%) failed: %', p_event, sqlerrm;
end $$;
