/** Security events (sign-in, sign-out, password, access denied). Written by the server only. */
import type { Queryable } from "@/lib/db/types";

export type SecurityEventType =
  | "LOGIN" | "LOGIN_FAILED" | "LOGOUT" | "ACCOUNT_LOCKED" | "SESSION_REVOKED"
  | "PASSWORD_RESET_REQUESTED" | "PASSWORD_RESET" | "PASSWORD_CHANGED"
  | "USER_CREATED" | "USER_UPDATED" | "ACCESS_DENIED";

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}
export const NO_META: RequestMeta = { ip: null, userAgent: null };

export interface SecurityEvent {
  event: SecurityEventType;
  userId?: string | null;
  email?: string | null;
  success?: boolean;
  projectId?: string | null;
  details?: Record<string, unknown> | null;
}

/** Runs as the database owner (security_events has no insert policy for API roles). */
export async function logSecurityEvent(db: Queryable, e: SecurityEvent, meta: RequestMeta = NO_META): Promise<void> {
  await db.query(
    `insert into public.security_events (user_id, email, event, success, project_id, ip_address, user_agent, details)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [e.userId ?? null, e.email?.toLowerCase() ?? null, e.event, e.success ?? true, e.projectId ?? null, meta.ip?.slice(0, 100) ?? null, meta.userAgent?.slice(0, 300) ?? null, e.details ? JSON.stringify(e.details) : null],
  );
}
