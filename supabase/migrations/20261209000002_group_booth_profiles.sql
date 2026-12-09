-- Klikilig: group booths (2–5 people), more layouts, and profile avatars.
--  * rooms.max_members (2..5). Adult private rooms are always exactly 2 people.
--  * room_members.position (0 = host, 1..4 guests) replaces the single guest seat.
--  * One group invitation link per room: reusable until the booth is full,
--    replaceable by the host at any time.
--  * Capture needs every member ready; frozen settings are keyed by position.

-- ---------------------------------------------------------------------------
-- Schema changes
-- ---------------------------------------------------------------------------
alter table public.rooms add column max_members int not null default 2;
alter table public.rooms add constraint rooms_max_members_check check (max_members between 2 and 5);
alter table public.rooms add constraint rooms_adult_pair_check check (mode <> 'adult' or max_members = 2);

alter table public.rooms drop constraint rooms_layout_check;
alter table public.rooms add constraint rooms_layout_check
  check (layout in ('strip2', 'strip3', 'strip4', 'polaroid', 'square', 'grid6', 'trio'));
alter table public.rooms drop constraint rooms_target_shots_check;
alter table public.rooms add constraint rooms_target_shots_check check (target_shots between 1 and 6);

alter table public.capture_rounds drop constraint capture_rounds_shot_index_check;
alter table public.capture_rounds add constraint capture_rounds_shot_index_check check (shot_index between 0 and 5);

alter table public.room_members add column position int;
update public.room_members set position = case seat when 'host' then 0 else 1 end;
alter table public.room_members alter column position set not null;
alter table public.room_members add constraint room_members_position_check check (position between 0 and 4);
alter table public.room_members drop constraint room_members_room_id_seat_key;
alter table public.room_members add constraint room_members_room_position_key unique (room_id, position);
create unique index room_members_one_host on public.room_members (room_id) where seat = 'host';
alter table public.room_members add constraint room_members_host_position_check check ((seat = 'host') = (position = 0));

alter table public.profiles add column avatar text not null default '♡' check (char_length(avatar) between 1 and 16);
grant update (avatar) on public.profiles to authenticated;

-- Profiles are visible to everyone who shares a room with you (unchanged policy covers groups).

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public._shots_for_layout(p_layout text)
returns int language sql immutable set search_path = '' as $$
  select case p_layout
    when 'strip2' then 2 when 'strip3' then 3 when 'strip4' then 4 when 'polaroid' then 1
    when 'square' then 4 when 'grid6' then 6 when 'trio' then 3 else null end;
$$;
revoke all on function public._shots_for_layout(text) from public, anon, authenticated;

create or replace function public._member_count(p_room uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.room_members where room_id = p_room;
$$;
revoke all on function public._member_count(uuid) from public, anon, authenticated;

-- True when p_user and any current member of p_room have blocked each other.
create or replace function public._blocked_with_room(p_room uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.room_members m join public.blocks b
      on (b.blocker_id = m.user_id and b.blocked_id = p_user) or (b.blocker_id = p_user and b.blocked_id = m.user_id)
    where m.room_id = p_room
  );
$$;
revoke all on function public._blocked_with_room(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Operations (replaced)
-- ---------------------------------------------------------------------------
drop function public.create_room(text, text, text, uuid);
create function public.create_room(
  p_title text, p_layout text, p_mode text, p_idempotency_key uuid, p_max_members int default 2
) returns table (room_id uuid, invite_token text, expires_at timestamptz, created boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms;
  v_token text;
  v_title text := coalesce(nullif(btrim(p_title), ''), 'Our photo date');
  v_max int := coalesce(p_max_members, 2);
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if p_idempotency_key is null then raise exception 'missing_idempotency_key'; end if;
  if p_mode not in ('standard', 'adult') then raise exception 'invalid_mode'; end if;
  if public._shots_for_layout(p_layout) is null then raise exception 'invalid_layout'; end if;
  if v_max < 2 or v_max > 5 then raise exception 'invalid_group_size'; end if;
  if p_mode = 'adult' then
    if not (public._adult_enabled() and public._is_adult_eligible(v_uid)) then
      raise exception 'adult_unavailable' using errcode = '42501';
    end if;
    v_max := 2; -- private sessions are always for exactly two people
  end if;

  select * into v_room from public.rooms r where r.host_id = v_uid and r.idempotency_key = p_idempotency_key;
  if found then
    return query select v_room.id, null::text, v_room.expires_at, false;
    return;
  end if;

  insert into public.rooms (host_id, title, mode, layout, target_shots, max_members, idempotency_key)
  values (v_uid, left(v_title, 60), p_mode, p_layout, public._shots_for_layout(p_layout), v_max, p_idempotency_key)
  on conflict (host_id, idempotency_key) do nothing
  returning * into v_room;
  if v_room.id is null then
    select * into v_room from public.rooms r where r.host_id = v_uid and r.idempotency_key = p_idempotency_key;
    return query select v_room.id, null::text, v_room.expires_at, false;
    return;
  end if;

  insert into public.room_members (room_id, user_id, seat, position, ready) values (v_room.id, v_uid, 'host', 0, false);
  v_token := public._new_invite_token();
  insert into public.room_invites (room_id, token_digest, expires_at)
  values (v_room.id, public._digest(v_token), v_room.expires_at);
  return query select v_room.id, v_token, v_room.expires_at, true;
end $$;

-- Host-only: revoke the current group link and issue a new one. Members who
-- already joined stay; only people who haven't joined yet need the new link.
create or replace function public.rotate_invite(p_room uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_member public.room_members;
  v_room public.rooms;
  v_token text;
begin
  v_member := public._require_member(p_room, true);
  if v_member.seat <> 'host' then raise exception 'host_only' using errcode = '42501'; end if;
  select * into v_room from public.rooms where id = p_room;
  update public.room_invites set revoked_at = now()
   where room_id = p_room and revoked_at is null and consumed_at is null;
  v_token := public._new_invite_token();
  insert into public.room_invites (room_id, token_digest, expires_at)
  values (p_room, public._digest(v_token), v_room.expires_at);
  return v_token;
end $$;

create or replace function public.inspect_invite(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_inv public.room_invites;
  v_room public.rooms;
  v_uid uuid := auth.uid();
  v_seat text;
  v_host_name text;
  v_count int;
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
  if v_inv.consumed_at is not null then return jsonb_build_object('status', 'taken'); end if; -- legacy single-use links
  v_count := public._member_count(v_room.id);
  if v_count >= v_room.max_members then return jsonb_build_object('status', 'full'); end if;

  if v_uid is null then
    return jsonb_build_object('status', 'valid', 'signed_in', false, 'expires_at', v_inv.expires_at);
  end if;
  if public._blocked_with_room(v_room.id, v_uid) then
    return jsonb_build_object('status', 'blocked');
  end if;
  select display_name into v_host_name from public.profiles where id = v_room.host_id;
  return jsonb_build_object(
    'status', 'valid', 'signed_in', true, 'expires_at', v_inv.expires_at,
    'host_name', coalesce(nullif(v_host_name, ''), 'Your person'),
    'mode', v_room.mode,
    'member_count', v_count,
    'max_members', v_room.max_members,
    'adult_eligible', case when v_room.mode = 'adult' then public._is_adult_eligible(v_uid) else null end
  );
end $$;

-- Redeem the group link: take the lowest free position, atomically.
create or replace function public.accept_invite(p_token text, p_adult_acknowledged boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.room_invites;
  v_room public.rooms;
  v_pos int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select * into v_inv from public.room_invites where token_digest = public._digest(coalesce(p_token, ''));
  if not found then raise exception 'invite_invalid'; end if;
  select * into v_room from public.rooms where id = v_inv.room_id for update; -- serializes concurrent joins

  if exists (select 1 from public.room_members where room_id = v_room.id and user_id = v_uid) then
    if v_room.status <> 'active' or v_room.expires_at <= now() then raise exception 'room_ended'; end if;
    return v_room.id;
  end if;
  if v_room.status <> 'active' then raise exception 'room_ended'; end if;
  if v_room.expires_at <= now() or v_inv.expires_at <= now() then raise exception 'invite_expired'; end if;
  if v_inv.revoked_at is not null then raise exception 'invite_replaced'; end if;
  if v_inv.consumed_at is not null then raise exception 'seat_taken'; end if;
  if public._blocked_with_room(v_room.id, v_uid) then raise exception 'blocked' using errcode = '42501'; end if;
  if v_room.mode = 'adult' then
    if not public._adult_enabled() or not public._is_adult_eligible(v_uid) then
      raise exception 'adult_ineligible' using errcode = '42501';
    end if;
    if not coalesce(p_adult_acknowledged, false) then raise exception 'adult_ack_required'; end if;
  end if;

  select min(p) into v_pos from generate_series(1, v_room.max_members - 1) p
   where not exists (select 1 from public.room_members m where m.room_id = v_room.id and m.position = p);
  if v_pos is null then raise exception 'room_full'; end if;

  insert into public.room_members (room_id, user_id, seat, position) values (v_room.id, v_uid, 'guest', v_pos);
  update public.room_members set ready = false where room_id = v_room.id;
  if v_room.mode = 'adult' then
    insert into public.consents (room_id, user_id, purpose, scope) values (v_room.id, v_uid, 'admission', '');
  end if;
  update public.rooms set revision = revision + 1 where id = v_room.id;
  return v_room.id;
end $$;

create or replace function public.update_room_settings(p_room uuid, p_patch jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_member public.room_members;
  v_room public.rooms;
  v_rev int;
  v_layout text;
  v_max int;
begin
  v_member := public._require_member(p_room, true);
  if (p_patch ? 'countdown_seconds' or p_patch ? 'layout' or p_patch ? 'max_members') and v_member.seat <> 'host' then
    raise exception 'host_only' using errcode = '42501';
  end if;
  if exists (select 1 from public.capture_rounds where room_id = p_room and status = 'scheduled') then
    raise exception 'capture_in_progress';
  end if;
  select * into v_room from public.rooms where id = p_room;
  v_layout := coalesce(p_patch ->> 'layout', v_room.layout);
  if public._shots_for_layout(v_layout) is null then raise exception 'invalid_layout'; end if;
  v_max := coalesce((p_patch ->> 'max_members')::int, v_room.max_members);
  if v_max < 2 or v_max > 5 then raise exception 'invalid_group_size'; end if;
  if v_room.mode = 'adult' and v_max <> 2 then raise exception 'adult_pair_only'; end if;
  if v_max < public._member_count(p_room) then raise exception 'group_too_small'; end if;
  if exists (select 1 from public.room_members where room_id = p_room and position >= v_max) then
    raise exception 'group_too_small';
  end if;

  update public.rooms r set
    countdown_seconds = coalesce((p_patch ->> 'countdown_seconds')::int, r.countdown_seconds),
    layout = v_layout,
    target_shots = public._shots_for_layout(v_layout),
    max_members = v_max,
    match_filters = coalesce((p_patch ->> 'match_filters')::boolean, r.match_filters),
    shared_filter_id = coalesce(p_patch ->> 'shared_filter_id', r.shared_filter_id),
    shared_strength = coalesce((p_patch ->> 'shared_strength')::int, r.shared_strength),
    effects = case when p_patch ? 'effects' then p_patch -> 'effects' else r.effects end,
    revision = r.revision + 1
  where r.id = p_room
  returning revision into v_rev;
  return v_rev;
end $$;

-- Host schedules one authoritative capture time. Requires every member ready (at least 2).
create or replace function public.schedule_capture(p_room uuid, p_shot_index int)
returns public.capture_rounds language plpgsql security definer set search_path = '' as $$
declare
  v_member public.room_members;
  v_room public.rooms;
  v_round public.capture_rounds;
  v_attempt int;
  v_frozen jsonb;
  v_total int;
  v_ready int;
begin
  v_member := public._require_member(p_room, true);
  if v_member.seat <> 'host' then raise exception 'host_only' using errcode = '42501'; end if;
  select * into v_room from public.rooms where id = p_room;
  if p_shot_index < 0 or p_shot_index >= v_room.target_shots then raise exception 'invalid_shot'; end if;
  select count(*), count(*) filter (where ready) into v_total, v_ready from public.room_members where room_id = p_room;
  if v_total < 2 or v_ready < v_total then raise exception 'not_ready'; end if;
  select * into v_round from public.capture_rounds where room_id = p_room and status = 'scheduled';
  if found then
    if v_round.scheduled_at + interval '20 seconds' > now() then
      return v_round;
    end if;
    update public.capture_rounds set status = 'failed', finished_at = now() where id = v_round.id;
  end if;
  if v_room.mode = 'adult' then
    if (select count(distinct user_id) from public.consents
         where room_id = p_room and purpose = 'capture' and scope = p_shot_index::text
           and withdrawn_at is null) < v_total then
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
    'positions', (select jsonb_agg(position order by position) from public.room_members where room_id = p_room),
    'members', (select jsonb_object_agg(position::text, jsonb_build_object('filter_id', filter_id, 'strength', strength))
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

-- Host removes someone from the booth (they can rejoin with the link unless blocked).
create or replace function public.remove_member(p_room uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_member public.room_members;
begin
  v_member := public._require_member(p_room, true);
  if v_member.seat <> 'host' then raise exception 'host_only' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'host_must_end' using errcode = '42501'; end if;
  delete from public.room_members where room_id = p_room and user_id = p_user;
  if not found then raise exception 'not_a_member'; end if;
  update public.room_members set ready = false where room_id = p_room;
  update public.capture_rounds set status = 'cancelled', finished_at = now() where room_id = p_room and status = 'scheduled';
  update public.rooms set revision = revision + 1 where id = p_room;
end $$;

-- Block one person in the room (optionally reporting them). The host removes the
-- blocked person; anyone else who blocks someone leaves the room themselves.
create or replace function public.block_member(p_room uuid, p_user uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me public.room_members;
begin
  select * into v_me from public.room_members where room_id = p_room and user_id = auth.uid();
  if v_me.user_id is null then raise exception 'not_a_member' using errcode = '42501'; end if;
  if p_user is null or p_user = auth.uid()
     or not exists (select 1 from public.room_members where room_id = p_room and user_id = p_user) then
    raise exception 'no_partner';
  end if;
  insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), p_user) on conflict do nothing;
  if p_reason is not null and btrim(p_reason) <> '' then
    insert into public.reports (reporter_id, reported_id, room_id, reason)
    values (auth.uid(), p_user, p_room, left(p_reason, 500));
  end if;
  if v_me.seat = 'host' then
    delete from public.room_members where room_id = p_room and user_id = p_user;
  else
    delete from public.room_members where room_id = p_room and user_id = auth.uid();
  end if;
  update public.room_members set ready = false where room_id = p_room;
  update public.capture_rounds set status = 'cancelled', finished_at = now() where room_id = p_room and status = 'scheduled';
  update public.rooms set revision = revision + 1 where id = p_room;
end $$;

-- Two-person rooms keep the old entry point.
create or replace function public.block_partner(p_room uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_other uuid;
begin
  if (select count(*) from public.room_members where room_id = p_room and user_id <> auth.uid()) <> 1 then
    raise exception 'no_partner';
  end if;
  select user_id into v_other from public.room_members where room_id = p_room and user_id <> auth.uid();
  perform public.block_member(p_room, v_other, p_reason);
end $$;

drop function public.my_rooms();
create function public.my_rooms()
returns table (room_id uuid, title text, mode text, seat text, member_count int, max_members int,
               member_names text[], expires_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.title, r.mode, m.seat,
         (select count(*)::int from public.room_members o where o.room_id = r.id),
         r.max_members,
         coalesce((select array_agg(coalesce(nullif(p.display_name, ''), 'Someone') order by o.position)
                     from public.room_members o join public.profiles p on p.id = o.user_id
                    where o.room_id = r.id and o.user_id <> auth.uid()), '{}'),
         r.expires_at, r.created_at
    from public.rooms r join public.room_members m on m.room_id = r.id and m.user_id = auth.uid()
   where r.status = 'active' and r.expires_at > now()
   order by r.created_at desc
   limit 50;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.create_room(text, text, text, uuid, int)',
    'public.rotate_invite(uuid)',
    'public.accept_invite(text, boolean)',
    'public.update_room_settings(uuid, jsonb)',
    'public.schedule_capture(uuid, int)',
    'public.remove_member(uuid, uuid)',
    'public.block_member(uuid, uuid, text)',
    'public.block_partner(uuid, text)',
    'public.my_rooms()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function public.inspect_invite(text) from public;
grant execute on function public.inspect_invite(text) to anon, authenticated;
