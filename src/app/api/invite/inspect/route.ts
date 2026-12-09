import { NextResponse, type NextRequest } from "next/server";
import {
  CONTINUATION_COOKIE, CONTINUATION_MAX_AGE, continuationCookieOptions, decodeContinuation, encodeContinuation, isInviteToken,
} from "@/lib/continuation";
import { supabaseConfigured } from "@/lib/env";
import { getServerSupabase } from "@/lib/supabase/server";

const noStore = { "Cache-Control": "private, no-store" };

/**
 * Inspects an invitation without consuming it. A token in the body (from the URL
 * fragment) is stored as a continuation cookie so it survives login/signup; the
 * page clears the fragment only after this succeeds.
 */
export async function POST(request: NextRequest) {
  if (!supabaseConfigured()) return NextResponse.json({ status: "error", error: "not_configured" }, { status: 503 });
  const body = await request.json().catch(() => ({}));
  const fromBody = isInviteToken(body?.token) ? (body.token as string) : null;
  const cont = decodeContinuation(request.cookies.get(CONTINUATION_COOKIE)?.value);
  const token = fromBody ?? (cont?.kind === "invite" ? cont.token : null);
  if (!token) return NextResponse.json({ status: "missing" }, { headers: noStore });

  const supabase = await getServerSupabase();
  const { data, error } = await supabase.rpc("inspect_invite", { p_token: token });
  if (error) return NextResponse.json({ status: "error" }, { status: 502, headers: noStore });
  const result = data as { status: string; [k: string]: unknown };

  const res = NextResponse.json({ ...result, continuation: true }, { headers: noStore });
  if (result.status === "valid" || result.status === "already_member" || result.status === "own_room") {
    res.cookies.set(
      CONTINUATION_COOKIE,
      encodeContinuation({ kind: "invite", token, exp: Date.now() + CONTINUATION_MAX_AGE * 1000 }),
      continuationCookieOptions(request.nextUrl.protocol === "https:"),
    );
  }
  return res;
}
