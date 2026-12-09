import { NextResponse, type NextRequest } from "next/server";
import {
  CONTINUATION_COOKIE, CONTINUATION_MAX_AGE, continuationCookieOptions, decodeContinuation, encodeContinuation,
  isInviteToken, type CreateDraft,
} from "@/lib/continuation";

const noStore = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  const c = decodeContinuation(request.cookies.get(CONTINUATION_COOKIE)?.value);
  if (!c) return NextResponse.json({ kind: null }, { headers: noStore });
  // Never echo the invite secret back to the page.
  if (c.kind === "invite") return NextResponse.json({ kind: "invite" }, { headers: noStore });
  return NextResponse.json({ kind: "create", draft: c.draft }, { headers: noStore });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const exp = Date.now() + CONTINUATION_MAX_AGE * 1000;
  let value: string | null = null;
  if (body?.kind === "invite" && isInviteToken(body.token)) {
    value = encodeContinuation({ kind: "invite", token: body.token, exp });
  } else if (body?.kind === "create" && body.draft) {
    const draft = body.draft as CreateDraft;
    const candidate = encodeContinuation({ kind: "create", draft, exp });
    const clean = decodeContinuation(candidate);
    if (clean) value = encodeContinuation(clean);
  }
  if (!value) return NextResponse.json({ ok: false }, { status: 400, headers: noStore });
  const res = NextResponse.json({ ok: true }, { headers: noStore });
  res.cookies.set(CONTINUATION_COOKIE, value, continuationCookieOptions(request.nextUrl.protocol === "https:"));
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true }, { headers: noStore });
  res.cookies.delete(CONTINUATION_COOKIE);
  return res;
}
