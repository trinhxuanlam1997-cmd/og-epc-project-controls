/**
 * Local stand-in for Supabase Auth (GoTrue), used with the PGlite development database while no
 * Supabase project is connected. Runs as the database owner, like the Auth server.
 * Same guarantees as Supabase Auth: hashed passwords, opaque session tokens (hash stored),
 * single-use expiring reset tokens, lockout after repeated failures, sessions revoked on reset.
 */
import "server-only";
import type { Database, Queryable } from "@/lib/db/types";
import { lockedUntil, LOCKOUT, normaliseEmail, passwordError } from "@/lib/domain/security/password-policy";
import { RESET_TOKEN_MINUTES, SESSION_POLICY } from "./config";
import { hashPassword, hashToken, newToken, verifyPassword } from "./crypto";
import { logSecurityEvent, type RequestMeta } from "./security-log";

export type AuthErrorCode = "INVALID_CREDENTIALS" | "LOCKED" | "INVALID_TOKEN" | "WEAK_PASSWORD" | "INVALID_INPUT" | "EMAIL_TAKEN";

export class AuthError extends Error {
  constructor(
    message: string,
    readonly code: AuthErrorCode,
  ) {
    super(message);
  }
}

const GENERIC_FAILURE = "Invalid e-mail or password.";
const hours = (h: number) => h * 3_600_000;

interface UserRow {
  id: string;
  email: string;
  encrypted_password: string | null;
  is_active: boolean;
}

async function findUser(tx: Queryable, email: string): Promise<UserRow | null> {
  const r = await tx.query<UserRow>(
    `select u.id, u.email, u.encrypted_password, coalesce(p.is_active, false) as is_active
       from auth.users u left join public.user_profiles p on p.id = u.id
      where lower(u.email) = $1`,
    [email],
  );
  return r.rows[0] ?? null;
}

/** Lock end time from the recent LOGIN_FAILED / LOGIN events of the e-mail address. */
export async function loginLockedUntil(tx: Queryable, email: string, now = new Date()): Promise<Date | null> {
  const r = await tx.query<{ event: string; at: string }>(
    `select event, created_at::text as at from public.security_events
      where lower(email) = $1 and event in ('LOGIN', 'LOGIN_FAILED') and created_at > $2::timestamptz - make_interval(mins => $3)
      order by created_at`,
    [email, now.toISOString(), LOCKOUT.windowMinutes * 2],
  );
  const failures = r.rows.filter((x) => x.event === "LOGIN_FAILED").map((x) => new Date(x.at));
  const lastSuccess = r.rows.filter((x) => x.event === "LOGIN").map((x) => new Date(x.at)).at(-1) ?? null;
  return lockedUntil(failures, lastSuccess, now);
}

export interface LocalSession {
  token: string;
  sessionId: string;
  userId: string;
  expiresAt: Date;
}

async function createSession(tx: Queryable, userId: string, meta: RequestMeta): Promise<LocalSession> {
  const token = newToken();
  const now = Date.now();
  const expiresAt = new Date(now + hours(SESSION_POLICY.absoluteHours));
  const idle = new Date(Math.min(now + hours(SESSION_POLICY.idleHours), expiresAt.getTime()));
  const r = await tx.query<{ id: string }>(
    `insert into auth.local_sessions (user_id, token_hash, idle_expires_at, expires_at, ip_address, user_agent)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [userId, hashToken(token), idle.toISOString(), expiresAt.toISOString(), meta.ip?.slice(0, 100) ?? null, meta.userAgent?.slice(0, 300) ?? null],
  );
  return { token, sessionId: r.rows[0]!.id, userId, expiresAt };
}

export async function signInLocal(db: Database, emailInput: unknown, password: unknown, meta: RequestMeta): Promise<LocalSession> {
  const email = normaliseEmail(emailInput);
  if (!email || typeof password !== "string" || password.length === 0 || password.length > 256) throw new AuthError(GENERIC_FAILURE, "INVALID_CREDENTIALS");
  // Lockout and failure logging are committed even though sign-in fails.
  const locked = await loginLockedUntil(db, email);
  const user = await findUser(db, email);
  if (locked) {
    await logSecurityEvent(db, { event: "LOGIN_FAILED", email, userId: user?.id, success: false, details: { reason: "locked", until: locked.toISOString() } }, meta);
    throw new AuthError(`Too many failed attempts. Try again after ${locked.toISOString().slice(11, 16)} UTC.`, "LOCKED");
  }
  const ok = await verifyPassword(password, user?.encrypted_password);
  if (!user || !ok || !user.is_active) {
    const reason = !user ? "unknown_email" : !ok ? "wrong_password" : "inactive";
    await logSecurityEvent(db, { event: "LOGIN_FAILED", email, userId: user?.id, success: false, details: { reason } }, meta);
    const nowLocked = await loginLockedUntil(db, email);
    if (nowLocked) await logSecurityEvent(db, { event: "ACCOUNT_LOCKED", email, userId: user?.id, success: false, details: { until: nowLocked.toISOString() } }, meta);
    throw new AuthError(GENERIC_FAILURE, "INVALID_CREDENTIALS");
  }
  return db.transaction(async (tx) => {
    const session = await createSession(tx, user.id, meta);
    await tx.query("update auth.users set last_sign_in_at = now() where id = $1", [user.id]);
    await logSecurityEvent(tx, { event: "LOGIN", email, userId: user.id }, meta);
    return session;
  });
}

/** Valid, unrevoked, unexpired session of an active user; refreshes the idle expiry. */
export async function validateLocalSession(db: Database, token: string | null | undefined): Promise<{ userId: string; sessionId: string } | null> {
  if (!token || token.length > 200) return null;
  const r = await db.query<{ id: string; user_id: string; stale: boolean }>(
    `select s.id, s.user_id, s.last_seen_at < now() - make_interval(mins => $2) as stale
       from auth.local_sessions s join public.user_profiles p on p.id = s.user_id and p.is_active
      where s.token_hash = $1 and s.revoked_at is null and s.expires_at > now() and s.idle_expires_at > now()`,
    [hashToken(token), SESSION_POLICY.touchMinutes],
  );
  const s = r.rows[0];
  if (!s) return null;
  if (s.stale) {
    await db.query(
      `update auth.local_sessions set last_seen_at = now(), idle_expires_at = least(now() + make_interval(hours => $2), expires_at) where id = $1`,
      [s.id, SESSION_POLICY.idleHours],
    );
  }
  return { userId: s.user_id, sessionId: s.id };
}

export async function signOutLocal(db: Database, token: string | null | undefined, meta: RequestMeta): Promise<void> {
  if (!token) return;
  const r = await db.query<{ user_id: string }>("update auth.local_sessions set revoked_at = now() where token_hash = $1 and revoked_at is null returning user_id", [hashToken(token)]);
  if (r.rows[0]) await logSecurityEvent(db, { event: "LOGOUT", userId: r.rows[0].user_id }, meta);
}

export interface SessionInfo {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  ip: string | null;
  userAgent: string | null;
  current: boolean;
}

export async function listLocalSessions(db: Database, userId: string, currentSessionId: string | null): Promise<SessionInfo[]> {
  const r = await db.query<{ id: string; created_at: string; last_seen_at: string; expires_at: string; ip_address: string | null; user_agent: string | null }>(
    `select id, created_at::text, last_seen_at::text, least(idle_expires_at, expires_at)::text as expires_at, ip_address, user_agent
       from auth.local_sessions where user_id = $1 and revoked_at is null and expires_at > now() and idle_expires_at > now()
      order by last_seen_at desc`,
    [userId],
  );
  return r.rows.map((s) => ({ id: s.id, createdAt: s.created_at, lastSeenAt: s.last_seen_at, expiresAt: s.expires_at, ip: s.ip_address, userAgent: s.user_agent, current: s.id === currentSessionId }));
}

/** Revokes one session, all other sessions ("others") or every session ("all") of a user. */
export async function revokeLocalSessions(db: Queryable, userId: string, which: string, currentSessionId: string | null, meta: RequestMeta, actorId: string | null = userId): Promise<number> {
  const r =
    which === "all"
      ? await db.query("update auth.local_sessions set revoked_at = now() where user_id = $1 and revoked_at is null", [userId])
      : which === "others"
        ? await db.query("update auth.local_sessions set revoked_at = now() where user_id = $1 and revoked_at is null and id is distinct from $2", [userId, currentSessionId])
        : await db.query("update auth.local_sessions set revoked_at = now() where user_id = $1 and id = $2 and revoked_at is null", [userId, which]);
  const n = r.affectedRows ?? 0;
  if (n > 0) await logSecurityEvent(db, { event: "SESSION_REVOKED", userId, details: { scope: which === "all" || which === "others" ? which : "one", sessions: n, by: actorId } }, meta);
  return n;
}

/**
 * Creates a single-use reset token (only its hash is stored). Returns null for an unknown or
 * inactive address: the caller answers the same way in both cases (no account enumeration).
 */
export async function requestLocalPasswordReset(db: Database, emailInput: unknown, meta: RequestMeta): Promise<{ token: string; email: string } | null> {
  const email = normaliseEmail(emailInput);
  if (!email) throw new AuthError("Enter a valid e-mail address.", "INVALID_INPUT");
  const user = await findUser(db, email);
  await logSecurityEvent(db, { event: "PASSWORD_RESET_REQUESTED", email, userId: user?.id, success: !!user?.is_active }, meta);
  if (!user || !user.is_active) return null;
  const token = newToken();
  await db.query(`insert into auth.local_password_resets (user_id, token_hash, expires_at) values ($1, $2, now() + make_interval(mins => $3))`, [user.id, hashToken(token), RESET_TOKEN_MINUTES]);
  return { token, email: user.email };
}

export async function resetLocalPassword(db: Database, token: unknown, newPassword: unknown, meta: RequestMeta): Promise<void> {
  if (typeof token !== "string" || token.length > 200 || typeof newPassword !== "string") throw new AuthError("The reset link is invalid or has expired.", "INVALID_TOKEN");
  await db.transaction(async (tx) => {
    const r = await tx.query<{ id: string; user_id: string; email: string }>(
      `select r.id, r.user_id, u.email from auth.local_password_resets r join auth.users u on u.id = r.user_id
        where r.token_hash = $1 and r.used_at is null and r.expires_at > now() for update`,
      [hashToken(token)],
    );
    const row = r.rows[0];
    if (!row) throw new AuthError("The reset link is invalid or has expired.", "INVALID_TOKEN");
    const weak = passwordError(newPassword, row.email);
    if (weak) throw new AuthError(weak, "WEAK_PASSWORD");
    await tx.query("update auth.users set encrypted_password = $2 where id = $1", [row.user_id, await hashPassword(newPassword)]);
    await tx.query("update auth.local_password_resets set used_at = now() where user_id = $1 and used_at is null", [row.user_id]);
    await revokeLocalSessions(tx, row.user_id, "all", null, meta);
    await logSecurityEvent(tx, { event: "PASSWORD_RESET", userId: row.user_id, email: row.email }, meta);
  });
}

export async function changeLocalPassword(db: Database, userId: string, currentPassword: unknown, newPassword: unknown, currentSessionId: string | null, meta: RequestMeta): Promise<void> {
  if (typeof currentPassword !== "string" || typeof newPassword !== "string") throw new AuthError("Enter the current and the new password.", "INVALID_INPUT");
  const u = (await db.query<{ email: string; encrypted_password: string | null }>("select email, encrypted_password from auth.users where id = $1", [userId])).rows[0];
  if (!u || !(await verifyPassword(currentPassword, u.encrypted_password))) {
    await logSecurityEvent(db, { event: "PASSWORD_CHANGED", userId, success: false, details: { reason: "wrong_current_password" } }, meta);
    throw new AuthError("The current password is not correct.", "INVALID_CREDENTIALS");
  }
  const weak = passwordError(newPassword, u.email);
  if (weak) throw new AuthError(weak, "WEAK_PASSWORD");
  if (newPassword === currentPassword) throw new AuthError("The new password must be different from the current one.", "WEAK_PASSWORD");
  await db.transaction(async (tx) => {
    await tx.query("update auth.users set encrypted_password = $2 where id = $1", [userId, await hashPassword(newPassword)]);
    await revokeLocalSessions(tx, userId, "others", currentSessionId, meta);
    await logSecurityEvent(tx, { event: "PASSWORD_CHANGED", userId, email: u.email }, meta);
  });
}

/** Creates an auth user (profile created by trigger). Without a password the user must use a reset link. */
export async function createLocalUser(tx: Queryable, input: { email: string; fullName: string; password: string | null }): Promise<string> {
  const exists = await tx.query("select 1 from auth.users where lower(email) = $1", [input.email]);
  if (exists.rows.length) throw new AuthError("A user with this e-mail address already exists.", "EMAIL_TAKEN");
  if (input.password) {
    const weak = passwordError(input.password, input.email);
    if (weak) throw new AuthError(weak, "WEAK_PASSWORD");
  }
  const r = await tx.query<{ id: string }>(
    `insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values (gen_random_uuid(), $1, $2, $3::jsonb) returning id`,
    [input.email, input.password ? await hashPassword(input.password) : null, JSON.stringify({ full_name: input.fullName })],
  );
  return r.rows[0]!.id;
}

/** Admin-issued reset link for another user (e.g. a new account without password). */
export async function issueLocalResetToken(tx: Queryable, userId: string): Promise<string> {
  const token = newToken();
  await tx.query(`insert into auth.local_password_resets (user_id, token_hash, expires_at) values ($1, $2, now() + make_interval(mins => $3))`, [userId, hashToken(token), RESET_TOKEN_MINUTES * 24]);
  return token;
}
