"use client";

import Link from "next/link";
import { useState } from "react";
import { passwordError, PASSWORD_MIN_LENGTH } from "@/lib/domain/security/password-policy";
import { AuthCard, Button, Field, inputClass, Notice, useAuthPost } from "./auth-form";

export const PASSWORD_HINT = `At least ${PASSWORD_MIN_LENGTH} characters, with letters and digits.`;

export function ForgotPasswordForm({ localMode }: { localMode: boolean }) {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const { busy, error, post } = useAuthPost();
  return (
    <AuthCard
      title="Reset your password"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await post("forgot", { email });
        if (r) setDone(String(r.message ?? "If the address belongs to an active account, a reset link has been sent."));
      }}
      footer={<Link href="/login" className="underline underline-offset-4">Back to sign in</Link>}
    >
      {done ? <Notice tone="info">{done}{localMode ? " (Local database: the link is written to the server console.)" : ""}</Notice> : null}
      {error && <Notice tone="error">{error}</Notice>}
      <Field label="E-mail">
        <input className={inputClass} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Button type="submit" className="w-full" disabled={busy || !email}>
        {busy ? "Sending…" : "Send reset link"}
      </Button>
    </AuthCard>
  );
}

export function ResetPasswordForm({ token }: { token: string | null }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const { busy, error, setError, post } = useAuthPost();
  if (done) {
    return (
      <AuthCard title="Password changed" onSubmit={(e) => e.preventDefault()}>
        <Notice tone="info">Your password has been changed and every session was signed out.</Notice>
        <Link href="/login" className="block text-center text-sm underline underline-offset-4">Sign in</Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      title="Choose a new password"
      onSubmit={async (e) => {
        e.preventDefault();
        if (password !== confirm) return setError("The two passwords do not match.");
        const weak = passwordError(password);
        if (weak) return setError(weak);
        if (await post("reset", { token, password })) setDone(true);
      }}
      footer={<Link href="/login" className="underline underline-offset-4">Back to sign in</Link>}
    >
      {error && <Notice tone="error">{error}</Notice>}
      <Field label="New password" hint={PASSWORD_HINT}>
        <input className={inputClass} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field label="Confirm new password">
        <input className={inputClass} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </Field>
      <Button type="submit" className="w-full" disabled={busy || !password}>
        {busy ? "Saving…" : "Set password"}
      </Button>
    </AuthCard>
  );
}
