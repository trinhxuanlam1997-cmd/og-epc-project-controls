import { describe, expect, it } from "vitest";
import { deterministicUuid } from "./ids";
import { insertStatements, sqlLiteral } from "./sql-writer";

describe("deterministicUuid", () => {
  it("is stable, distinct and RFC 4122 v5 shaped", () => {
    const a = deterministicUuid("project", "SMP-GPP");
    expect(a).toBe(deterministicUuid("project", "SMP-GPP"));
    expect(a).not.toBe(deterministicUuid("project", "SMP-WHP"));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("does not collide when parts are re-split", () => {
    expect(deterministicUuid("ab", "c")).not.toBe(deterministicUuid("a", "bc"));
  });
});

describe("sqlLiteral", () => {
  it("renders scalars and escapes quotes", () => {
    expect(sqlLiteral(null)).toBe("NULL");
    expect(sqlLiteral(undefined)).toBe("NULL");
    expect(sqlLiteral(true)).toBe("true");
    expect(sqlLiteral(12.5)).toBe("12.5");
    expect(sqlLiteral("O'Brien")).toBe("'O''Brien'");
  });

  it("renders numeric arrays and JSON objects", () => {
    expect(sqlLiteral([1, 2, 3])).toBe("'{1,2,3}'");
    expect(sqlLiteral({ a: "it's" })).toBe(`'{"a":"it''s"}'`);
  });

  it("rejects non-finite numbers", () => {
    expect(() => sqlLiteral(Number.NaN)).toThrow();
  });
});

describe("insertStatements", () => {
  it("batches rows and uses the first row's columns", () => {
    const rows = [{ id: "1", n: 1 }, { id: "2", n: 2 }, { id: "3", n: null }];
    const sql = insertStatements("things", rows, 2);
    expect(sql).toHaveLength(2);
    expect(sql[0]).toBe("insert into public.things (id, n) values\n  ('1', 1),\n  ('2', 2);");
    expect(sql[1]).toContain("('3', NULL)");
  });

  it("rejects inconsistent rows and unsafe identifiers", () => {
    expect(() => insertStatements("t", [{ a: 1 }, { b: 2 }])).toThrow(/different columns/);
    expect(() => insertStatements("t; drop", [{ a: 1 }])).toThrow(/identifier/);
  });
});
