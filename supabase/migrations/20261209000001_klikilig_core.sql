-- Klikilig core schema
-- Rooms, membership, invitations, capture coordination, consent, blocks/reports,
-- and Realtime authorization. All writes go through narrow SECURITY DEFINER
-- functions that derive identity from auth.uid(); tables expose read-only RLS.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Configuration (server-controlled flags; no client write access)
-- ---------------------------------------------------------------------------
create table public.app_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.app_config (key, value) values ('adult_private_enabled', 'false'::jsonb);
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 40))
  on conflict (id) do nothing;
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Rooms and membership
-- ---------------------------------------------------------------------------
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'Our photo date' check (char_length(title) between 1 and 60),
  mode text not null default 'standard' check (mode in ('standard', 'adult')),
  status text not null default 'active' check (status in ('active', 'ended')),
  layout text not null default 'strip3' check (layout in ('strip3', 'strip4', 'polaroid', 'square')),
  countdown_seconds int not null default 3 check (countdown_seconds in (3, 5, 10)),
  target_shots int not null default 3 check (target_shots between 1 and 4),
  match_filters boolean not null default true,
  shared_filter_id text not null default 'original' check (char_length(shared_filter_id) <= 32),
  shared_strength int not null default 100 check (shared_strength between 0 and 100),
  effects jsonb not null default '{}'::jsonb check (pg_column_size(effects) < 4096),
  revision int not null default 0,
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  ended_at timestamptz,
  unique (host_id, idempotency_key)
);
create index rooms_host_idx on public.rooms (host_id);
create index rooms_expires_idx on public.rooms (expires_at) where status = 'active';
alter table public.rooms enable row level security;

create table public.room_members (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  seat text not null check (seat in ('host', 'guest')),
  ready boolean not null default false,
  filter_id text not null default 'original' check (char_length(filter_id) <= 32),
  strength int not null default 100 check (strength between 0 and 100),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id),
  unique (room_id, seat)
);
create index room_members_user_idx on public.room_members (user_id);
alter table public.room_members enable row level security;

-- Membership check used by RLS and Realtime. SECURITY DEFINER avoids RLS recursion.
create or replace function public.is_room_member(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.room_members m
    where m.room_id = p_room and m.user_id = auth.uid()
  );
$$;
revoke all on function public.is_room_member(uuid) from public, anon;
grant execute on function public.is_room_member(uuid) to authenticated;

create policy rooms_select_members on public.rooms
  for select to authenticated using (public.is_room_member(id));
create policy members_select_same_room on public.room_members
  for select to authenticated using (public.is_room_member(room_id));
create policy profiles_select_self_or_partner on public.profiles
  for select to authenticated using (
    id = auth.uid() or exists (
      select 1 from public.room_members a
      join public.room_members b on a.room_id = b.room_id
      where a.user_id = auth.uid() and b.user_id = profiles.id
    )
  );

grant select on public.rooms, public.room_members, public.profiles to authenticated;
revoke insert, update, delete on public.rooms, public.room_members from anon, authenticated;
revoke all on public.rooms, public.room_members, public.profiles from anon;
grant update (display_name, updated_at) on public.profiles to authenticated;
create policy profiles_update_self on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- ---------------------------------------------------------------------------
-- Invitations: only a SHA-256 digest of the opaque secret is stored.
-- ---------------------------------------------------------------------------
create table public.room_invites (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  token_digest bytea not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  consumed_at timestamptz,
  consumed_by uuid references auth.users (id) on delete set null
);
-- At most one live (unrevoked, unconsumed) guest invitation per room.
create unique index room_invites_one_active on public.room_invites (room_id)
  where revoked_at is null and consumed_at is null;
alter table public.room_invites enable row level security;
revoke all on public.room_invites from anon, authenticated;  -- digests never readable

-- ---------------------------------------------------------------------------
-- Capture rounds
-- ---------------------------------------------------------------------------
create table public.capture_rounds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  shot_index int not null check (shot_index between 0 and 3),
  attempt int not null check (attempt >= 1),
  scheduled_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'failed', 'cancelled')),
  frozen jsonb not null,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (room_id, shot_index, attempt)
);
-- At most one active countdown per room (protects against duplicate Start).
create unique index capture_rounds_one_active on public.capture_rounds (room_id) where status = 'scheduled';
alter table public.capture_rounds enable row level security;
create policy rounds_select_members on public.capture_rounds
  for select to authenticated using (public.is_room_member(room_id));
grant select on public.capture_rounds to authenticated;
revoke insert, update, delete on public.capture_rounds from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Adult private: eligibility and consent (separate from editable profiles)
-- ---------------------------------------------------------------------------
create table public.age_eligibility (
  user_id uuid primary key references auth.users (id) on delete cascade,
  provider text not null check (char_length(provider) <= 40),
  verified_at timestamptz not null,
  expires_at timestamptz not null
);
alter table public.age_eligibility enable row level security;
create policy eligibility_select_self on public.age_eligibility
  for select to authenticated using (user_id = auth.uid());
grant select on public.age_eligibility to authenticated;
revoke insert, update, delete on public.age_eligibility from anon, authenticated;
-- Written only by the server (service role) after a provider result.

create table public.consents (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  purpose text not null check (purpose in ('admission', 'live_media', 'capture', 'export')),
  -- scope: capture -> "shot:attempt"; export -> revision number; live_media -> connection epoch
  scope text not null default '' check (char_length(scope) <= 40),
  granted_at timestamptz not null default now(),
  withdrawn_at timestamptz
);
create index consents_room_idx on public.consents (room_id, purpose, scope);
alter table public.consents enable row level security;
create policy consents_select_members on public.consents
  for select to authenticated using (public.is_room_member(room_id));
grant select on public.consents to authenticated;
revoke insert, update, delete on public.consents from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Blocks and reports
-- ---------------------------------------------------------------------------
create table public.blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.blocks enable row level security;
create policy blocks_select_own on public.blocks for select to authenticated using (blocker_id = auth.uid());
grant select on public.blocks to authenticated;
revoke insert, update, delete on public.blocks from anon, authenticated;

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reported_id uuid not null references auth.users (id) on delete cascade,
  room_id uuid references public.rooms (id) on delete set null,
  reason text not null check (char_length(reason) <= 500),
  created_at timestamptz not null default now()
);
alter table public.reports enable row level security;
create policy reports_select_own on public.reports for select to authenticated using (reporter_id = auth.uid());
grant select on public.reports to authenticated;
revoke insert, update, delete on public.reports from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.server_now()
returns timestamptz language sql stable as $$ select now(); $$;
grant execute on function public.server_now() to anon, authenticated;

create or replace function public._new_invite_token()
returns text language sql volatile set search_path = '' as $$
  select translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
$$;
revoke all on function public._new_invite_token() from public, anon, authenticated;

create or replace function public._digest(p_token text)
returns bytea language sql immutable set search_path = '' as $$
  select extensions.digest(convert_to(p_token, 'UTF8'), 'sha256');
$$;
revoke all on function public._digest(text) from public, anon, authenticated;

create or replace function public._is_adult_eligible(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.age_eligibility e
    where e.user_id = p_user and e.expires_at > now()
  );
$$;
revoke all on function public._is_adult_eligible(uuid) from public, anon, authenticated;

create or replace function public._adult_enabled()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select value = 'true'::jsonb from public.app_config where key = 'adult_private_enabled'), false);
$$;
revoke all on function public._adult_enabled() from public, anon, authenticated;

-- Locks and returns the room for a member; raises on any authorization problem.
create or replace function public._require_member(p_room uuid, p_lock boolean default false)
returns public.room_members language plpgsql security definer set search_path = '' as $$
declare
  v_member public.room_members;
  v_room public.rooms;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if p_lock then
    select * into v_room from public.rooms where id = p_room for update;
  else
    select * into v_room from public.rooms where id = p_room;
  end if;
  select * into v_member from public.room_members where room_id = p_room and user_id = auth.uid();
  if v_member.user_id is null then raise exception 'not_a_member' using errcode = '42501'; end if;
  if v_room.status <> 'active' then raise exception 'room_ended' using errcode = 'P0001'; end if;
  if v_room.expires_at <= now() then raise exception 'room_expired' using errcode = 'P0001'; end if;
  return v_member;
end $$;
revoke all on function public._require_member(uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Operations
-- ---------------------------------------------------------------------------

-- Atomically create room + host membership + first invitation. Idempotent per key.
create or replace function public.create_room(
  p_title text, p_layout text, p_mode text, p_idempotency_key uuid
) returns table (room_id uuid, invite_token text, expires_at timestamptz, created boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms;
  v_token text;
  v_title text := coalesce(nullif(btrim(p_title), ''), 'Our photo date');
  v_shots int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if p_idempotency_key is null then raise exception 'missing_idempotency_key'; end if;
  if p_mode not in ('standard', 'adult') then raise exception 'invalid_mode'; end if;
  if p_mode = 'adult' and not (public._adult_enabled() and public._is_adult_eligible(v_uid)) then
    raise exception 'adult_unavailable' using errcode = '42501';
  end if;

  select * into v_room from public.rooms r where r.host_id = v_uid and r.idempotency_key = p_idempotency_key;
  if found then
    return query select v_room.id, null::text, v_room.expires_at, false;
    return;
  end if;

  v_shots := case p_layout when 'strip4' then 4 when 'square' then 4 when 'polaroid' then 1 else 3 end;
  insert into public.rooms (host_id, title, mode, layout, target_shots, idempotency_key)
  values (v_uid, left(v_title, 60), p_mode, p_layout, v_shots, p_idempotency_key)
  on conflict (host_id, idempotency_key) do nothing
  returning * into v_room;
  if v_room.id is null then
    -- Lost a concurrent race with the same key: return the winner.
    select * into v_room from public.rooms r where r.host_id = v_uid and r.idempotency_key = p_idempotency_key;
    return query select v_room.id, null::text, v_room.expires_at, false;
    return;
  end if;

  insert into public.room_members (room_id, user_id, seat, ready) values (v_room.id, v_uid, 'host', false);
  v_token := public._new_invite_token();
  insert into public.room_invites (room_id, token_digest, expires_at)
  values (v_room.id, public._digest(v_token), v_room.expires_at);
  return query select v_room.id, v_token, v_room.expires_at, true;
end $$;

-- Host-only: revoke the unused invitation and issue a new one, atomically.
create or replace function public.rotate_invite(p_room uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_member public.room_members;
  v_room public.rooms;
  v_token text;
begin
  v_member := public._require_member(p_room, true);
  if v_member.seat <> 'host' then raise exception 'host_only' using errcode = '42501'; end if;
  if exists (select 1 from public.room_members where room_id = p_room and seat = 'guest') then
    raise exception 'guest_already_joined';
  end if;
  select * into v_room from public.rooms where id = p_room;
  update public.room_invites set revoked_at = now()
   where room_id = p_room and revoked_at is null and consumed_at is null;
  v_token := public._new_invite_token();
  insert into public.room_invites (room_id, token_digest, expires_at)
  values (p_room, public._digest(v_token), v_room.expires_at);
  return v_token;
end $$;

-- Read-only inspection. Never consumes the seat. Callable by anon so the invite
-- page can explain itself before sign-in, but returns no names or titles to anon.
create or replace function public.inspect_invite(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_inv public.room_invites;
  v_room public.rooms;
  v_uid uuid := auth.uid();
  v_seat text;
  v_host_name text;
begin
  if p_token is null or char_length(p_token) < 20 or char_length(p_token) > 128 then
    return jsonb_build_object('status', 'invalid');
  end if;
  select * into v_inv from public.room_invites where token_digest = public._digest(p_token);
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  select * into v_room from public.rooms where id = v_inv.room_id;

  if v_uid is not null then
    select seat into v_seat from public.room_members where room_id = v_room.id and user_id = v_uid;
    if v_seat is not null and v_room.status = 'active' and v_room.expires_at > now() then
      return jsonb_build_object('status', case when v_seat = 'host' then 'own_room' else 'already_member' end,
                                'room_id', v_room.id);
    end if;
  end if;

  if v_room.status <> 'active' then return jsonb_build_object('status', 'ended'); end if;
  if v_room.expires_at <= now() or v_inv.expires_at <= now() then return jsonb_build_object('status', 'expired'); end if;
  if v_inv.revoked_at is not null then return jsonb_build_object('status', 'replaced'); end if;
  if v_inv.consumed_at is not null then return jsonb_build_object('status', 'taken'); end if;

  if v_uid is null then
    return jsonb_build_object('status', 'valid', 'signed_in', false, 'expires_at', v_inv.expires_at);
  end if;
  if exists (select 1 from public.blocks b where b.blocker_id = v_room.host_id and b.blocked_id = v_uid)
     or exists (select 1 from public.blocks b where b.blocker_id = v_uid and b.blocked_id = v_room.host_id) then
    return jsonb_build_object('status', 'blocked');
  end if;
  select display_name into v_host_name from public.profiles where id = v_room.host_id;
  return jsonb_build_object(
    'status', 'valid', 'signed_in', true, 'expires_at', v_inv.expires_at,
    'host_name', coalesce(nullif(v_host_name, ''), 'Your person'),
    'mode', v_room.mode,
    'adult_eligible', case when v_room.mode = 'adult' then public._is_adult_eligible(v_uid) else null end
  );
end $$;

-- Redeem the invitation and claim the guest seat in one transaction.
create or replace function public.accept_invite(p_token text, p_adult_acknowledged boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.room_invites;
  v_room public.rooms;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select * into v_inv from public.room_invites where token_digest = public._digest(coalesce(p_token, '')) for update;
  if not found then raise exception 'invite_invalid'; end if;
  select * into v_room from public.rooms where id = v_inv.room_id for update;

  -- Idempotent: an admitted guest (or the host) simply returns to the room.
  if exists (select 1 from public.room_members where room_id = v_room.id and user_id = v_uid) then
    if v_room.status <> 'active' or v_room.expires_at <= now() then raise exception 'room_ended'; end if;
    return v_room.id;
  end if;
  if v_room.status <> 'active' then raise exception 'room_ended'; end if;
  if v_room.expires_at <= now() or v_inv.expires_at <= now() then raise exception 'invite_expired'; end if;
  if v_inv.revoked_at is not null then raise exception 'invite_replaced'; end if;
  if v_inv.consumed_at is not null then raise exception 'seat_taken'; end if;
  if exists (select 1 from public.blocks b where (b.blocker_id = v_room.host_id and b.blocked_id = v_uid)
                                            or (b.blocker_id = v_uid and b.blocked_id = v_room.host_id)) then
    raise exception 'blocked' using errcode = '42501';
  end if;
  if v_room.mode = 'adult' then
    if not public._adult_enabled() or not public._is_adult_eligible(v_uid) then
      raise exception 'adult_ineligible' using errcode = '42501';
    end if;
    if not coalesce(p_adult_acknowledged, false) then raise exception 'adult_ack_required'; end if;
  end if;

  begin
    insert into public.room_members (room_id, user_id, seat) values (v_room.id, v_uid, 'guest');
  exception when unique_violation then
    raise exception 'seat_taken';
  end;
  update public.room_invites set consumed_at = now(), consumed_by = v_uid where id = v_inv.id;
  if v_room.mode = 'adult' then
    insert into public.consents (room_id, user_id, purpose, scope) values (v_room.id, v_uid, 'admission', '');
  end if;
  update public.rooms set revision = revision + 1 where id = v_room.id;
  return v_room.id;
end $$;

create or replace function public.set_ready(p_room uuid, p_ready boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public._require_member(p_room);
  update public.room_members set ready = coalesce(p_ready, false)
   where room_id = p_room and user_id = auth.uid();
end $$;

create or replace function public.set_my_filter(p_room uuid, p_filter text, p_strength int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public._require_member(p_room);
  if p_filter !~ '^[a-z0-9-]{1,32}$' then raise exception 'invalid_filter'; end if;
  update public.room_members
     set filter_id = p_filter, strength = greatest(0, least(100, p_strength))
   where room_id = p_room and user_id = auth.uid();
end $$;

-- Shared settings. Either member may change shared visual settings; only the
-- host may change the timer or layout. Bumps the room revision.
create or replace function public.update_room_settings(p_room uuid, p_patch jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_member public.room_members;
  v_rev int;
begin
  v_member := public._require_member(p_room, true);
  if (p_patch ? 'countdown_seconds' or p_patch ? 'layout') and v_member.seat <> 'host' then
    raise exception 'host_only' using errcode = '42501';
  end if;
  if exists (select 1 from public.capture_rounds where room_id = p_room and status = 'scheduled') then
    raise exception 'capture_in_progress';
  end if;
  update public.rooms r set
    countdown_seconds = coalesce((p_patch ->> 'countdown_seconds')::int, r.countdown_seconds),
    layout = coalesce(p_patch ->> 'layout', r.layout),
    target_shots = case coalesce(p_patch ->> 'layout', r.layout)
                     when 'strip4' then 4 when 'square' then 4 when 'polaroid' then 1 else 3 end,
    match_filters = coalesce((p_patch ->> 'match_filters')::boolean, r.match_filters),
    shared_filter_id = coalesce(p_patch ->> 'shared_filter_id', r.shared_filter_id),
    shared_strength = coalesce((p_patch ->> 'shared_strength')::int, r.shared_strength),
    effects = case when p_patch ? 'effects' then p_patch -> 'effects' else r.effects end,
    revision = r.revision + 1
  where r.id = p_room
  returning revision into v_rev;
  return v_rev;
end $$;

-- Host schedules one authoritative capture time. Requires both seats ready.
create or replace function public.schedule_capture(p_room uuid, p_shot_index int)
returns public.capture_rounds language plpgsql security definer set search_path = '' as $$
declare
  v_member public.room_members;
  v_room public.rooms;
  v_round public.capture_rounds;
  v_attempt int;
  v_frozen jsonb;
begin
  v_member := public._require_member(p_room, true);  -- row lock serializes concurrent Start
  if v_member.seat <> 'host' then raise exception 'host_only' using errcode = '42501'; end if;
  select * into v_room from public.rooms where id = p_room;
  if p_shot_index < 0 or p_shot_index >= v_room.target_shots then raise exception 'invalid_shot'; end if;
  if (select count(*) from public.room_members where room_id = p_room and ready) < 2 then
    raise exception 'not_ready';
  end if;
  select * into v_round from public.capture_rounds where room_id = p_room and status = 'scheduled';
  if found then
    if v_round.scheduled_at + interval '20 seconds' > now() then
      return v_round;  -- duplicate Start: return the existing countdown
    end if;
    update public.capture_rounds set status = 'failed', finished_at = now() where id = v_round.id;
  end if;
  if v_room.mode = 'adult' then
    if (select count(distinct user_id) from public.consents
         where room_id = p_room and purpose = 'capture' and scope = p_shot_index::text
           and withdrawn_at is null) < 2 then
      raise exception 'capture_consent_required';
    end if;
  end if;
  select coalesce(max(attempt), 0) + 1 into v_attempt from public.capture_rounds
   where room_id = p_room and shot_index = p_shot_index;
  select jsonb_build_object(
    'match_filters', v_room.match_filters,
    'shared_filter_id', v_room.shared_filter_id,
    'shared_strength', v_room.shared_strength,
    'effects', v_room.effects,
    'seed', (random() * 2147483647)::bigint,
    'members', (select jsonb_object_agg(seat, jsonb_build_object('filter_id', filter_id, 'strength', strength))
                  from public.room_members where room_id = p_room),
    'revision', v_room.revision
  ) into v_frozen;
  insert into public.capture_rounds (room_id, shot_index, attempt, scheduled_at, frozen, created_by)
  values (p_room, p_shot_index, v_attempt,
          now() + make_interval(secs => v_room.countdown_seconds) + interval '400 milliseconds',
          v_frozen, auth.uid())
  returning * into v_round;
  return v_round;
end $$;

-- Finish a round. Any member can report failure; completion resets readiness.
create or replace function public.finish_capture(p_round uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_round public.capture_rounds;
begin
  select * into v_round from public.capture_rounds where id = p_round for update;
  if not found then raise exception 'round_not_found'; end if;
  perform public._require_member(v_round.room_id);
  if p_status not in ('completed', 'failed', 'cancelled') then raise exception 'invalid_status'; end if;
  if v_round.status <> 'scheduled' then return; end if;
  update public.capture_rounds set status = p_status, finished_at = now() where id = p_round;
  update public.room_members set ready = false where room_id = v_round.room_id;
  if (select mode from public.rooms where id = v_round.room_id) = 'adult' then
    -- Each attempt needs fresh capture agreement.
    update public.consents set withdrawn_at = now()
     where room_id = v_round.room_id and purpose = 'capture' and scope = v_round.shot_index::text
       and withdrawn_at is null;
  end if;
end $$;

create or replace function public.end_room(p_room uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_member public.room_members;
begin
  v_member := public._require_member(p_room, true);
  if v_member.seat <> 'host' then raise exception 'host_only' using errcode = '42501'; end if;
  update public.rooms set status = 'ended', ended_at = now(), revision = revision + 1 where id = p_room;
  update public.room_invites set revoked_at = now() where room_id = p_room and revoked_at is null and consumed_at is null;
  update public.capture_rounds set status = 'cancelled', finished_at = now() where room_id = p_room and status = 'scheduled';
end $$;

-- Guest leaves; the seat is freed and the host may invite again.
create or replace function public.leave_room(p_room uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_member public.room_members;
begin
  v_member := public._require_member(p_room, true);
  if v_member.seat = 'host' then raise exception 'host_must_end' using errcode = '42501'; end if;
  delete from public.room_members where room_id = p_room and user_id = auth.uid();
  update public.room_members set ready = false where room_id = p_room;
  update public.capture_rounds set status = 'cancelled', finished_at = now() where room_id = p_room and status = 'scheduled';
  update public.rooms set revision = revision + 1 where id = p_room;
end $$;

-- Consent (adult private). A caller can only grant or withdraw their own.
create or replace function public.set_consent(p_room uuid, p_purpose text, p_scope text, p_granted boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_room public.rooms;
begin
  perform public._require_member(p_room);
  select * into v_room from public.rooms where id = p_room;
  if v_room.mode <> 'adult' then raise exception 'not_adult_room'; end if;
  if p_purpose not in ('live_media', 'capture', 'export') then raise exception 'invalid_purpose'; end if;
  if char_length(coalesce(p_scope, '')) > 40 then raise exception 'invalid_scope'; end if;
  if p_granted then
    if not public._is_adult_eligible(auth.uid()) then raise exception 'adult_ineligible' using errcode = '42501'; end if;
    if not exists (select 1 from public.consents where room_id = p_room and user_id = auth.uid()
                     and purpose = p_purpose and scope = coalesce(p_scope, '') and withdrawn_at is null) then
      insert into public.consents (room_id, user_id, purpose, scope) values (p_room, auth.uid(), p_purpose, coalesce(p_scope, ''));
    end if;
  else
    update public.consents set withdrawn_at = now()
     where room_id = p_room and user_id = auth.uid() and purpose = p_purpose
       and (p_scope is null or scope = p_scope) and withdrawn_at is null;
  end if;
end $$;

-- Withdraw every live-media/capture/export consent for the caller (Stop sharing / disconnect).
create or replace function public.withdraw_all_consent(p_room uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  update public.consents set withdrawn_at = now()
   where room_id = p_room and user_id = auth.uid() and purpose in ('live_media', 'capture', 'export')
     and withdrawn_at is null;
end $$;

create or replace function public.block_partner(p_room uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_other uuid; v_me public.room_members;
begin
  select * into v_me from public.room_members where room_id = p_room and user_id = auth.uid();
  if v_me.user_id is null then raise exception 'not_a_member' using errcode = '42501'; end if;
  select user_id into v_other from public.room_members where room_id = p_room and user_id <> auth.uid();
  if v_other is null then raise exception 'no_partner'; end if;
  insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), v_other) on conflict do nothing;
  if p_reason is not null and btrim(p_reason) <> '' then
    insert into public.reports (reporter_id, reported_id, room_id, reason)
    values (auth.uid(), v_other, p_room, left(p_reason, 500));
  end if;
  -- Remove the blocked person from this room.
  if v_me.seat = 'host' then
    delete from public.room_members where room_id = p_room and user_id = v_other;
  else
    delete from public.room_members where room_id = p_room and user_id = auth.uid();
  end if;
  update public.rooms set revision = revision + 1 where id = p_room;
end $$;

-- Dashboard listing for the caller's active rooms.
create or replace function public.my_rooms()
returns table (room_id uuid, title text, mode text, seat text, partner_joined boolean,
               partner_name text, expires_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.title, r.mode, m.seat,
         exists (select 1 from public.room_members o where o.room_id = r.id and o.user_id <> auth.uid()),
         (select p.display_name from public.room_members o join public.profiles p on p.id = o.user_id
           where o.room_id = r.id and o.user_id <> auth.uid()),
         r.expires_at, r.created_at
    from public.rooms r join public.room_members m on m.room_id = r.id and m.user_id = auth.uid()
   where r.status = 'active' and r.expires_at > now()
   order by r.created_at desc
   limit 50;
$$;

-- Grants: only authenticated callers execute operations; inspect also for anon.
do $$
declare f text;
begin
  foreach f in array array[
    'public.create_room(text, text, text, uuid)',
    'public.rotate_invite(uuid)',
    'public.accept_invite(text, boolean)',
    'public.set_ready(uuid, boolean)',
    'public.set_my_filter(uuid, text, int)',
    'public.update_room_settings(uuid, jsonb)',
    'public.schedule_capture(uuid, int)',
    'public.finish_capture(uuid, text)',
    'public.end_room(uuid)',
    'public.leave_room(uuid)',
    'public.set_consent(uuid, text, text, boolean)',
    'public.withdraw_all_consent(uuid)',
    'public.block_partner(uuid, text)',
    'public.my_rooms()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function public.inspect_invite(text) from public;
grant execute on function public.inspect_invite(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: private channels "room:<uuid>" limited to that room's members.
-- ---------------------------------------------------------------------------
create or replace function public.can_use_room_topic(p_topic text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if p_topic !~ '^room:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return public.is_room_member(substr(p_topic, 6)::uuid);
end $$;
revoke all on function public.can_use_room_topic(text) from public, anon;
grant execute on function public.can_use_room_topic(text) to authenticated;

create policy "room members receive" on realtime.messages
  for select to authenticated
  using (realtime.messages.extension in ('broadcast', 'presence') and public.can_use_room_topic(realtime.topic()));
create policy "room members send" on realtime.messages
  for insert to authenticated
  with check (realtime.messages.extension in ('broadcast', 'presence') and public.can_use_room_topic(realtime.topic()));

-- Postgres change notifications for room state (RLS still applies per subscriber).
alter publication supabase_realtime add table public.rooms, public.room_members, public.capture_rounds;

-- ---------------------------------------------------------------------------
-- Retention: call daily (pg_cron or a scheduled job). Ends expired rooms,
-- removes invitation digests and consent rows 7 days after a room ends.
-- ---------------------------------------------------------------------------
create or replace function public.cleanup_expired()
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.rooms set status = 'ended', ended_at = coalesce(ended_at, now())
   where status = 'active' and expires_at <= now();
  delete from public.rooms where status = 'ended' and ended_at < now() - interval '7 days';
  delete from public.age_eligibility where expires_at < now() - interval '1 day';
end $$;
revoke all on function public.cleanup_expired() from public, anon, authenticated;
