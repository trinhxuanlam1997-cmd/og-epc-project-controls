import Link from "next/link";
import type { PageProps } from "@/components/modules/module-page";
import { AuditLogTable, SecurityEventsTable } from "@/components/modules/security/audit-log-table";
import { MembersPanel } from "@/components/modules/security/members-panel";
import { PermissionMatrixPanel } from "@/components/modules/security/permission-matrix";
import { UsersPanel } from "@/components/modules/security/users-panel";
import { NoData } from "@/components/shared/no-data";
import { SectionCard } from "@/components/shared/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase, withUserTransaction } from "@/lib/db";
import { CRITICAL_FLOAT_THRESHOLD_DAYS } from "@/lib/domain/activity-snapshot";
import { KPI_THRESHOLDS } from "@/lib/domain/kpis";
import { REPORTING_WEEKDAY } from "@/lib/domain/reporting-period";
import { getSelection } from "@/lib/services/context-service";
import { getProjectAccess } from "@/lib/services/security/access-service";
import { auditTables, getPermissionMatrix, listAuditLog, listMembers, listSecurityEvents, listUsers } from "@/lib/services/security/user-admin-service";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TABS = [
  { key: "members", label: "Project members" },
  { key: "permissions", label: "Role permissions" },
  { key: "audit", label: "Audit log" },
  { key: "users", label: "Users", superAdmin: true },
  { key: "security", label: "Security events", superAdmin: true },
  { key: "calculation", label: "Calculation settings" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export default async function SystemSettingsPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : "");
  const user = await getCurrentUser();
  const db = await getDatabase();
  const selection = await getSelection(params);
  const tabs = TABS.filter((t) => !("superAdmin" in t) || user.isSuperAdmin);
  const tab: Tab = tabs.some((t) => t.key === str("tab")) ? (str("tab") as Tab) : "members";
  const href = (t: Tab) => {
    const q = new URLSearchParams();
    if (str("project")) q.set("project", str("project"));
    if (str("date")) q.set("date", str("date"));
    q.set("tab", t);
    return `?${q.toString()}`;
  };

  let body: React.ReactNode = null;
  if (tab === "members") {
    if (!selection?.project.dbId) body = <NoData message="Select a project connected to the database." />;
    else {
      const projectId = selection.project.dbId;
      const [members, access] = await Promise.all([listMembers(db, user, projectId), getProjectAccess(db, user, projectId)]);
      body = <MembersPanel projectId={projectId} projectCode={selection.project.code} members={members} canManage={access.can.manageUsers} currentUserId={user.id} />;
    }
  } else if (tab === "permissions") {
    body = <PermissionMatrixPanel matrix={await getPermissionMatrix(db, user)} editable={user.isSuperAdmin} />;
  } else if (tab === "audit") {
    const [entries, tables, lookups] = await Promise.all([
      listAuditLog(db, user, { projectId: str("auditProject") || null, userId: str("auditUser") || null, table: str("auditTable") || null, action: str("auditAction") || null, from: str("auditFrom") || null, to: str("auditTo") || null }),
      auditTables(db, user),
      withUserTransaction(db, user, async (tx) => ({
        projects: (await tx.query<{ id: string; code: string }>("select id, code from public.projects order by code")).rows,
        users: (await tx.query<{ id: string; name: string }>("select id, full_name as name from public.user_profiles order by lower(full_name)")).rows,
      })),
    ]);
    body = <AuditLogTable entries={entries} tables={tables} projects={lookups.projects} users={lookups.users} filters={{ auditProject: str("auditProject"), auditUser: str("auditUser"), auditTable: str("auditTable"), auditAction: str("auditAction"), auditFrom: str("auditFrom"), auditTo: str("auditTo"), project_ctx: str("project"), date_ctx: str("date") }} />;
  } else if (tab === "users") {
    body = <UsersPanel users={await listUsers(db, user)} currentUserId={user.id} />;
  } else if (tab === "security") {
    body = <SecurityEventsTable events={await listSecurityEvents(db, user)} />;
  } else {
    const settings: [string, string, string][] = [
      ["Schedule variance – warning floor", `${KPI_THRESHOLDS.scheduleVarianceWarningFloor}%`, "≥ 0 green · ≥ floor orange · below red"],
      ["PPI – good", `≥ ${KPI_THRESHOLDS.ppiGood}`, "Green"],
      ["PPI – warning", `≥ ${KPI_THRESHOLDS.ppiWarning}`, "Orange; below is red"],
      ["Critical activity threshold (dashboard)", `Total float ≤ ${CRITICAL_FLOAT_THRESHOLD_DAYS} d`, "Open activities only; CPM thresholds are project settings (Critical Path Analysis)"],
      ["Weekly cut-off day", WEEKDAYS[REPORTING_WEEKDAY] ?? "", "Reporting date selector"],
    ];
    body = (
      <SectionCard title="Calculation settings (read-only)">
        <Table className="text-sm">
          <TableHeader>
            <TableRow className="bg-muted/60">
              <TableHead>Setting</TableHead>
              <TableHead>Value</TableHead>
              <TableHead>Usage</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {settings.map(([name, value, usage]) => (
              <TableRow key={name}>
                <TableCell className="font-medium">{name}</TableCell>
                <TableCell className="tabular-nums">{value}</TableCell>
                <TableCell className="text-muted-foreground">{usage}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </SectionCard>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-primary">System Settings</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">Users, project roles, role permissions, audit log and security events. Every change is checked on the server and by Row Level Security in the database.</p>
      </div>
      <nav className="flex flex-wrap gap-1 border-b" aria-label="System settings">
        {tabs.map((t) => (
          <Link key={t.key} href={href(t.key)} className={cn("-mb-px border-b-2 px-3 py-2 text-sm", tab === t.key ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {t.label}
          </Link>
        ))}
      </nav>
      {body}
    </div>
  );
}
