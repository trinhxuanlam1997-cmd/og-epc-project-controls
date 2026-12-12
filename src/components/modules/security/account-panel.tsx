"use client";

import { useState } from "react";
import { Notice } from "@/components/modules/data-import/controls";
import { SectionCard } from "@/components/shared/section-card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { passwordError } from "@/lib/domain/security/password-policy";
import { PASSWORD_HINT } from "../auth/password-forms";
import { fieldClass, useAdminApi } from "./use-admin-api";

export interface SessionView {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  ip: string | null;
  userAgent: string | null;
  current: boolean;
}

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

export function ChangePasswordCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const { busy, error, setError, call } = useAdminApi("auth");
  return (
    <SectionCard title="Change password" description={`${PASSWORD_HINT} Your other sessions are signed out.`}>
      <form
        className="grid max-w-md gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setDone(false);
          if (next !== confirm) return setError("The two new passwords do not match.");
          const weak = passwordError(next);
          if (weak) return setError(weak);
          if (await call("password", { currentPassword: current, newPassword: next })) {
            setDone(true);
            setCurrent("");
            setNext("");
            setConfirm("");
          }
        }}
      >
        {error && <Notice tone="error">{error}</Notice>}
        {done && <Notice tone="success">Password changed. Other sessions were signed out.</Notice>}
        <input className={fieldClass} type="password" autoComplete="current-password" placeholder="Current password" aria-label="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        <input className={fieldClass} type="password" autoComplete="new-password" placeholder="New password" aria-label="New password" value={next} onChange={(e) => setNext(e.target.value)} />
        <input className={fieldClass} type="password" autoComplete="new-password" placeholder="Confirm new password" aria-label="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <div>
          <Button type="submit" size="sm" disabled={busy || !current || !next}>{busy ? "Saving…" : "Change password"}</Button>
        </div>
      </form>
    </SectionCard>
  );
}

export function SessionsCard({ sessions }: { sessions: SessionView[] | null }) {
  const { busy, error, call } = useAdminApi("auth");
  return (
    <SectionCard title="Active sessions" description="Sessions end after 8 hours of inactivity and at the latest after 7 days.">
      {error && <Notice tone="error">{error}</Notice>}
      {sessions === null ? (
        <p className="text-sm text-muted-foreground">Sessions are managed by Supabase Auth.</p>
      ) : (
        <Table className="text-sm">
          <TableHeader>
            <TableRow className="bg-muted/60">
              <TableHead>Signed in</TableHead>
              <TableHead>Last activity</TableHead>
              <TableHead>Expires</TableHead>
              <TableHead>Device</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {sessions.map((s) => (
              <TableRow key={s.id}>
                <TableCell>{when(s.createdAt)}</TableCell>
                <TableCell>{when(s.lastSeenAt)}</TableCell>
                <TableCell>{when(s.expiresAt)}</TableCell>
                <TableCell className="max-w-72 truncate text-muted-foreground" title={s.userAgent ?? ""}>{s.ip ?? "—"} · {s.userAgent ?? "unknown"}</TableCell>
                <TableCell className="text-right">
                  {s.current ? <span className="text-xs font-medium text-primary">This session</span> : <Button size="sm" variant="outline" disabled={busy} onClick={() => call("sessions", { session: s.id })}>Sign out</Button>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <div className="mt-3">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => call("sessions", { session: "others" })}>Sign out all other sessions</Button>
      </div>
    </SectionCard>
  );
}
