-- Persistent, account-scoped sports network.
-- All writes are exposed through SECURITY DEFINER RPCs with auth.uid() checks.
create table if not exists public.profile_connection_requests (
  id uuid primary key default gen_random_uuid(),
  requester_profile_id uuid not null references public.profiles(id) on delete cascade,
  recipient_profile_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'PENDING' check (status in ('PENDING','ACCEPTED','DECLINED','CANCELLED')),
  introduction_note text not null default '' check (char_length(introduction_note) <= 280),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint profile_connection_not_self check (requester_profile_id <> recipient_profile_id)
);
create unique index if not exists profile_connection_one_pending_pair
on public.profile_connection_requests (
  least(requester_profile_id, recipient_profile_id),
  greatest(requester_profile_id, recipient_profile_id)
) where status = 'PENDING';
create index if not exists profile_connection_recipient_pending
on public.profile_connection_requests(recipient_profile_id, created_at desc) where status = 'PENDING';
create index if not exists profile_connection_requester_pending
on public.profile_connection_requests(requester_profile_id, created_at desc) where status = 'PENDING';

create table if not exists public.profile_follows (
  follower_profile_id uuid not null references public.profiles(id) on delete cascade,
  followed_profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_profile_id, followed_profile_id),
  constraint profile_follow_not_self check (follower_profile_id <> followed_profile_id)
);
create index if not exists profile_follows_followed_idx on public.profile_follows(followed_profile_id, created_at desc);

create table if not exists public.profile_blocks (
  blocker_profile_id uuid not null references public.profiles(id) on delete cascade,
  blocked_profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_profile_id, blocked_profile_id),
  constraint profile_block_not_self check (blocker_profile_id <> blocked_profile_id)
);

create table if not exists public.saved_profiles (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  target_profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (profile_id, target_profile_id),
  constraint saved_profile_not_self check (profile_id <> target_profile_id)
);

create table if not exists public.profile_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_profile_id uuid not null references public.profiles(id) on delete cascade,
  actor_profile_id uuid references public.profiles(id) on delete set null,
  kind text not null check (kind in ('CONNECTION_REQUEST','CONNECTION_ACCEPTED','NEW_FOLLOWER')),
  entity_id uuid,
  message text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists profile_notifications_inbox_idx
on public.profile_notifications(recipient_profile_id, created_at desc);

create or replace view public.coach_directory
with (security_barrier = true)
as
select
  coach.profile_id as id,
  profile.name,
  coach.primary_sport,
  coach.coaching_role,
  profile.city_id as city,
  profile.area,
  profile.bio,
  profile.profile_photo_url,
  coach.verification_status::text as verification_status
from public.coaches coach
join public.profiles profile on profile.id = coach.profile_id
where profile.is_active = true
  and profile.profile_visibility = 'public';

grant select on public.coach_directory to anon, authenticated;

alter table public.profile_connection_requests enable row level security;
alter table public.profile_follows enable row level security;
alter table public.profile_blocks enable row level security;
alter table public.saved_profiles enable row level security;
alter table public.profile_notifications enable row level security;

revoke all on public.profile_connection_requests, public.profile_follows, public.profile_blocks,
  public.saved_profiles, public.profile_notifications from anon, authenticated;
grant select on public.profile_connection_requests, public.profile_follows, public.profile_blocks,
  public.saved_profiles, public.profile_notifications to authenticated;

create policy profile_connection_participant_read on public.profile_connection_requests
for select to authenticated using (
  requester_profile_id = auth.uid() or recipient_profile_id = auth.uid()
);
create policy profile_follow_participant_read on public.profile_follows
for select to authenticated using (
  follower_profile_id = auth.uid() or followed_profile_id = auth.uid()
);
create policy profile_block_owner_read on public.profile_blocks
for select to authenticated using (blocker_profile_id = auth.uid());
create policy saved_profile_owner_read on public.saved_profiles
for select to authenticated using (profile_id = auth.uid());
create policy profile_notification_recipient_read on public.profile_notifications
for select to authenticated using (recipient_profile_id = auth.uid());
create policy profile_notification_recipient_update on public.profile_notifications
for update to authenticated using (recipient_profile_id = auth.uid())
with check (recipient_profile_id = auth.uid());

create or replace function public.profile_network_blocked(a uuid, b uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.profile_blocks
    where (blocker_profile_id = a and blocked_profile_id = b)
       or (blocker_profile_id = b and blocked_profile_id = a)
  );
$$;

create or replace function public.request_profile_connection(
  p_target_profile_id uuid,
  p_introduction_note text default ''
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor uuid := auth.uid();
  existing_id uuid;
  request_id uuid;
  existing_request public.profile_connection_requests%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if actor = p_target_profile_id then raise exception 'You cannot connect with your own profile'; end if;
  if not exists (select 1 from public.profiles where id = actor and is_active) then
    raise exception 'An active account is required';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = p_target_profile_id and is_active and profile_visibility = 'public'
  ) then raise exception 'This profile is not available for connection'; end if;
  if public.profile_network_blocked(actor, p_target_profile_id) then
    raise exception 'This relationship is unavailable';
  end if;
  if exists (
    select 1 from public.profile_connection_requests
    where status = 'ACCEPTED'
      and least(requester_profile_id, recipient_profile_id) = least(actor, p_target_profile_id)
      and greatest(requester_profile_id, recipient_profile_id) = greatest(actor, p_target_profile_id)
  ) then raise exception 'You are already connected'; end if;

  select * into existing_request
  from public.profile_connection_requests
  where status = 'PENDING'
    and least(requester_profile_id, recipient_profile_id) = least(actor, p_target_profile_id)
    and greatest(requester_profile_id, recipient_profile_id) = greatest(actor, p_target_profile_id)
  for update;

  if found then
    if existing_request.requester_profile_id = p_target_profile_id then
      update public.profile_connection_requests
      set status = 'ACCEPTED', responded_at = now(), updated_at = now()
      where id = existing_request.id;
      insert into public.profile_notifications(recipient_profile_id, actor_profile_id, kind, entity_id, message)
      values (p_target_profile_id, actor, 'CONNECTION_ACCEPTED', existing_request.id, 'Your connection request was accepted');
      return existing_request.id;
    end if;
    raise exception 'A connection request is already pending';
  end if;

  insert into public.profile_connection_requests(requester_profile_id, recipient_profile_id, introduction_note)
  values (actor, p_target_profile_id, left(coalesce(p_introduction_note, ''), 280))
  returning id into request_id;
  insert into public.profile_notifications(recipient_profile_id, actor_profile_id, kind, entity_id, message)
  values (p_target_profile_id, actor, 'CONNECTION_REQUEST', request_id, 'You have a new connection request');
  return request_id;
end;
$$;

create or replace function public.respond_profile_connection(p_request_id uuid, p_decision text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor uuid := auth.uid();
  req public.profile_connection_requests%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.profiles where id = actor and is_active) then
    raise exception 'An active account is required';
  end if;
  if p_decision not in ('ACCEPTED','DECLINED') then raise exception 'Invalid decision'; end if;
  select * into req from public.profile_connection_requests where id = p_request_id for update;
  if not found or req.recipient_profile_id <> actor or req.status <> 'PENDING' then
    raise exception 'This request is no longer available';
  end if;
  if public.profile_network_blocked(req.requester_profile_id, actor) then
    raise exception 'This relationship is unavailable';
  end if;
  update public.profile_connection_requests
  set status = p_decision, responded_at = now(), updated_at = now()
  where id = p_request_id;
  if p_decision = 'ACCEPTED' then
    insert into public.profile_notifications(recipient_profile_id, actor_profile_id, kind, entity_id, message)
    values (req.requester_profile_id, actor, 'CONNECTION_ACCEPTED', req.id, 'Your connection request was accepted');
  end if;
end;
$$;

create or replace function public.cancel_profile_connection(p_request_id uuid)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_active) then
    raise exception 'An active account is required';
  end if;
  update public.profile_connection_requests
  set status = 'CANCELLED', responded_at = now(), updated_at = now()
  where id = p_request_id and requester_profile_id = auth.uid() and status = 'PENDING';
  if not found then raise exception 'This request can no longer be cancelled'; end if;
end;
$$;

create or replace function public.remove_profile_connection(p_other_profile_id uuid)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_active) then
    raise exception 'An active account is required';
  end if;
  delete from public.profile_connection_requests
  where status = 'ACCEPTED'
    and least(requester_profile_id, recipient_profile_id) = least(auth.uid(), p_other_profile_id)
    and greatest(requester_profile_id, recipient_profile_id) = greatest(auth.uid(), p_other_profile_id);
end;
$$;

create or replace function public.set_profile_follow(p_target_profile_id uuid, p_follow boolean)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.profiles where id = actor and is_active) then
    raise exception 'An active account is required';
  end if;
  if actor = p_target_profile_id then raise exception 'You cannot follow your own profile'; end if;
  if public.profile_network_blocked(actor, p_target_profile_id) then raise exception 'This relationship is unavailable'; end if;
  if p_follow then
    if not exists (select 1 from public.profiles where id = p_target_profile_id and is_active and profile_visibility = 'public') then
      raise exception 'This profile is not available to follow';
    end if;
    insert into public.profile_follows(follower_profile_id, followed_profile_id)
    values (actor, p_target_profile_id) on conflict do nothing;
    if found then
      insert into public.profile_notifications(recipient_profile_id, actor_profile_id, kind, message)
      values (p_target_profile_id, actor, 'NEW_FOLLOWER', 'You have a new follower');
    end if;
  else
    delete from public.profile_follows where follower_profile_id = actor and followed_profile_id = p_target_profile_id;
  end if;
end;
$$;

create or replace function public.set_saved_profile(p_target_profile_id uuid, p_saved boolean)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_active) then
    raise exception 'An active account is required';
  end if;
  if auth.uid() = p_target_profile_id then raise exception 'You cannot save your own profile'; end if;
  if public.profile_network_blocked(auth.uid(), p_target_profile_id) then raise exception 'This relationship is unavailable'; end if;
  if p_saved then
    if not exists (select 1 from public.profiles where id = p_target_profile_id and is_active and profile_visibility = 'public') then
      raise exception 'This profile is not available to save';
    end if;
    insert into public.saved_profiles(profile_id, target_profile_id)
    values (auth.uid(), p_target_profile_id) on conflict do nothing;
  else
    delete from public.saved_profiles where profile_id = auth.uid() and target_profile_id = p_target_profile_id;
  end if;
end;
$$;

create or replace function public.set_profile_block(p_target_profile_id uuid, p_blocked boolean)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.profiles where id = actor and is_active) then
    raise exception 'An active account is required';
  end if;
  if actor = p_target_profile_id then raise exception 'You cannot block your own profile'; end if;
  if p_blocked then
    insert into public.profile_blocks(blocker_profile_id, blocked_profile_id)
    values (actor, p_target_profile_id) on conflict do nothing;
    delete from public.profile_follows
    where (follower_profile_id = actor and followed_profile_id = p_target_profile_id)
       or (follower_profile_id = p_target_profile_id and followed_profile_id = actor);
    delete from public.saved_profiles
    where (profile_id = actor and target_profile_id = p_target_profile_id)
       or (profile_id = p_target_profile_id and target_profile_id = actor);
    update public.profile_connection_requests
    set status = 'CANCELLED', responded_at = now(), updated_at = now()
    where status = 'PENDING'
      and least(requester_profile_id, recipient_profile_id) = least(actor, p_target_profile_id)
      and greatest(requester_profile_id, recipient_profile_id) = greatest(actor, p_target_profile_id);
    delete from public.profile_connection_requests
    where status = 'ACCEPTED'
      and least(requester_profile_id, recipient_profile_id) = least(actor, p_target_profile_id)
      and greatest(requester_profile_id, recipient_profile_id) = greatest(actor, p_target_profile_id);
  else
    delete from public.profile_blocks where blocker_profile_id = actor and blocked_profile_id = p_target_profile_id;
  end if;
end;
$$;

create or replace function public.mark_profile_notification_read(p_notification_id uuid)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $network$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_active) then
    raise exception 'An active account is required';
  end if;
  update public.profile_notifications
  set read_at = coalesce(read_at, now())
  where id = p_notification_id and recipient_profile_id = auth.uid();
  if not found then raise exception 'Notification not found'; end if;
end;
$network$;

create or replace function public.mark_all_profile_notifications_read()
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $network$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_active) then
    raise exception 'An active account is required';
  end if;
  update public.profile_notifications
  set read_at = now()
  where recipient_profile_id = auth.uid() and read_at is null;
end;
$network$;

revoke all on function public.profile_network_blocked(uuid,uuid) from public, anon, authenticated;
revoke all on function public.request_profile_connection(uuid,text) from public, anon;
revoke all on function public.respond_profile_connection(uuid,text) from public, anon;
revoke all on function public.cancel_profile_connection(uuid) from public, anon;
revoke all on function public.remove_profile_connection(uuid) from public, anon;
revoke all on function public.set_profile_follow(uuid,boolean) from public, anon;
revoke all on function public.set_saved_profile(uuid,boolean) from public, anon;
revoke all on function public.set_profile_block(uuid,boolean) from public, anon;
revoke all on function public.mark_profile_notification_read(uuid) from public, anon;
revoke all on function public.mark_all_profile_notifications_read() from public, anon;
grant execute on function public.request_profile_connection(uuid,text) to authenticated;
grant execute on function public.respond_profile_connection(uuid,text) to authenticated;
grant execute on function public.cancel_profile_connection(uuid) to authenticated;
grant execute on function public.remove_profile_connection(uuid) to authenticated;
grant execute on function public.set_profile_follow(uuid,boolean) to authenticated;
grant execute on function public.set_saved_profile(uuid,boolean) to authenticated;
grant execute on function public.set_profile_block(uuid,boolean) to authenticated;
grant execute on function public.mark_profile_notification_read(uuid) to authenticated;
grant execute on function public.mark_all_profile_notifications_read() to authenticated;

notify pgrst, 'reload schema';
