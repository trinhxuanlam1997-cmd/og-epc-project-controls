/**
 * Phase 10 acceptance – API VALIDATION, AUTHORIZATION COVERAGE, HEADERS, ENVIRONMENT VARIABLES.
 * Static checks over the route handlers + unit checks of the shared HTTP helpers.
 * (Database RLS / authentication flows: supabase/tests/security.test.ts.)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../../../../next.config";
import { handleError, readJsonField, readUpload } from "./http";

const API = "src/app/api";
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p.replace(/\\/g, "/")];
  });
}
const routes = files(API).filter((f) => f.endsWith("/route.ts"));
const source = (f: string) => readFileSync(f, "utf8");

/** Routes that are public by design or check identity inside a dedicated service. */
const PUBLIC_ROUTES: Record<string, string> = {
  "src/app/api/health/route.ts": "liveness probe: no business data",
  "src/app/api/auth/[action]/route.ts": "login / logout / forgot / reset: authenticates itself",
};

describe("acceptance: API security", () => {
  it("there are route handlers to check", () => {
    expect(routes.length).toBeGreaterThan(15);
  });

  it("every non-public route authenticates the caller (getCurrentUser) before doing work", () => {
    const missing = routes.filter((f) => !PUBLIC_ROUTES[f] && !/getCurrentUser\(|requireSuperAdmin\(|getAdminUser\(/.test(source(f)));
    expect(missing).toEqual([]);
  });

  it("every route that writes or exports checks project access on the server (requireAccess) or is Super Admin only", () => {
    const writes = routes.filter((f) => !PUBLIC_ROUTES[f] && /export async function (POST|PUT|PATCH|DELETE)|xlsxResponse\(/.test(source(f)));
    // Reviewed exceptions: the check happens elsewhere, or no project data is touched.
    const REVIEWED: Record<string, string> = {
      "src/app/api/admin/[action]/route.ts": "user-admin-service: requireSuperAdmin / requireAccess(manageMembers) on every action",
      "src/app/api/import/error-report/route.ts": "POST formats issues posted by the browser (no DB); GET uses requireRecordAccess",
    };
    const unchecked = writes.filter((f) => {
      const s = source(f);
      if (REVIEWED[f]) return false;
      if (/requireAccess\(|requireRecordAccess\(|requireSuperAdmin\(/.test(s)) return false;
      // Inspect reads only the uploaded file, never the database.
      if (/nothing is read from or written to the database/i.test(s)) return false;
      return true;
    });
    expect(unchecked).toEqual([]);
    // The admin service really guards every exported write.
    const admin = source("src/lib/services/security/user-admin-service.ts");
    const exported = [...admin.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g)];
    expect(exported.length).toBeGreaterThan(5);
    for (const [, name, body] of exported) expect(body, name).toMatch(/requireSuperAdmin|requireAccess|withUserTransaction/);
  });

  it("errors map to 4xx without leaking internals; unknown errors become a generic 500", async () => {
    const bad = handleError(new SyntaxError("Unexpected token < in JSON at position 0"));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "The request body is not valid JSON." });
    expect(handleError({ code: "42501", message: "new row violates row-level security policy for table activities" }).status).toBe(403);
    expect(handleError(Object.assign(new Error("redirect"), { digest: "NEXT_REDIRECT;replace;/login" })).status).toBe(401);
    const original = console.error;
    console.error = () => {};
    try {
      const hidden = handleError(new Error('relation "public.secret_table" does not exist at postgres://user:pw@host/db'));
      expect(hidden.status).toBe(500);
      expect(JSON.stringify(await hidden.json())).not.toMatch(/secret_table|postgres:|pw@/);
    } finally {
      console.error = original;
    }
  });

  it("upload: only .xlsx / .xer / .xml, bounded name, client path stripped; malformed JSON fields refused", async () => {
    const form = (name: string, size = 10) => {
      const f = new FormData();
      f.set("file", new File([new Uint8Array(size)], name));
      return f;
    };
    await expect(readUpload(new FormData())).rejects.toThrow(/Upload an Excel workbook/);
    await expect(readUpload(form("schedule.xls"))).rejects.toThrow(/Only Excel \(.xlsx\) and Primavera P6/);
    await expect(readUpload(form("schedule.xlsx.exe"))).rejects.toThrow(/Only Excel/);
    expect((await readUpload(form("schedule.XER"))).fileName).toBe("schedule.XER");
    await expect(readUpload(form(`${"a".repeat(300)}.xlsx`))).rejects.toThrow(/longer than 255/);
    await expect(readUpload(form("schedule.xlsx", 20 * 1024 * 1024 + 1))).rejects.toThrow(/larger than 20 MB/);
    expect((await readUpload(form("C:\\Users\\me\\..\\evil\u0000 plan.xlsx"))).fileName).toBe("evil plan.xlsx");
    const f = new FormData();
    f.set("request", "{not json");
    expect(() => readJsonField(f, "request")).toThrow(/not valid JSON/);
  });

  it("upload: gzip-compressed P6 files are decompressed with a hard size limit (no gzip bomb)", async () => {
    const { gzipSync } = await import("node:zlib");
    const { MAX_P6_BYTES } = await import("./http");
    const gz = (name: string, bytes: Uint8Array) => {
      const f = new FormData();
      f.set("file", new File([new Uint8Array(gzipSync(bytes))], name));
      return f;
    };
    const text = new TextEncoder().encode("ERMHDR\t19.12\r\n%E");
    const read = await readUpload(gz("plan.xer", text));
    expect(new TextDecoder().decode(read.bytes)).toBe("ERMHDR\t19.12\r\n%E");
    // 160 MB of zeros compress to ~160 KB: refused once the output passes the limit.
    const bomb = new Uint8Array(MAX_P6_BYTES + 10 * 1024 * 1024);
    await expect(readUpload(gz("bomb.xml", bomb))).rejects.toThrow(/larger than 150 MB/);
    await expect(readUpload(gz("book.xlsx", text))).rejects.toThrow(/not an Excel .xlsx/);
    const broken = new FormData();
    broken.set("file", new File([new Uint8Array([0x1f, 0x8b, 1, 2, 3])], "plan.xer"));
    await expect(readUpload(broken)).rejects.toThrow(/could not be read/);
  });

  it("malformed JSON fields refused", () => {
    const f = new FormData();
    f.set("request", "{not json");
    expect(() => readJsonField(f, "request")).toThrow(/not valid JSON/);
  });

  it("security headers are sent on every response; API responses are not cached", async () => {
    const rules = await nextConfig.headers!();
    const all = rules.find((r) => r.source === "/:path*")!.headers.map((h) => h.key);
    expect(all).toEqual(expect.arrayContaining(["Content-Security-Policy", "X-Frame-Options", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy"]));
    const csp = rules.find((r) => r.source === "/:path*")!.headers.find((h) => h.key === "Content-Security-Policy")!.value;
    expect(csp).toMatch(/frame-ancestors 'none'/);
    expect(csp).toMatch(/object-src 'none'/);
    expect(rules.find((r) => r.source === "/api/:path*")!.headers).toContainEqual({ key: "Cache-Control", value: "no-store" });
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it("environment variables: secrets are never NEXT_PUBLIC_*, .env files are git-ignored, .env.example has no values", () => {
    const src = files("src").filter((f) => /\.(ts|tsx)$/.test(f));
    const publicVars = new Set(src.flatMap((f) => [...source(f).matchAll(/NEXT_PUBLIC_[A-Z0-9_]+/g)].map((m) => m[0])));
    expect([...publicVars].sort()).toEqual(["NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_URL"]);
    const dbUrlReaders = src.filter((f) => !f.endsWith(".test.ts") && /process\.env\.DATABASE_URL/.test(source(f)));
    for (const f of dbUrlReaders) expect(source(f), f).not.toMatch(/^"use client"/m);
    const ignore = readFileSync(".gitignore", "utf8");
    expect(ignore).toMatch(/^\.env\*/m);
    expect(ignore).toMatch(/^\/?\.data\/?/m);
    const example = readFileSync(".env.example", "utf8");
    for (const line of example.split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l))) {
      const [key, value] = line.split("=", 2);
      if (/KEY|SECRET|PASSWORD|DATABASE_URL/.test(key!)) expect(value, key).toBe("");
    }
  });
});
