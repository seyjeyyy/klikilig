import type { NextRequest } from "next/server";
import { handleEmailConfirmation } from "@/lib/auth-confirm";

export async function GET(request: NextRequest) {
  return handleEmailConfirmation(request);
}
