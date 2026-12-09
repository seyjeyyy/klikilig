import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { adultModeServerEnabled, getAdminSupabase } from "@/lib/server/admin";

/**
 * Age-assurance provider callback. Records ONLY the result and its expiry; no identity
 * documents or birthdates are stored. Expected body (signed with AGE_PROVIDER_WEBHOOK_SECRET,
 * hex HMAC-SHA256 of the raw body in the "x-klikilig-signature" header):
 *   { "user_ref": "<supabase user id passed to the provider as reference>",
 *     "result": "verified_adult" | "failed", "valid_until": "<ISO timestamp>" }
 * Adapt the parsing to the chosen provider's documented payload before enabling.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.AGE_PROVIDER_WEBHOOK_SECRET;
  if (!adultModeServerEnabled() || !secret) return NextResponse.json({ error: "not_available" }, { status: 404 });
  const raw = await request.text();
  const sig = request.headers.get("x-klikilig-signature") ?? "";
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: "bad_signature" }, { status: 401 });

  let body: { user_ref?: string; result?: string; valid_until?: string };
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "bad_json" }, { status: 400 }); }
  if (!body.user_ref || !/^[0-9a-f-]{36}$/.test(body.user_ref)) return NextResponse.json({ error: "bad_ref" }, { status: 400 });
  const admin = getAdminSupabase();
  if (!admin) return NextResponse.json({ error: "missing_secret_key" }, { status: 500 });

  if (body.result !== "verified_adult") {
    await admin.from("age_eligibility").delete().eq("user_id", body.user_ref);
    return NextResponse.json({ ok: true });
  }
  const until = body.valid_until ? new Date(body.valid_until) : new Date(Date.now() + 365 * 86400 * 1000);
  if (Number.isNaN(until.getTime())) return NextResponse.json({ error: "bad_expiry" }, { status: 400 });
  const { error } = await admin.from("age_eligibility").upsert({
    user_id: body.user_ref, provider: process.env.AGE_PROVIDER_NAME ?? "provider",
    verified_at: new Date().toISOString(), expires_at: until.toISOString(),
  });
  if (error) return NextResponse.json({ error: "write_failed" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
