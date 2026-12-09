"use client";
import type { User } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { NotConfigured } from "./AuthShell";
import { useUser } from "./useUser";
import { supabaseConfigured } from "@/lib/env";

export function RequireUser({ next, children }: { next: string; children: (user: User) => React.ReactNode }) {
  const { loading, user } = useUser();
  const router = useRouter();
  useEffect(() => {
    if (!loading && !user && supabaseConfigured()) router.replace(`/login?next=${encodeURIComponent(next)}`);
  }, [loading, user, next, router]);
  if (!supabaseConfigured()) return <div className="mx-auto max-w-md p-6"><NotConfigured /></div>;
  if (loading || !user) return <p role="status" className="p-10 text-center text-ink-soft">Loading…</p>;
  return <>{children(user)}</>;
}
