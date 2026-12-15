/**
 * Supabase admin client (service role). The service role key bypasses RLS: it is read from the
 * server-only environment variable SUPABASE_SERVICE_ROLE_KEY (never NEXT_PUBLIC_*), and this module
 * cannot be bundled for the browser ("server-only"). Used only for user administration.
 */
import "server-only";
import { createClient } from "@supabase/supabase-js";

export function supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("User administration on Supabase requires SUPABASE_SERVICE_ROLE_KEY on the server.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * Creates a confirmed auth user. Without a password the account cannot sign in until the user sets
 * one through a set-password link (supabaseRecoveryLink) – no invitation e-mail is sent, so the
 * Super Admin hands the link over through a secure channel (same flow as the local provider).
 */
export async function supabaseCreateUser(email: string, fullName: string, password: string | null): Promise<string> {
  const { data, error } = await supabaseAdmin().auth.admin.createUser({
    email,
    ...(password ? { password } : {}),
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error || !data.user) throw new Error(error?.message ?? "The user could not be created.");
  return data.user.id;
}

/** Blocks / unblocks sign-in at Supabase Auth (the profile flag blocks data access immediately). */
export async function supabaseSetBanned(userId: string, banned: boolean): Promise<void> {
  const { error } = await supabaseAdmin().auth.admin.updateUserById(userId, { ban_duration: banned ? "876000h" : "none" });
  if (error) throw new Error(error.message);
}

/**
 * One-time set-password link that points straight at this site: /auth/confirm verifies the hashed
 * token on the server (verifyOtp) and signs the user in, then /reset-password sets the password.
 * (Supabase's own action_link returns the session in the URL #fragment, which a server never sees.)
 */
export async function supabaseRecoveryLink(email: string, origin: string): Promise<string> {
  const { data, error } = await supabaseAdmin().auth.admin.generateLink({ type: "recovery", email });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) throw new Error(error?.message ?? "No recovery link was generated.");
  return recoveryConfirmUrl(origin, tokenHash);
}

/** URL of the server-side confirmation route for a hashed recovery token. */
export function recoveryConfirmUrl(origin: string, tokenHash: string): string {
  const url = new URL("/auth/confirm", origin);
  url.searchParams.set("token_hash", tokenHash);
  url.searchParams.set("type", "recovery");
  url.searchParams.set("next", "/reset-password");
  return url.toString();
}
