import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { supabaseConfigured } from "@/lib/env";
import { getServerSupabase } from "@/lib/supabase/server";

/**
 * Short-lived TURN credentials using the TURN REST API convention
 * (coturn `use-auth-secret` / `static-auth-secret`, also supported by many hosted TURN services):
 *   username   = "<unix-expiry>:<opaque-user-ref>"
 *   credential = base64(HMAC-SHA1(TURN_SHARED_SECRET, username))
 * The long-term secret never leaves the server.
 */
export async function GET() {
  if (!supabaseConfigured()) return NextResponse.json({ status: "error", error: "not_configured" }, { status: 503 });
  const supabase = await getServerSupabase();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const stun = (process.env.STUN_URLS ?? "stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302")
    .split(",").map((s) => s.trim()).filter(Boolean);
  const iceServers: RTCIceServer[] = [{ urls: stun }];
  const secret = process.env.TURN_SHARED_SECRET;
  const turnUrls = (process.env.TURN_URLS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const ttl = Math.min(Number(process.env.TURN_TTL_SECONDS ?? 3600) || 3600, 86400);
  let relay = false;
  if (secret && turnUrls.length) {
    const expiry = Math.floor(Date.now() / 1000) + ttl;
    const ref = createHmac("sha256", secret).update(data.user.id).digest("hex").slice(0, 16);
    const username = `${expiry}:${ref}`;
    const credential = createHmac("sha1", secret).update(username).digest("base64");
    iceServers.push({ urls: turnUrls, username, credential });
    relay = true;
  }
  return NextResponse.json({ iceServers, relay, ttl }, { headers: { "Cache-Control": "private, no-store" } });
}
