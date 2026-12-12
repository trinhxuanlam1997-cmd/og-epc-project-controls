/** Password policy and sign-in lockout (pure). */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

const COMMON = new Set(["password", "password1", "password123", "123456789", "1234567890", "qwertyuiop", "admin12345", "letmein123", "welcome123", "changeme123"]);

/** Problems with a new password (empty = acceptable). The password itself is never logged. */
export function passwordProblems(password: string, email?: string | null): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) problems.push(`at least ${PASSWORD_MIN_LENGTH} characters`);
  if (password.length > PASSWORD_MAX_LENGTH) problems.push(`at most ${PASSWORD_MAX_LENGTH} characters`);
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) problems.push("letters and digits");
  if (/^\s|\s$/.test(password)) problems.push("no leading or trailing spaces");
  if (COMMON.has(password.toLowerCase())) problems.push("not a common password");
  const local = email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 3 && password.toLowerCase().includes(local)) problems.push("must not contain your e-mail name");
  return problems;
}

export function passwordError(password: string, email?: string | null): string | null {
  const p = passwordProblems(password, email);
  return p.length ? `The password must have: ${p.join(", ")}.` : null;
}

export const LOCKOUT = { maxFailures: 5, windowMinutes: 15 } as const;

/**
 * Sign-in lockout: `maxFailures` failed attempts within `windowMinutes` (counted since the last
 * successful sign-in) lock the account until the oldest of them leaves the window.
 * Returns the time the lock ends, or null when not locked.
 */
export function lockedUntil(failures: readonly Date[], lastSuccess: Date | null, now: Date, policy: { maxFailures: number; windowMinutes: number } = LOCKOUT): Date | null {
  const windowStart = now.getTime() - policy.windowMinutes * 60_000;
  const recent = failures
    .map((d) => d.getTime())
    .filter((t) => t > windowStart && (!lastSuccess || t > lastSuccess.getTime()))
    .sort((a, b) => a - b);
  if (recent.length < policy.maxFailures) return null;
  const oldestCounted = recent[recent.length - policy.maxFailures]!;
  return new Date(oldestCounted + policy.windowMinutes * 60_000);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function normaliseEmail(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const e = v.trim().toLowerCase();
  return e.length <= 254 && EMAIL.test(e) ? e : null;
}
