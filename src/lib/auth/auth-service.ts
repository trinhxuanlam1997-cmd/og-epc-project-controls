/**
 * Provider-independent authentication actions used by the /api/auth routes.
 * Local provider: PGlite stand-in (src/lib/auth/local-auth.ts). Supabase provider: Supabase Auth.
 * Lockout and the security log are applied the same way for both. Server-only.
 */
import "server-only";
import { cookies } from "next/headers";
import { getDatabase } from "@/lib/db";
import { normaliseEmail, passwordError } from "@/lib/domain/security/password-policy";
import { assertLocalAuthAllowed, authProviderKind, SESSION_COOKIE } from "./config";
import type { SessionUser } from "./current-user";
import { AuthError, changeLocalPassword, listLocalSessions, loginLockedUntil, requestLocalPasswordReset, resetLocalPassword, revokeLocalSessions, signInLocal, signOutLocal, type SessionInfo } from "./local-auth";
import { logSecurityEvent, type RequestMeta } from "./security-log";
import { supabaseExchangeCode, supabaseRequestReset, supabaseSignIn, supabaseSignOut, supabaseUpdatePassword, supabaseVerifyRecoveryToken } from "./supabase-auth";

export { AuthError };

async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: expiresAt });
}

export async function signIn(email: unknown, password: unknown, meta: RequestMeta): Promise<void> {
  const db = await getDatabase();
  if (authProviderKind() === "local") {
    assertLocalAuthAllowed();
    const s = await signInLocal(db, email, password, meta);
    await setSessionCookie(s.token, s.expiresAt);
    return;
  }
  const e = normaliseEmail(email);
  if (!e || typeof password !== "string") throw new AuthError("Invalid e-mail or password.", "INVALID_CREDENTIALS");
  const locked = await loginLockedUntil(db, e);
  if (locked) {
    await logSecurityEvent(db, { event: "LOGIN_FAILED", email: e, success: false, details: { reason: "locked" } }, meta);
    throw new AuthError(`Too many failed attempts. Try again after ${locked.toISOString().slice(11, 16)} UTC.`, "LOCKED");
  }
  const user = await supabaseSignIn(e, password);
  const active = user ? (await db.query<{ is_active: boolean }>("select is_active from public.user_profiles where id = $1", [user.id])).rows[0]?.is_active !== false : false;
  if (!user || !active) {
    if (user) await supabaseSignOut("local");
    await logSecurityEvent(db, { event: "LOGIN_FAILED", email: e, userId: user?.id, success: false, details: { reason: user ? "inactive" : "rejected_by_supabase" } }, meta);
    throw new AuthError("Invalid e-mail or password.", "INVALID_CREDENTIALS");
  }
  await logSecurityEvent(db, { event: "LOGIN", email: e, userId: user.id }, meta);
}

export async function signOut(meta: RequestMeta, user: SessionUser | null): Promise<void> {
  const db = await getDatabase();
  if (authProviderKind() === "local") {
    const store = await cookies();
    await signOutLocal(db, store.get(SESSION_COOKIE)?.value, meta);
    store.delete(SESSION_COOKIE);
    return;
  }
  await supabaseSignOut("local");
  if (user) await logSecurityEvent(db, { event: "LOGOUT", userId: user.id, email: user.email }, meta);
}

/**
 * Always answers the same way (no account enumeration). Local provider: there is no mail server,
 * so the link is written to the server console (development only).
 */
export async function requestPasswordReset(email: unknown, origin: string, meta: RequestMeta): Promise<void> {
  const db = await getDatabase();
  if (authProviderKind() === "local") {
    const r = await requestLocalPasswordReset(db, email, meta);
    if (r) console.info(`[local auth] Password reset link for ${r.email} (valid 60 min): ${origin}/reset-password?token=${r.token}`);
    return;
  }
  const e = normaliseEmail(email);
  if (!e) throw new AuthError("Enter a valid e-mail address.", "INVALID_INPUT");
  await supabaseRequestReset(e, `${origin}/auth/callback?next=/reset-password`);
  await logSecurityEvent(db, { event: "PASSWORD_RESET_REQUESTED", email: e }, meta);
}

/** Local: token from the link. Supabase: the recovery link already signed the user in. */
export async function resetPassword(token: unknown, password: unknown, meta: RequestMeta, user: SessionUser | null): Promise<void> {
  const db = await getDatabase();
  if (authProviderKind() === "local") return resetLocalPassword(db, token, password, meta);
  if (!user) throw new AuthError("The reset link is invalid or has expired.", "INVALID_TOKEN");
  if (typeof password !== "string") throw new AuthError("Enter a new password.", "INVALID_INPUT");
  const weak = passwordError(password, user.email);
  if (weak) throw new AuthError(weak, "WEAK_PASSWORD");
  if (!(await supabaseUpdatePassword(password))) throw new AuthError("The password could not be changed.", "INVALID_TOKEN");
  await supabaseSignOut("others");
  await logSecurityEvent(db, { event: "PASSWORD_RESET", userId: user.id, email: user.email }, meta);
}

export async function changePassword(user: SessionUser, current: unknown, next: unknown, meta: RequestMeta): Promise<void> {
  const db = await getDatabase();
  if (authProviderKind() === "local") return changeLocalPassword(db, user.id, current, next, user.sessionId, meta);
  if (typeof current !== "string" || typeof next !== "string") throw new AuthError("Enter the current and the new password.", "INVALID_INPUT");
  if (!(await supabaseSignIn(user.email, current))) throw new AuthError("The current password is not correct.", "INVALID_CREDENTIALS");
  const weak = passwordError(next, user.email);
  if (weak) throw new AuthError(weak, "WEAK_PASSWORD");
  if (!(await supabaseUpdatePassword(next))) throw new AuthError("The password could not be changed.", "INVALID_INPUT");
  await supabaseSignOut("others");
  await logSecurityEvent(db, { event: "PASSWORD_CHANGED", userId: user.id, email: user.email }, meta);
}

export async function listSessions(user: SessionUser): Promise<SessionInfo[] | null> {
  if (authProviderKind() !== "local") return null; // Supabase manages its sessions; only "sign out others" is offered
  return listLocalSessions(await getDatabase(), user.id, user.sessionId);
}

export async function revokeSessions(user: SessionUser, which: string, meta: RequestMeta): Promise<void> {
  const db = await getDatabase();
  if (authProviderKind() === "local") {
    await revokeLocalSessions(db, user.id, which, user.sessionId, meta);
    return;
  }
  await supabaseSignOut(which === "all" ? "global" : "others");
  await logSecurityEvent(db, { event: "SESSION_REVOKED", userId: user.id, details: { scope: which } }, meta);
}

export const exchangeRecoveryCode = supabaseExchangeCode;
export const verifyRecoveryToken = supabaseVerifyRecoveryToken;
