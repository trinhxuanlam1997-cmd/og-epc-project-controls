import { NextResponse } from "next/server";
import { exchangeRecoveryCode } from "@/lib/auth/auth-service";
import { authProviderKind } from "@/lib/auth/config";

/** Supabase Auth redirect (password recovery / invitation): exchanges the code for a session. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next");
  const target = next && /^\/(?!\/)/.test(next) ? next : "/executive-summary";
  if (authProviderKind() !== "supabase" || !code || !(await exchangeRecoveryCode(code))) {
    return NextResponse.redirect(new URL("/login?error=link", url.origin));
  }
  return NextResponse.redirect(new URL(target, url.origin));
}
