"use client";

import { useState } from "react";
import { Notice } from "@/components/modules/data-import/controls";
import { SectionCard } from "@/components/shared/section-card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PROJECT_ROLES, ROLE_LABEL, type ProjectRole } from "@/lib/domain/security/permissions";
import { fieldClass, useAdminApi } from "./use-admin-api";

export interface MemberView {
  userId: string;
  email: string;
  fullName: string;
  isActive: boolean;
  role: ProjectRole;
}

export function MembersPanel({ projectId, projectCode, members, canManage, currentUserId }: { projectId: string; projectCode: string; members: MemberView[]; canManage: boolean; currentUserId: string }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ProjectRole>("VIEWER");
  const { busy, error, call } = useAdminApi();
  return (
    <SectionCard title={`Project members — ${projectCode}`} description={canManage ? "Manage Users: you can assign roles whose permissions you hold yourself; you cannot change your own role." : "Read-only: the Manage Users permission is required to change members."}>
      {error && <Notice tone="error">{error}</Notice>}
      {canManage && (
        <form
          className="mb-3 flex flex-wrap items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await call("add-member", { projectId, email, role })) setEmail("");
          }}
        >
          <input className={`${fieldClass} w-72`} type="email" placeholder="User e-mail" aria-label="User e-mail" value={email} onChange={(e) => setEmail(e.target.value)} />
          <select className={fieldClass} aria-label="Role" value={role} onChange={(e) => setRole(e.target.value as ProjectRole)}>
            {PROJECT_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
          <Button size="sm" type="submit" disabled={busy || !email}>Add member</Button>
        </form>
      )}
      <Table className="text-sm">
        <TableHeader>
          <TableRow className="bg-muted/60">
            <TableHead>Name</TableHead>
            <TableHead>E-mail</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Status</TableHead>
            {canManage && <TableHead />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((m) => {
            const self = m.userId === currentUserId;
            return (
              <TableRow key={m.userId}>
                <TableCell className="font-medium">{m.fullName}{self ? " (you)" : ""}</TableCell>
                <TableCell className="text-muted-foreground">{m.email}</TableCell>
                <TableCell>
                  {canManage && !self ? (
                    <select className={fieldClass} aria-label={`Role of ${m.fullName}`} value={m.role} disabled={busy} onChange={(e) => call("change-role", { projectId, userId: m.userId, role: e.target.value })}>
                      {PROJECT_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                    </select>
                  ) : (
                    ROLE_LABEL[m.role] ?? m.role
                  )}
                </TableCell>
                <TableCell>{m.isActive ? "Active" : <span className="text-critical">Deactivated</span>}</TableCell>
                {canManage && (
                  <TableCell className="text-right">
                    {!self && (
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => confirm(`Remove ${m.fullName} from ${projectCode}?`) && call("remove-member", { projectId, userId: m.userId })}>
                        Remove
                      </Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </SectionCard>
  );
}
