"use client";
import type { User } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { supabaseConfigured } from "@/lib/env";
import { getBrowserSupabase } from "@/lib/supabase/client";

export function useUser() {
  const [state, setState] = useState<{ loading: boolean; user: User | null }>(() => ({ loading: supabaseConfigured(), user: null }));
  useEffect(() => {
    if (!supabaseConfigured()) return;
    const sb = getBrowserSupabase();
    let alive = true;
    sb.auth.getUser().then(({ data }) => alive && setState({ loading: false, user: data.user }));
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => alive && setState({ loading: false, user: s?.user ?? null }));
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);
  return state;
}
