"use client";

import { Notice } from "@/components/modules/data-import/controls";
import { SectionCard } from "@/components/shared/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { matrixChangeError, PERMISSION_INFO, PERMISSIONS, PROJECT_ROLES, ROLE_LABEL, type Permission, type ProjectRole } from "@/lib/domain/security/permissions";
import { useAdminApi } from "./use-admin-api";

export function PermissionMatrixPanel({ matrix, editable }: { matrix: Record<ProjectRole, Record<Permission, boolean>>; editable: boolean }) {
  const { busy, error, call } = useAdminApi();
  return (
    <SectionCard title="Role permissions" description={`${editable ? "Super Admin: tick to grant. " : "Read-only (Super Admin edits). "}View Project is always granted; Client and Viewer can only view / export. Super Admin holds every permission on every project. Checked on the server and in the database (RLS).`}>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="overflow-x-auto">
        <Table className="text-sm">
          <TableHeader>
            <TableRow className="bg-muted/60">
              <TableHead>Role</TableHead>
              {PERMISSIONS.map((p) => (
                <TableHead key={p} className="text-center" title={PERMISSION_INFO[p].description}>{PERMISSION_INFO[p].label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {PROJECT_ROLES.map((r) => (
              <TableRow key={r}>
                <TableCell className="font-medium">{ROLE_LABEL[r]}</TableCell>
                {PERMISSIONS.map((p) => {
                  const granted = matrix[r][p];
                  const locked = !editable || matrixChangeError(r, p, !granted) !== null;
                  return (
                    <TableCell key={p} className="text-center">
                      <input
                        type="checkbox"
                        aria-label={`${ROLE_LABEL[r]} – ${PERMISSION_INFO[p].label}`}
                        checked={granted}
                        disabled={busy || locked}
                        onChange={() => call("set-permission", { role: r, permission: p, granted: !granted })}
                        className="size-4 accent-primary"
                      />
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="mt-3 grid gap-1 text-xs text-muted-foreground md:grid-cols-2">
        {PERMISSIONS.map((p) => <li key={p}><span className="font-medium text-foreground">{PERMISSION_INFO[p].label}:</span> {PERMISSION_INFO[p].description}</li>)}
      </ul>
    </SectionCard>
  );
}
