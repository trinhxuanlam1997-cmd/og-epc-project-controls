import { describe, expect, it } from "vitest";
import { resolveConnection } from "./postgres-database";

describe("resolveConnection (TLS for DATABASE_URL)", () => {
  it("uses TLS without CA verification for a Supabase pooler URL", () => {
    const r = resolveConnection("postgresql://postgres.ref:pw@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres");
    expect(r.ssl).toEqual({ rejectUnauthorized: false });
    expect(r.connectionString).toBe("postgresql://postgres.ref:pw@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres");
  });

  it("removes ssl* parameters so they cannot override the ssl option, keeping others", () => {
    const r = resolveConnection("postgresql://u:p@db.example.com:6543/postgres?sslmode=require&application_name=epc&sslrootcert=x");
    expect(r.ssl).toEqual({ rejectUnauthorized: false });
    expect(r.connectionString).toBe("postgresql://u:p@db.example.com:6543/postgres?application_name=epc");
  });

  it("keeps percent-encoded passwords intact", () => {
    const r = resolveConnection("postgresql://u:p%40ss%23@db.example.com:5432/postgres?sslmode=require");
    expect(r.connectionString).toBe("postgresql://u:p%40ss%23@db.example.com:5432/postgres");
  });

  it("uses no TLS for localhost or sslmode=disable", () => {
    expect(resolveConnection("postgres://postgres:postgres@127.0.0.1:5432/postgres").ssl).toBeUndefined();
    const d = resolveConnection("postgres://u:p@db.internal:5432/postgres?sslmode=disable");
    expect(d.ssl).toBeUndefined();
    expect(d.connectionString).toContain("sslmode=disable");
  });
});
