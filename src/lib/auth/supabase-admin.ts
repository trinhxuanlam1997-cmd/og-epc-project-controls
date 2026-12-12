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

export async function supabaseCreateUser(email: string, fullName: string, password: string | null): Promise<string> {
  const admin = supabaseAdmin();
  const { data, error } = password
    ? await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } })
    : await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName } });
  if (error || !data.user) throw new Error(error?.message ?? "The user could not be created.");
  return data.user.id;
}

/** Blocks / unblocks sign-in at Supabase Auth (the profile flag blocks data access immediately). */
export async function supabaseSetBanned(userId: string, banned: boolean): Promise<void> {
  const { error } = await supabaseAdmin().auth.admin.updateUserById(userId, { ban_duration: banned ? "876000h" : "none" });
  if (error) throw new Error(error.message);
}

export async function supabaseRecoveryLink(email: string, redirectTo: string): Promise<string> {
  const { data, error } = await supabaseAdmin().auth.admin.generateLink({ type: "recovery", email, options: { redirectTo } });
  if (error || !data.properties?.action_link) throw new Error(error?.message ?? "No recovery link was generated.");
  return data.properties.action_link;
}
