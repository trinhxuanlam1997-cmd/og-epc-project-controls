/**
 * The signed-in user of the current request, validated on the server for every request:
 * local sessions against auth.local_sessions, Supabase sessions with auth.getUser().
 * Inactive users have no session. Server-only.
 */
import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { databaseKind, getDatabase } from "@/lib/db";
import type { AppUser, Database } from "@/lib/db/types";
import { ROLE_LABEL, type ProjectRole } from "@/lib/domain/security/permissions";
import { assertLocalAuthAllowed, authProviderKind, SESSION_COOKIE } from "./config";
import { validateLocalSession } from "./local-auth";
import { supabaseUser } from "./supabase-auth";

export interface SessionUser extends AppUser {
  isSuperAdmin: boolean;
  /** Local session id (null with Supabase Auth). */
  sessionId: string | null;
}

/** Profile of an auth user, or null when the user is unknown or inactive. */
export async function loadSessionUser(db: Database, userId: string, sessionId: string | null): Promise<SessionUser | null> {
  const r = await db.query<{ email: string; full_name: string; is_super_admin: boolean; is_active: boolean; roles: string[] | null }>(
    `select p.email, p.full_name, p.is_super_admin, p.is_active,
            (select array_agg(distinct m.role::text) from public.project_members m where m.user_id = p.id) as roles
       from public.user_profiles p where p.id = $1`,
    [userId],
  );
  const p = r.rows[0];
  if (!p || !p.is_active) return null;
  const roles = (p.roles ?? []).map((x) => ROLE_LABEL[x as ProjectRole] ?? x);
  return {
    id: userId,
    name: p.full_name,
    email: p.email,
    isSuperAdmin: p.is_super_admin,
    roleLabel: p.is_super_admin ? "Super Admin" : roles.length === 0 ? "No project role" : roles.length <= 2 ? roles.join(" / ") : `${roles.length} project roles`,
    sessionId,
  };
}

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  // Reading the cookies first makes every page that needs the user dynamic (never prerendered).
  const store = await cookies();
  const db = await getDatabase();
  if (authProviderKind() === "supabase") {
    const u = await supabaseUser();
    if (!u) return null;
    // A local development database mirrors the Supabase user (on Supabase the profile trigger did it).
    if (databaseKind() === "local") await db.query(
      "insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3::jsonb) on conflict (id) do nothing",
      [u.id, u.email ?? null, JSON.stringify(u.user_metadata ?? {})],
    );
    return loadSessionUser(db, u.id, null);
  }
  assertLocalAuthAllowed();
  const token = store.get(SESSION_COOKIE)?.value;
  const session = await validateLocalSession(db, token);
  return session ? loadSessionUser(db, session.userId, session.sessionId) : null;
});

/** The signed-in user; redirects to the sign-in page when there is none (API routes answer 401). */
export async function getCurrentUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login?expired=1");
  return user;
}
