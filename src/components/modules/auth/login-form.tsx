"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthCard, Button, Field, inputClass, Notice, useAuthPost } from "./auth-form";

export function LoginForm({ next, notice, localMode }: { next: string | null; notice: string | null; localMode: boolean }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, post } = useAuthPost();

  return (
    <AuthCard
      title="Sign in"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await post("login", { email, password, next });
        // Full page load after a session change: no cached server components of the previous user.
        if (r) window.location.assign(typeof r.next === "string" ? r.next : "/executive-summary");
      }}
      footer={<Link href="/forgot-password" className="underline underline-offset-4">Forgot your password?</Link>}
    >
      {notice && <Notice tone="info">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      <Field label="E-mail">
        <input className={inputClass} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Password">
        <input className={inputClass} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Button type="submit" className="w-full" disabled={busy || !email || !password}>
        {busy ? "Signing in…" : "Sign in"}
      </Button>
      {localMode && <p className="text-xs text-muted-foreground">Local development database: SAMPLE accounts are listed in <code>.data/local-accounts.md</code>.</p>}
    </AuthCard>
  );
}
