"use client";

import { useState } from "react";
import { Notice } from "@/components/modules/data-import/controls";
import { SectionCard } from "@/components/shared/section-card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROLE_LABEL, type ProjectRole } from "@/lib/domain/security/permissions";
import { PASSWORD_HINT } from "../auth/password-forms";
import { fieldClass, useAdminApi } from "./use-admin-api";

export interface UserView {
  id: string;
  email: string;
  fullName: string;
  jobTitle: string | null;
  isSuperAdmin: boolean;
  isActive: boolean;
  lastSignInAt: string | null;
  projects: { code: string; role: ProjectRole }[];
}

export function UsersPanel({ users, currentUserId }: { users: UserView[]; currentUserId: string }) {
  const [form, setForm] = useState({ email: "", fullName: "", jobTitle: "", password: "", isSuperAdmin: false });
  const [link, setLink] = useState<{ who: string; url: string } | null>(null);
  const { busy, error, call } = useAdminApi();
  return (
    <SectionCard title="Users" description="Super Admin only. Deactivating a user blocks sign-in and data access immediately (sessions revoked). Users are never deleted, so the audit trail keeps their name.">
      {error && <Notice tone="error">{error}</Notice>}
      {link && (
        <Notice tone="info">
          One-time set-password link for {link.who} (single use, expires after 60 minutes) — send it through a secure channel: <code className="break-all">{link.url}</code>
        </Notice>
      )}
      <form
        className="mb-3 flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await call("create-user", form);
          if (r) {
            setLink(typeof r.setPasswordLink === "string" ? { who: form.email, url: r.setPasswordLink } : null);
            setForm({ email: "", fullName: "", jobTitle: "", password: "", isSuperAdmin: false });
          }
        }}
      >
        <input className={`${fieldClass} w-56`} placeholder="Full name" aria-label="Full name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
        <input className={`${fieldClass} w-56`} type="email" placeholder="E-mail" aria-label="E-mail" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input className={`${fieldClass} w-44`} placeholder="Job title (optional)" aria-label="Job title" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} />
        <input className={`${fieldClass} w-52`} type="password" autoComplete="new-password" placeholder="Initial password (optional)" aria-label="Initial password" title={`${PASSWORD_HINT} Leave empty to get a set-password link.`} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={form.isSuperAdmin} onChange={(e) => setForm({ ...form, isSuperAdmin: e.target.checked })} /> Super Admin
        </label>
        <Button size="sm" type="submit" disabled={busy || !form.email || !form.fullName}>Create user</Button>
      </form>
      <Table className="text-sm">
        <TableHeader>
          <TableRow className="bg-muted/60">
            <TableHead>Name</TableHead>
            <TableHead>E-mail</TableHead>
            <TableHead>Projects</TableHead>
            <TableHead>Last sign-in</TableHead>
            <TableHead>Super Admin</TableHead>
            <TableHead>Status</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.map((u) => {
            const self = u.id === currentUserId;
            return (
              <TableRow key={u.id} className={u.isActive ? "" : "opacity-60"}>
                <TableCell className="font-medium">{u.fullName}{u.jobTitle ? <div className="text-xs font-normal text-muted-foreground">{u.jobTitle}</div> : null}</TableCell>
                <TableCell className="text-muted-foreground">{u.email}</TableCell>
                <TableCell className="text-xs">{u.projects.length ? u.projects.map((p) => `${p.code}: ${ROLE_LABEL[p.role] ?? p.role}`).join(" · ") : "—"}</TableCell>
                <TableCell className="tabular-nums text-xs">{u.lastSignInAt?.slice(0, 16) ?? "never"}</TableCell>
                <TableCell>
                  <input type="checkbox" aria-label={`Super Admin – ${u.fullName}`} checked={u.isSuperAdmin} disabled={busy || self} onChange={() => call("update-user", { userId: u.id, isSuperAdmin: !u.isSuperAdmin })} />
                </TableCell>
                <TableCell>{u.isActive ? "Active" : <span className="text-critical">Deactivated</span>}</TableCell>
                <TableCell className="space-x-1 whitespace-nowrap text-right">
                  {!self && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => call("update-user", { userId: u.id, isActive: !u.isActive })}>
                      {u.isActive ? "Deactivate" : "Activate"}
                    </Button>
                  )}
                  {u.isActive && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={async () => {
                        const r = await call("reset-link", { userId: u.id }, false);
                        if (r && typeof r.link === "string") setLink({ who: u.email, url: r.link });
                      }}
                    >
                      Reset link
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </SectionCard>
  );
}
