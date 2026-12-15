import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * First gate: without a session cookie, pages redirect to the sign-in page and API routes answer
 * 401. The session itself is validated on the server for every request (getCurrentUser + RLS).
 * With Supabase Auth the proxy also refreshes the access token (Server Components cannot write
 * cookies), as recommended by @supabase/ssr.
 */
const PUBLIC_PAGES = ["/login", "/forgot-password", "/reset-password", "/auth/callback", "/auth/confirm"];
const PUBLIC_API = ["/api/auth/login", "/api/auth/forgot", "/api/auth/reset", "/api/health"];

function hasSessionCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((c) => c.name === "epc_session" || (c.name.startsWith("sb-") && c.name.includes("auth-token")));
}

async function refreshSupabaseSession(request: NextRequest, response: NextResponse): Promise<NextResponse> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !request.cookies.getAll().some((c) => c.name.startsWith("sb-"))) return response;
  let res = response;
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        res = NextResponse.next({ request });
        for (const { name, value, options } of list) res.cookies.set(name, value, options);
      },
    },
  });
  await supabase.auth.getUser(); // refreshes the tokens when needed
  return res;
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isPublic = PUBLIC_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`)) || PUBLIC_API.includes(pathname);
  if (!isPublic && !hasSessionCookie(request)) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
    const login = new URL("/login", request.url);
    if (pathname !== "/") login.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(login);
  }
  return refreshSupabaseSession(request, NextResponse.next({ request }));
}

export const config = {
  // Everything except Next.js internals and public files (brand logo, templates, favicon).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/|templates/).*)"],
};
