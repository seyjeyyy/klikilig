/**
 * Runs the real migration in PGlite (Postgres in WASM) with minimal stand-ins for the
 * Supabase-provided schemas (auth, realtime, roles). Exercises the SQL operations that
 * enforce seats, invitations, capture coordination, consent and RLS.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { beforeAll, describe, expect, it } from "vitest";

const HOST = "11111111-1111-4111-8111-111111111111";
const GUEST = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const P4 = "44444444-4444-4444-8444-444444444444";
const P5 = "55555555-5555-4555-8555-555555555555";
const P6 = "66666666-6666-4666-8666-666666666666";
const P7 = "77777777-7777-4777-8777-777777777777";
let db: PGlite;

const STUBS = `
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth;
create table auth.users (id uuid primary key, raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema extensions;
create schema realtime;
create table realtime.messages (id bigserial primary key, topic text, extension text, payload jsonb);
alter table realtime.messages enable row level security;
create function realtime.topic() returns text language sql stable as $$ select current_setting('realtime.topic', true) $$;
create publication supabase_realtime;
grant usage on schema public, auth, extensions, realtime to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
`;

async function as(user: string | null, fn: () => Promise<unknown>) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? ""]);
  return fn();
}
async function rpc<T = unknown>(user: string | null, sql: string, params: unknown[] = []): Promise<T> {
  return as(user, async () => (await db.query(sql, params)).rows as T) as Promise<T>;
}
async function rpcError(user: string | null, sql: string, params: unknown[] = []): Promise<string> {
  try { await rpc(user, sql, params); return "no error"; } catch (e) { return (e as Error).message; }
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(STUBS);
  for (const file of ["20261209000001_klikilig_core.sql", "20261209000002_group_booth_profiles.sql", "20261210000003_oauth_profile_names.sql"]) {
    await db.exec(readFileSync(join(__dirname, "../../supabase/migrations", file), "utf8"));
  }
  for (const [id, name] of [[HOST, "Ria"], [GUEST, "Migs"], [OTHER, "Stranger"], [P4, "Ana"], [P5, "Ben"], [P6, "Cara"], [P7, "Dan"]]) {
    await db.query(`insert into auth.users (id, raw_user_meta_data) values ($1, $2)`, [id, JSON.stringify({ display_name: name })]);
  }
}, 60_000);

type Created = { room_id: string; invite_token: string | null; created: boolean };
const create = (user: string, key: string, layout = "strip3", mode = "standard", max = 2) =>
  rpc<Created[]>(user, `select * from public.create_room($1, $2, $3, $4, $5)`, ["Our photo date", layout, mode, key, max]);

describe("database operations", () => {
  let roomId = "";
  let token = "";

  it("profiles are created from signup metadata", async () => {
    const rows = await rpc<{ display_name: string }[]>(null, `select display_name from public.profiles where id = $1`, [HOST]);
    expect(rows[0].display_name).toBe("Ria");
  });

  it("Google sign-ups get their real name; an explicit display name still wins", async () => {
    const G1 = "88888888-8888-4888-8888-888888888888", G2 = "99999999-9999-4999-8999-999999999999";
    await db.query(`insert into auth.users (id, raw_user_meta_data) values ($1, $2)`, [G1, JSON.stringify({ full_name: "  Juan dela Cruz  ", name: "Juan", avatar_url: "https://x" })]);
    await db.query(`insert into auth.users (id, raw_user_meta_data) values ($1, $2)`, [G2, JSON.stringify({ display_name: "Ria", full_name: "Maria Clara" })]);
    const rows = await rpc<{ id: string; display_name: string }[]>(null, `select id, display_name from public.profiles where id in ($1, $2) order by id`, [G1, G2]);
    expect(rows).toEqual([{ id: G1, display_name: "Juan dela Cruz" }, { id: G2, display_name: "Ria" }]);
  });

  it("create_room is atomic and idempotent per key", async () => {
    const key = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const [first] = await create(HOST, key);
    const [again] = await create(HOST, key);
    expect(first.created).toBe(true);
    expect(first.invite_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(again.room_id).toBe(first.room_id);
    expect(again.created).toBe(false);
    expect(again.invite_token).toBeNull();
    const members = await rpc<{ seat: string }[]>(null, `select seat from public.room_members where room_id = $1`, [first.room_id]);
    expect(members).toEqual([{ seat: "host" }]);
    const inv = await rpc<{ n: number }[]>(null, `select count(*)::int n from public.room_invites where room_id = $1`, [first.room_id]);
    expect(inv[0].n).toBe(1);
    roomId = first.room_id;
    token = first.invite_token!;
  });

  it("only a digest of the invite secret is stored", async () => {
    const rows = await rpc<{ hex: string }[]>(null, `select encode(token_digest, 'hex') hex from public.room_invites where room_id = $1`, [roomId]);
    expect(rows[0].hex).toHaveLength(64);
    expect(rows[0].hex).not.toContain(token);
  });

  it("requires authentication to create a room", async () => {
    expect(await rpcError(null, `select * from public.create_room('x', 'strip3', 'standard', gen_random_uuid())`)).toContain("not_authenticated");
  });

  it("adult rooms are refused while the server flag is off", async () => {
    expect(await rpcError(HOST, `select * from public.create_room('x', 'strip3', 'adult', gen_random_uuid())`)).toContain("adult_unavailable");
  });

  it("inspecting (preview, signed-out, host) never consumes the seat", async () => {
    const anon = await rpc<{ inspect_invite: { status: string; signed_in: boolean } }[]>(null, `select public.inspect_invite($1)`, [token]);
    expect(anon[0].inspect_invite).toMatchObject({ status: "valid", signed_in: false });
    expect(JSON.stringify(anon[0].inspect_invite)).not.toContain("Ria"); // no names to signed-out viewers
    const own = await rpc<{ inspect_invite: { status: string } }[]>(HOST, `select public.inspect_invite($1)`, [token]);
    expect(own[0].inspect_invite.status).toBe("own_room");
    const signedIn = await rpc<{ inspect_invite: { status: string; host_name: string } }[]>(GUEST, `select public.inspect_invite($1)`, [token]);
    expect(signedIn[0].inspect_invite).toMatchObject({ status: "valid", host_name: "Ria" });
    const inv = await rpc<{ consumed_at: string | null }[]>(null, `select consumed_at from public.room_invites where room_id = $1`, [roomId]);
    expect(inv[0].consumed_at).toBeNull();
  });

  it("the host opening their own link stays the host", async () => {
    const rows = await rpc<{ accept_invite: string }[]>(HOST, `select public.accept_invite($1)`, [token]);
    expect(rows[0].accept_invite).toBe(roomId);
    const n = await rpc<{ n: number }[]>(null, `select count(*)::int n from public.room_members where room_id = $1`, [roomId]);
    expect(n[0].n).toBe(1);
  });

  it("a two-person booth admits one guest; the next person gets room_full; the admitted guest can reconnect", async () => {
    const rows = await rpc<{ accept_invite: string }[]>(GUEST, `select public.accept_invite($1)`, [token]);
    expect(rows[0].accept_invite).toBe(roomId);
    expect(await rpcError(OTHER, `select public.accept_invite($1)`, [token])).toContain("room_full");
    const insp = await rpc<{ inspect_invite: { status: string } }[]>(OTHER, `select public.inspect_invite($1)`, [token]);
    expect(insp[0].inspect_invite.status).toBe("full");
    const again = await rpc<{ accept_invite: string }[]>(GUEST, `select public.accept_invite($1)`, [token]);
    expect(again[0].accept_invite).toBe(roomId);
    const seats = await rpc<{ seat: string }[]>(null, `select seat from public.room_members where room_id = $1 order by seat`, [roomId]);
    expect(seats.map((s) => s.seat)).toEqual(["guest", "host"]);
  });

  it("a taken position cannot be claimed even by inserting directly", async () => {
    expect(await rpcError(null, `insert into public.room_members (room_id, user_id, seat, position) values ($1, $2, 'guest', 1)`, [roomId, OTHER])).toMatch(/duplicate|unique/);
  });

  it("capture requires both participants to be ready", async () => {
    expect(await rpcError(HOST, `select * from public.schedule_capture($1, 0)`, [roomId])).toContain("not_ready");
    await rpc(HOST, `select public.set_ready($1, true)`, [roomId]);
    expect(await rpcError(HOST, `select * from public.schedule_capture($1, 0)`, [roomId])).toContain("not_ready");
  });

  it("only the host can start; duplicate Start returns the same countdown", async () => {
    await rpc(GUEST, `select public.set_ready($1, true)`, [roomId]);
    expect(await rpcError(GUEST, `select * from public.schedule_capture($1, 0)`, [roomId])).toContain("host_only");
    const [a] = await rpc<{ id: string; attempt: number; frozen: { members: Record<string, unknown>; seed: number } }[]>(HOST, `select * from public.schedule_capture($1, 0)`, [roomId]);
    const [b] = await rpc<{ id: string }[]>(HOST, `select * from public.schedule_capture($1, 0)`, [roomId]);
    expect(b.id).toBe(a.id);
    expect(a.attempt).toBe(1);
    expect(Object.keys(a.frozen.members).sort()).toEqual(["0", "1"]);
    const n = await rpc<{ n: number }[]>(null, `select count(*)::int n from public.capture_rounds where room_id = $1 and status = 'scheduled'`, [roomId]);
    expect(n[0].n).toBe(1);
    // Settings are frozen during a countdown.
    expect(await rpcError(GUEST, `select public.update_room_settings($1, '{"shared_filter_id":"noir"}'::jsonb)`, [roomId])).toContain("capture_in_progress");
    await rpc(HOST, `select public.finish_capture($1, 'completed')`, [a.id]);
    const ready = await rpc<{ ready: boolean }[]>(null, `select ready from public.room_members where room_id = $1`, [roomId]);
    expect(ready.every((r) => !r.ready)).toBe(true);
  });

  it("a retake creates a new attempt for the same shot", async () => {
    await rpc(HOST, `select public.set_ready($1, true)`, [roomId]);
    await rpc(GUEST, `select public.set_ready($1, true)`, [roomId]);
    const [r] = await rpc<{ shot_index: number; attempt: number; id: string }[]>(HOST, `select * from public.schedule_capture($1, 0)`, [roomId]);
    expect(r).toMatchObject({ shot_index: 0, attempt: 2 });
    await rpc(GUEST, `select public.finish_capture($1, 'failed')`, [r.id]);
  });

  it("guests may change shared filters but not the timer", async () => {
    await rpc(GUEST, `select public.update_room_settings($1, '{"shared_filter_id":"noir","shared_strength":60}'::jsonb)`, [roomId]);
    expect(await rpcError(GUEST, `select public.update_room_settings($1, '{"countdown_seconds":5}'::jsonb)`, [roomId])).toContain("host_only");
    expect(await rpcError(OTHER, `select public.set_ready($1, true)`, [roomId])).toContain("not_a_member");
  });

  it("rotation invalidates the old link atomically; members who joined stay", async () => {
    const [fresh] = await create(HOST, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    const rows = await rpc<{ rotate_invite: string }[]>(HOST, `select public.rotate_invite($1)`, [fresh.room_id]);
    const newToken = rows[0].rotate_invite;
    expect(newToken).not.toBe(fresh.invite_token);
    expect(await rpcError(GUEST, `select public.accept_invite($1)`, [fresh.invite_token])).toContain("invite_replaced");
    const insp = await rpc<{ inspect_invite: { status: string } }[]>(GUEST, `select public.inspect_invite($1)`, [newToken]);
    expect(insp[0].inspect_invite.status).toBe("valid");
    expect(await rpcError(GUEST, `select public.rotate_invite($1)`, [fresh.room_id])).toContain("not_a_member");
  });

  it("ended and expired rooms refuse joins", async () => {
    const [r] = await create(HOST, "cccccccc-cccc-4ccc-8ccc-cccccccccccc");
    await rpc(HOST, `select public.end_room($1)`, [r.room_id]);
    expect(await rpcError(GUEST, `select public.accept_invite($1)`, [r.invite_token])).toContain("room_ended");
    const [e] = await create(HOST, "dddddddd-dddd-4ddd-8ddd-dddddddddddd");
    await db.query(`update public.rooms set expires_at = now() - interval '1 minute' where id = $1`, [e.room_id]);
    expect(await rpcError(GUEST, `select public.accept_invite($1)`, [e.invite_token])).toContain("invite_expired");
    const insp = await rpc<{ inspect_invite: { status: string } }[]>(GUEST, `select public.inspect_invite($1)`, [e.invite_token]);
    expect(insp[0].inspect_invite.status).toBe("expired");
  });

  it("blocks are enforced at admission", async () => {
    const [r] = await create(HOST, "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee");
    await db.query(`insert into public.blocks (blocker_id, blocked_id) values ($1, $2)`, [HOST, OTHER]);
    expect(await rpcError(OTHER, `select public.accept_invite($1)`, [r.invite_token])).toContain("blocked");
  });

  it("adult consent: one person cannot consent for the other; capture needs both", async () => {
    await db.query(`update public.app_config set value = 'true'::jsonb where key = 'adult_private_enabled'`);
    await db.query(`insert into public.age_eligibility (user_id, provider, verified_at, expires_at) values ($1,'test',now(),now()+interval '1 day'), ($2,'test',now(),now()+interval '1 day')`, [HOST, GUEST]);
    const [r] = await create(HOST, "ffffffff-ffff-4fff-8fff-ffffffffffff", "strip3", "adult");
    expect(await rpcError(GUEST, `select public.accept_invite($1, false)`, [r.invite_token])).toContain("adult_ack_required");
    await rpc(GUEST, `select public.accept_invite($1, true)`, [r.invite_token]);
    await rpc(HOST, `select public.set_ready($1, true)`, [r.room_id]);
    await rpc(GUEST, `select public.set_ready($1, true)`, [r.room_id]);
    await rpc(HOST, `select public.set_consent($1, 'capture', '0', true)`, [r.room_id]);
    expect(await rpcError(HOST, `select * from public.schedule_capture($1, 0)`, [r.room_id])).toContain("capture_consent_required");
    const consents = await rpc<{ user_id: string }[]>(null, `select user_id from public.consents where room_id = $1 and purpose = 'capture'`, [r.room_id]);
    expect(consents.map((c) => c.user_id)).toEqual([HOST]); // granted only for the caller
    await rpc(GUEST, `select public.set_consent($1, 'capture', '0', true)`, [r.room_id]);
    const [round] = await rpc<{ id: string }[]>(HOST, `select * from public.schedule_capture($1, 0)`, [r.room_id]);
    await rpc(HOST, `select public.finish_capture($1, 'completed')`, [round.id]);
    // Fresh capture agreement required for the next attempt.
    const left = await rpc<{ n: number }[]>(null, `select count(*)::int n from public.consents where room_id = $1 and purpose = 'capture' and withdrawn_at is null`, [r.room_id]);
    expect(left[0].n).toBe(0);
    // Withdraw-all clears live media consent.
    await rpc(HOST, `select public.set_consent($1, 'live_media', '', true)`, [r.room_id]);
    await rpc(HOST, `select public.withdraw_all_consent($1)`, [r.room_id]);
    const live = await rpc<{ n: number }[]>(null, `select count(*)::int n from public.consents where room_id = $1 and purpose = 'live_media' and withdrawn_at is null`, [r.room_id]);
    expect(live[0].n).toBe(0);
    await db.query(`update public.app_config set value = 'false'::jsonb where key = 'adult_private_enabled'`);
  });

  it("RLS: outsiders cannot enumerate rooms or read invite digests; members can read their room", async () => {
    await db.query(`grant usage on schema public to authenticated`);
    const outsider = await as(OTHER, async () => {
      await db.exec(`set role authenticated`);
      try {
        const rooms = (await db.query(`select id from public.rooms where id = $1`, [roomId])).rows;
        let digestErr = "";
        try { await db.query(`select token_digest from public.room_invites`); } catch (e) { digestErr = (e as Error).message; }
        return { rooms, digestErr };
      } finally { await db.exec(`reset role`); }
    }) as { rooms: unknown[]; digestErr: string };
    expect(outsider.rooms).toHaveLength(0);
    expect(outsider.digestErr).toMatch(/permission denied/);

    const member = await as(GUEST, async () => {
      await db.exec(`set role authenticated`);
      try { return (await db.query(`select id from public.rooms where id = $1`, [roomId])).rows; } finally { await db.exec(`reset role`); }
    }) as unknown[];
    expect(member).toHaveLength(1);
  });

  it("Realtime topics are limited to room members", async () => {
    const check = (u: string, topic: string) => rpc<{ ok: boolean }[]>(u, `select public.can_use_room_topic($1) ok`, [topic]);
    expect((await check(GUEST, `room:${roomId}`))[0].ok).toBe(true);
    expect((await check(OTHER, `room:${roomId}`))[0].ok).toBe(false);
    expect((await check(GUEST, `room:not-a-uuid`))[0].ok).toBe(false);
  });

  it("group booth: up to 5 people, lowest free position, everyone must be ready", async () => {
    const [g] = await create(HOST, "abababab-abab-4bab-8bab-abababababab", "grid6", "standard", 5);
    for (const u of [GUEST, P4, P5, P7]) await rpc(u, `select public.accept_invite($1)`, [g.invite_token]);
    expect(await rpcError(P6, `select public.accept_invite($1)`, [g.invite_token])).toContain("room_full");
    const pos = await rpc<{ position: number }[]>(null, `select position from public.room_members where room_id = $1 order by position`, [g.room_id]);
    expect(pos.map((p) => p.position)).toEqual([0, 1, 2, 3, 4]);
    for (const u of [HOST, GUEST, P4, P5]) await rpc(u, `select public.set_ready($1, true)`, [g.room_id]);
    expect(await rpcError(HOST, `select * from public.schedule_capture($1, 5)`, [g.room_id])).toContain("not_ready");
    await rpc(P7, `select public.set_ready($1, true)`, [g.room_id]);
    const [round] = await rpc<{ id: string; frozen: { positions: number[] } }[]>(HOST, `select * from public.schedule_capture($1, 5)`, [g.room_id]);
    expect(round.frozen.positions).toEqual([0, 1, 2, 3, 4]);
    await rpc(HOST, `select public.finish_capture($1, 'cancelled')`, [round.id]);
    // The host can remove someone; their position is reused by the next person.
    expect(await rpcError(GUEST, `select public.remove_member($1, $2)`, [g.room_id, P4])).toContain("host_only");
    await rpc(HOST, `select public.remove_member($1, $2)`, [g.room_id, P4]);
    expect(await rpcError(HOST, `select public.update_room_settings($1, '{"max_members":3}'::jsonb)`, [g.room_id])).toContain("group_too_small");
    await rpc(P6, `select public.accept_invite($1)`, [g.invite_token]);
    const p6 = await rpc<{ position: number }[]>(null, `select position from public.room_members where room_id = $1 and user_id = $2`, [g.room_id, P6]);
    expect(p6[0].position).toBe(2);
    const mine = await rpc<{ room_id: string; member_count: number; max_members: number }[]>(GUEST, `select * from public.my_rooms()`);
    expect(mine.find((r) => r.room_id === g.room_id)).toMatchObject({ member_count: 5, max_members: 5 });
  });

  it("blocking someone in a group: a guest who blocks leaves; they can't rejoin", async () => {
    const [g] = await create(HOST, "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd", "strip3", "standard", 4);
    for (const u of [GUEST, P4]) await rpc(u, `select public.accept_invite($1)`, [g.invite_token]);
    await rpc(GUEST, `select public.block_member($1, $2, 'rude')`, [g.room_id, P4]);
    const left = await rpc<{ user_id: string }[]>(null, `select user_id from public.room_members where room_id = $1 order by position`, [g.room_id]);
    expect(left.map((m) => m.user_id)).toEqual([HOST, P4]);
    expect(await rpcError(GUEST, `select public.accept_invite($1)`, [g.invite_token])).toContain("blocked");
  });

  it("adult private rooms are always exactly two people", async () => {
    await db.query(`update public.app_config set value = 'true'::jsonb where key = 'adult_private_enabled'`);
    const [r] = await create(HOST, "efefefef-efef-4fef-8fef-efefefefefef", "strip3", "adult", 5);
    const rows = await rpc<{ max_members: number }[]>(null, `select max_members from public.rooms where id = $1`, [r.room_id]);
    expect(rows[0].max_members).toBe(2);
    expect(await rpcError(HOST, `select public.update_room_settings($1, '{"max_members":3}'::jsonb)`, [r.room_id])).toContain("adult_pair_only");
    await db.query(`update public.app_config set value = 'false'::jsonb where key = 'adult_private_enabled'`);
  });

  it("profiles: a user edits only their own name and avatar", async () => {
    await db.query(`grant usage on schema public to authenticated`);
    const res = await as(GUEST, async () => {
      await db.exec(`set role authenticated`);
      try {
        await db.query(`update public.profiles set display_name = 'Migo', avatar = '🐱' where id = $1`, [GUEST]);
        const other = await db.query(`update public.profiles set display_name = 'hacked' where id = $1`, [HOST]);
        return other.affectedRows;
      } finally { await db.exec(`reset role`); }
    });
    expect(res).toBe(0);
    const rows = await rpc<{ id: string; display_name: string; avatar: string }[]>(null, `select id, display_name, avatar from public.profiles where id in ($1, $2) order by display_name`, [HOST, GUEST]);
    expect(rows).toEqual([{ id: GUEST, display_name: "Migo", avatar: "🐱" }, { id: HOST, display_name: "Ria", avatar: "♡" }]);
  });

  it("guest leaving frees the seat; my_rooms lists only active rooms for the caller", async () => {
    const before = await rpc<{ room_id: string }[]>(GUEST, `select * from public.my_rooms()`);
    expect(before.some((r) => r.room_id === roomId)).toBe(true);
    await rpc(GUEST, `select public.leave_room($1)`, [roomId]);
    const after = await rpc<{ room_id: string }[]>(GUEST, `select * from public.my_rooms()`);
    expect(after.some((r) => r.room_id === roomId)).toBe(false);
    expect(await rpcError(HOST, `select public.leave_room($1)`, [roomId])).toContain("host_must_end");
  });
});
