-- account_exists: lets a device whose sign-in has ended tell "the account was
-- deleted" from "the sign-in expired".
--
-- The iPhone app keeps an account's teams when a session merely lapses, so a
-- coach never loses work to one. But after the account is deleted on the web or
-- another device, those teams have to go too, and by then the device has no
-- session to ask with. So anon can call this.
--
-- It says only whether an id exists. Ids are random UUIDs, so accounts can't be
-- found by guessing. Null in, null out: the app removes teams only on a plain
-- false.

create function public.account_exists(p_user uuid) returns boolean
language sql stable strict security definer set search_path = '' as $$
  select exists (select 1 from auth.users where id = p_user);
$$;

revoke execute on function public.account_exists(uuid) from public;
grant execute on function public.account_exists(uuid) to anon, authenticated;
