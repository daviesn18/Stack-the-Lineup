-- Whether a coach picked the lineup's game date.
--
-- Every lineup row gets a game_date when it's created (default now()), so a
-- team that never had a game set up shows the day it was made, days later, as
-- "Next game · 6 days ago". A date nobody picked should read as today; one a
-- coach picked, even in the past, stays as it is.
--
-- The web app reads this flag and shows an unpicked past date as today
-- without writing it back. Silently rewriting the stored date is what iOS's
-- draft-date reset did, and on a shared team that undid the head coach's
-- finalize from an assistant's phone (Merge 5, 2026-11-24).

alter table public.lineups add column game_date_chosen boolean not null default false;

-- Any real change to game_date is a coach picking it: the web's game details
-- and New game dialogs, opening a scheduled game, and the iPhone app, which
-- doesn't know this column exists. Changes under a second are ignored: iOS
-- rounds dates to milliseconds and re-upserts unchanged lineups on sync, while
-- now() defaults carry microseconds. A row inserted for a scheduled game takes
-- the schedule's date. The trigger only ever sets the flag, never clears it.
create function public.mark_game_date_chosen() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.scheduled_game_id is not null then
      new.game_date_chosen := true;
    end if;
  elsif abs(extract(epoch from new.game_date - old.game_date)) >= 1 then
    new.game_date_chosen := true;
  end if;
  return new;
end $$;

create trigger mark_game_date_chosen before insert or update on public.lineups
  for each row execute function public.mark_game_date_chosen();

revoke execute on function public.mark_game_date_chosen() from public, anon, authenticated;

-- Backfill. When in doubt a date counts as chosen, which keeps today's
-- behavior. Only a draft with no game, no opponent, and a date still equal to
-- when the row was created (the column default, or a new web team's first
-- lineup) is treated as never picked. The stamp trigger is off so updated_at
-- doesn't move on every lineup and send each one back down to every device.
alter table public.lineups disable trigger stamp;
update public.lineups set game_date_chosen = true
where scheduled_game_id is not null
   or opponent <> ''
   or status = 'finalized'
   or abs(extract(epoch from game_date - created_at)) >= 60;
alter table public.lineups enable trigger stamp;
