import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "@/lib/env";

/** Privileged client. Server-only; requires SUPABASE_SECRET_KEY. */
export function getAdminSupabase() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) return null;
  return createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Server-side flag for adult private mode. The DB flag (app_config) must also be on. */
export function adultModeServerEnabled(): boolean {
  return process.env.ADULT_PRIVATE_ENABLED === "true";
}
