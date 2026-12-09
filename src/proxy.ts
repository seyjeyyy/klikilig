import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * 1. Refresh Supabase auth cookies on navigation.
 * 2. If a confirmation link lands on "/" (Supabase falls back to the Site URL
 *    when a redirect is not allow-listed), forward it to /auth/confirm instead
 *    of silently showing the public landing page.
 */
export async function proxy(request: NextRequest) {
  const url = request.nextUrl;
  if (url.pathname === "/" && (url.searchParams.has("token_hash") || url.searchParams.has("code"))) {
    const dest = url.clone();
    dest.pathname = "/auth/confirm";
    return NextResponse.redirect(dest);
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  let response = NextResponse.next({ request });
  if (!supabaseUrl || !key) return response;

  const supabase = createServerClient(supabaseUrl, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|svg|webp|ico|txt|xml)$).*)"],
};
