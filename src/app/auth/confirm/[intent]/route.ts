import type { NextRequest } from "next/server";
import { handleEmailConfirmation } from "@/lib/auth-confirm";

export async function GET(request: NextRequest, ctx: { params: Promise<{ intent: string }> }) {
  const { intent } = await ctx.params;
  return handleEmailConfirmation(request, intent);
}
