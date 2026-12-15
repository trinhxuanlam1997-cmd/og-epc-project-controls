import { describe, expect, it } from "vitest";
import { recoveryConfirmUrl } from "./supabase-admin";

describe("recoveryConfirmUrl (Supabase set-password link)", () => {
  it("points at this site's server-side confirmation route, never at a URL #fragment", () => {
    const url = new URL(recoveryConfirmUrl("https://og-epc.example.app", "abc123hash"));
    expect(url.origin).toBe("https://og-epc.example.app");
    expect(url.pathname).toBe("/auth/confirm");
    expect(url.hash).toBe("");
    expect(Object.fromEntries(url.searchParams)).toEqual({ token_hash: "abc123hash", type: "recovery", next: "/reset-password" });
  });

  it("encodes the token safely", () => {
    const url = new URL(recoveryConfirmUrl("http://localhost:3000", "a+b/c=&x"));
    expect(url.searchParams.get("token_hash")).toBe("a+b/c=&x");
  });
});
