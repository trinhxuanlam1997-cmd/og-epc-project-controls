/** Authentication configuration (server-side). */
export type AuthProviderKind = "supabase" | "local";

/**
 * Supabase Auth is used as soon as the project URL and anon key are configured; otherwise the
 * local stand-in (PGlite development database) – refused in production unless explicitly allowed.
 */
export function authProviderKind(): AuthProviderKind {
  return process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ? "supabase" : "local";
}

export function assertLocalAuthAllowed(): void {
  if (process.env.DATABASE_URL) {
    throw new Error("Local authentication only works with the local development database. With DATABASE_URL (Supabase) configure Supabase Auth: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  }
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_AUTH !== "true") {
    throw new Error("Local authentication is disabled in production. Configure Supabase Auth (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY) or set ALLOW_LOCAL_AUTH=true for a local preview.");
  }
}

/** HttpOnly cookie holding the local session token (only its SHA-256 hash is stored). */
export const SESSION_COOKIE = "epc_session";

export const SESSION_POLICY = {
  /** Session ends after this inactivity. */
  idleHours: 8,
  /** Session ends at the latest after this time, whatever the activity. */
  absoluteHours: 7 * 24,
  /** last_seen_at is refreshed at most this often. */
  touchMinutes: 5,
} as const;

export const RESET_TOKEN_MINUTES = 60;

export const PUBLIC_PATHS = ["/login", "/forgot-password", "/reset-password", "/auth/callback"] as const;
