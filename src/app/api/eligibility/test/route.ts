import { NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/server/admin";
import { getServerSupabase } from "@/lib/supabase/server";

/**
 * LOCAL/TEST ONLY eligibility adapter. Disabled in production builds regardless of env.
 * Lets a developer mark their own test account eligible to exercise adult-private flows
 * with synthetic camera input.
 */
export async function POST() {
  if (process.env.NODE_ENV === "production" || process.env.ADULT_TEST_ELIGIBILITY !== "true") {
    return NextResponse.json({ error: "not_available" }, { status: 404 });
  }
  const supabase = await getServerSupabase();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const admin = getAdminSupabase();
  if (!admin) return NextResponse.json({ error: "missing_secret_key" }, { status: 500 });
  const now = new Date();
  const { error } = await admin.from("age_eligibility").upsert({
    user_id: data.user.id, provider: "local-test", verified_at: now.toISOString(),
    expires_at: new Date(now.getTime() + 24 * 3600 * 1000).toISOString(),
  });
  if (error) return NextResponse.json({ error: "write_failed" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
