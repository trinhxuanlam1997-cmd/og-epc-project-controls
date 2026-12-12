import { describe, expect, it } from "vitest";
import { lockedUntil, normaliseEmail, passwordError, passwordProblems } from "./password-policy";
import { canAssignRole, DEFAULT_ROLE_PERMISSIONS, matrixChangeError, type Permission } from "./permissions";

describe("password policy", () => {
  it("length, letters + digits, common passwords, e-mail name", () => {
    expect(passwordProblems("Str0ngPassphrase")).toEqual([]);
    expect(passwordError("short1")).toContain("at least 10 characters");
    expect(passwordProblems("onlyletterslong")).toContain("letters and digits");
    expect(passwordProblems("Password123")).toContain("not a common password");
    expect(passwordProblems("jsmith2026xyz", "jsmith@corp.test")).toContain("must not contain your e-mail name");
    expect(passwordProblems(" padded1234 ")).toContain("no leading or trailing spaces");
    expect(passwordProblems("a1".repeat(70))).toContain("at most 128 characters");
  });

  it("normalises e-mail addresses", () => {
    expect(normaliseEmail("  John.Doe@Corp.Test ")).toBe("john.doe@corp.test");
    expect(normaliseEmail("not-an-email")).toBeNull();
    expect(normaliseEmail(42)).toBeNull();
  });
});

describe("sign-in lockout", () => {
  const now = new Date("2026-12-12T10:00:00Z");
  const ago = (min: number) => new Date(now.getTime() - min * 60_000);
  it("locks after 5 failures within 15 minutes, until the oldest leaves the window", () => {
    expect(lockedUntil([ago(1), ago(2), ago(3), ago(4)], null, now)).toBeNull();
    expect(lockedUntil([ago(1), ago(2), ago(3), ago(4), ago(5)], null, now)).toEqual(new Date(ago(5).getTime() + 15 * 60_000));
    expect(lockedUntil([ago(1), ago(2), ago(3), ago(4), ago(20)], null, now)).toBeNull();
  });
  it("a successful sign-in resets the counter", () => {
    expect(lockedUntil([ago(1), ago(2), ago(3), ago(4), ago(5)], ago(3), now)).toBeNull();
  });
});

describe("roles and permissions", () => {
  it("Client and Viewer never receive write permissions; View Project is always granted", () => {
    expect(matrixChangeError("CLIENT", "EDIT_BASELINE", true)).toMatch(/read-only role/);
    expect(matrixChangeError("VIEWER", "EXPORT_DATA", true)).toBeNull();
    expect(matrixChangeError("PMC", "VIEW_PROJECT", false)).toMatch(/always granted/);
    expect(matrixChangeError("PMC", "APPROVE_REPORTS", true)).toBeNull();
    for (const role of ["CLIENT", "VIEWER"] as const) for (const p of DEFAULT_ROLE_PERMISSIONS[role]) expect(matrixChangeError(role, p, true)).toBeNull();
  });

  it("no privilege escalation through role assignment", () => {
    const pm = { isSuperAdmin: false, permissions: new Set<Permission>(DEFAULT_ROLE_PERMISSIONS.PROJECT_MANAGER) };
    expect(canAssignRole(pm, DEFAULT_ROLE_PERMISSIONS.CLIENT).ok).toBe(true);
    expect(canAssignRole(pm, DEFAULT_ROLE_PERMISSIONS.PLANNING_MANAGER)).toEqual({ ok: false, missing: ["IMPORT_SCHEDULE", "UPDATE_PROGRESS", "EDIT_ACTIVITIES", "EDIT_BASELINE"] });
    expect(canAssignRole({ isSuperAdmin: false, permissions: new Set<Permission>(DEFAULT_ROLE_PERMISSIONS.PLANNING_MANAGER) }, DEFAULT_ROLE_PERMISSIONS.VIEWER)).toEqual({ ok: false, missing: ["MANAGE_USERS"] });
    expect(canAssignRole({ isSuperAdmin: true, permissions: new Set() }, DEFAULT_ROLE_PERMISSIONS.PLANNING_MANAGER).ok).toBe(true);
  });
});
