import { NextResponse, type NextRequest } from "next/server";
import { CONTINUATION_COOKIE, decodeContinuation, isInviteToken } from "@/lib/continuation";
import { codeFromError } from "@/lib/errors";
import { supabaseConfigured } from "@/lib/env";
import { getServerSupabase } from "@/lib/supabase/server";

const noStore = { "Cache-Control": "private, no-store" };

/** "Join this room": redeem the invitation and claim the guest seat atomically (in SQL). */
export async function POST(request: NextRequest) {
  if (!supabaseConfigured()) return NextResponse.json({ status: "error", error: "not_configured" }, { status: 503 });
  const body = await request.json().catch(() => ({}));
  const cont = decodeContinuation(request.cookies.get(CONTINUATION_COOKIE)?.value);
  const token = isInviteToken(body?.token) ? (body.token as string) : cont?.kind === "invite" ? cont.token : null;
  if (!token) return NextResponse.json({ error: "invite_invalid" }, { status: 400, headers: noStore });

  const supabase = await getServerSupabase();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "not_authenticated" }, { status: 401, headers: noStore });

  const { data, error } = await supabase.rpc("accept_invite", {
    p_token: token,
    p_adult_acknowledged: body?.adultAcknowledged === true,
  });
  if (error) {
    return NextResponse.json({ error: codeFromError(error) }, { status: 409, headers: noStore });
  }
  const res = NextResponse.json({ roomId: data as string }, { headers: noStore });
  res.cookies.delete(CONTINUATION_COOKIE);
  return res;
}
