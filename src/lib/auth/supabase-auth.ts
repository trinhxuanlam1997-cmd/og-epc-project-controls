/**
 * Supabase Auth provider (used when NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY are set).
 * Sessions live in Supabase's HttpOnly cookies managed by @supabase/ssr; the server always validates
 * the user with auth.getUser() (never trusts the cookie content alone). Server-only.
 */
import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export async function supabaseServerClient() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Server Components cannot set cookies; the proxy / route handlers refresh them.
        }
      },
    },
  });
}

export async function supabaseUser(): Promise<User | null> {
  const supabase = await supabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  return error ? null : data.user;
}

export async function supabaseSignIn(email: string, password: string): Promise<User | null> {
  const supabase = await supabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  return error ? null : data.user;
}

export async function supabaseSignOut(scope: "local" | "others" | "global" = "local"): Promise<void> {
  const supabase = await supabaseServerClient();
  await supabase.auth.signOut({ scope });
}

export async function supabaseRequestReset(email: string, redirectTo: string): Promise<void> {
  const supabase = await supabaseServerClient();
  await supabase.auth.resetPasswordForEmail(email, { redirectTo });
}

/** Sets the password of the signed-in user (after the recovery link created a session). */
export async function supabaseUpdatePassword(password: string): Promise<boolean> {
  const supabase = await supabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password });
  return !error;
}

/** Verifies a hashed recovery token (link from supabaseRecoveryLink) and starts the session. */
export async function supabaseVerifyRecoveryToken(tokenHash: string): Promise<boolean> {
  const supabase = await supabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
  return !error;
}

export async function supabaseExchangeCode(code: string): Promise<boolean> {
  const supabase = await supabaseServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  return !error;
}
