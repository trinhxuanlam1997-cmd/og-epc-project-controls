import { NextResponse } from "next/server";
import { verifyRecoveryToken } from "@/lib/auth/auth-service";
import { authProviderKind } from "@/lib/auth/config";

/**
 * Set-password link (Supabase): verifies the hashed one-time recovery token on the server, which
 * signs the user in, then opens the page that sets the password. Invalid / used / expired → login.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const next = url.searchParams.get("next");
  const target = next && /^\/(?!\/)/.test(next) ? next : "/reset-password";
  if (authProviderKind() !== "supabase" || type !== "recovery" || !tokenHash || !(await verifyRecoveryToken(tokenHash))) {
    return NextResponse.redirect(new URL("/login?error=link", url.origin));
  }
  return NextResponse.redirect(new URL(target, url.origin));
}
