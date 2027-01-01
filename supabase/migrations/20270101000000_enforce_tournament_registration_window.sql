create or replace function private.enforce_tournament_registration_window()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  event_payload jsonb;
  event_start_date date;
  event_end_date date;
  registration_deadline date;
  today_in_india date := timezone('Asia/Kolkata', now())::date;
begin
  select payload into event_payload
  from public.tournament_domain
  where id = new.tournament_id
  for update;

  if not found then
    raise exception 'Tournament not found';
  end if;
  if event_payload ->> 'status' is distinct from 'REGISTRATION_OPEN' then
    raise exception 'Registration is not open';
  end if;

  event_start_date := nullif(btrim(event_payload ->> 'startDate'), '')::date;
  event_end_date := nullif(btrim(event_payload ->> 'endDate'), '')::date;
  registration_deadline := nullif(btrim(event_payload ->> 'registrationDeadline'), '')::date;

  if event_end_date is not null and event_end_date < today_in_india then
    raise exception 'Tournament has ended';
  end if;
  if event_start_date is not null and event_start_date <= today_in_india then
    raise exception 'Tournament has already started';
  end if;
  if registration_deadline is not null and registration_deadline < today_in_india then
    raise exception 'Registration deadline has passed';
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_tournament_registration_window() from public, anon, authenticated;

drop trigger if exists tournament_registration_window on public.tournament_registrations;
create trigger tournament_registration_window
before insert on public.tournament_registrations
for each row execute function private.enforce_tournament_registration_window();
