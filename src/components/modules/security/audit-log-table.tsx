import { SectionCard } from "@/components/shared/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AuditEntry, SecurityEventRow } from "@/lib/services/security/user-admin-service";

const IGNORED = new Set(["updated_at", "created_at"]);

function changes(e: AuditEntry): string {
  const keys = e.action === "UPDATE" ? (e.changedFields ?? []).filter((k) => !IGNORED.has(k)) : [];
  const show = (v: unknown) => (v === null || v === undefined ? "∅" : typeof v === "object" ? JSON.stringify(v) : String(v)).slice(0, 80);
  if (e.action === "UPDATE") return keys.map((k) => `${k}: ${show(e.oldData?.[k])} → ${show(e.newData?.[k])}`).join("; ") || "(timestamps only)";
  const data = e.action === "INSERT" ? e.newData : e.oldData;
  return Object.entries(data ?? {})
    .filter(([k]) => !IGNORED.has(k) && !k.endsWith("_id") && k !== "id")
    .slice(0, 6)
    .map(([k, v]) => `${k}: ${show(v)}`)
    .join("; ");
}

export function AuditLogTable({ entries, filters, projects, tables, users }: {
  entries: AuditEntry[];
  filters: Record<string, string>;
  projects: { id: string; code: string }[];
  tables: string[];
  users: { id: string; name: string }[];
}) {
  const field = "h-8 rounded-md border bg-background px-2 text-sm";
  return (
    <SectionCard title="Audit log" description="Every change to business tables: user, action, project, record, old → new value, timestamp (append-only, written by database triggers). Latest 200 entries matching the filter.">
      <form method="get" className="mb-3 flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="tab" value="audit" />
        {filters.project_ctx && <input type="hidden" name="project" value={filters.project_ctx} />}
        {filters.date_ctx && <input type="hidden" name="date" value={filters.date_ctx} />}
        <select name="auditProject" defaultValue={filters.auditProject ?? ""} className={field} aria-label="Project">
          <option value="">All projects</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
        </select>
        <select name="auditUser" defaultValue={filters.auditUser ?? ""} className={field} aria-label="User">
          <option value="">All users</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <select name="auditTable" defaultValue={filters.auditTable ?? ""} className={field} aria-label="Table">
          <option value="">All tables</option>
          {tables.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select name="auditAction" defaultValue={filters.auditAction ?? ""} className={field} aria-label="Action">
          <option value="">All actions</option>
          {["INSERT", "UPDATE", "DELETE"].map((a) => <option key={a}>{a}</option>)}
        </select>
        <input type="date" name="auditFrom" defaultValue={filters.auditFrom ?? ""} className={field} aria-label="From" />
        <input type="date" name="auditTo" defaultValue={filters.auditTo ?? ""} className={field} aria-label="To" />
        <button type="submit" className="h-8 rounded-md border bg-primary px-3 text-primary-foreground">Filter</button>
      </form>
      <div className="overflow-x-auto">
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="bg-muted/60">
              <TableHead>Timestamp (UTC)</TableHead>
              <TableHead>User</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Project</TableHead>
              <TableHead>Table</TableHead>
              <TableHead>Record ID</TableHead>
              <TableHead>Old → New</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.length === 0 && (
              <TableRow><TableCell colSpan={7} className="text-muted-foreground">No entries.</TableCell></TableRow>
            )}
            {entries.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="whitespace-nowrap tabular-nums">{e.changedAt.slice(0, 19)}</TableCell>
                <TableCell>{e.user ?? (e.userId ? e.userId.slice(0, 8) : "system / import")}</TableCell>
                <TableCell>{e.action}</TableCell>
                <TableCell>{e.projectCode ?? "—"}</TableCell>
                <TableCell>{e.table}</TableCell>
                <TableCell className="max-w-40 truncate" title={e.recordId}>{e.recordId}</TableCell>
                <TableCell className="min-w-[22rem] max-w-[36rem] whitespace-normal break-words">{changes(e)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </SectionCard>
  );
}

export function SecurityEventsTable({ events }: { events: SecurityEventRow[] }) {
  return (
    <SectionCard title="Security events" description="Sign-in, sign-out, failed attempts, lockouts, password changes, user administration and denied actions (latest 200, append-only).">
      <div className="overflow-x-auto">
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="bg-muted/60">
              <TableHead>Timestamp (UTC)</TableHead>
              <TableHead>Event</TableHead>
              <TableHead>User / e-mail</TableHead>
              <TableHead>Project</TableHead>
              <TableHead>IP</TableHead>
              <TableHead>Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="whitespace-nowrap tabular-nums">{e.at.slice(0, 19)}</TableCell>
                <TableCell className={e.success ? "" : "font-medium text-critical"}>{e.event}</TableCell>
                <TableCell>{e.user ?? e.email ?? "—"}</TableCell>
                <TableCell>{e.projectCode ?? "—"}</TableCell>
                <TableCell>{e.ip ?? "—"}</TableCell>
                <TableCell className="max-w-[28rem] whitespace-normal break-words text-muted-foreground">{e.details ? JSON.stringify(e.details) : ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </SectionCard>
  );
}
