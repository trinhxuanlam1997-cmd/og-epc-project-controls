import type { Metadata } from "next";
import { ChangePasswordCard, SessionsCard } from "@/components/modules/security/account-panel";
import { SectionCard } from "@/components/shared/section-card";
import { listSessions } from "@/lib/auth/auth-service";
import { authProviderKind } from "@/lib/auth/config";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { ROLE_LABEL, type ProjectRole } from "@/lib/domain/security/permissions";
import { listSecurityEvents } from "@/lib/services/security/user-admin-service";

export const metadata: Metadata = { title: "Account & security" };
export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await getCurrentUser();
  const db = await getDatabase();
  const [sessions, memberships, events] = await Promise.all([
    listSessions(user),
    db.query<{ code: string; name: string; role: ProjectRole }>("select p.code, p.name, m.role from public.project_members m join public.projects p on p.id = m.project_id where m.user_id = $1 order by p.code", [user.id]),
    listSecurityEvents(db, { ...user, isSuperAdmin: false }, 15),
  ]);
  const own = events.filter((e) => e.email === user.email.toLowerCase() || e.user === user.name);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-primary">Account &amp; security</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">Your profile, project roles, password and sessions. Authentication: {authProviderKind() === "supabase" ? "Supabase Auth" : "local development database (Supabase Auth stand-in)"}.</p>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <SectionCard title="Profile">
          <dl className="grid grid-cols-[8rem_1fr] gap-y-1 text-sm">
            <dt className="text-muted-foreground">Name</dt><dd>{user.name}</dd>
            <dt className="text-muted-foreground">E-mail</dt><dd>{user.email}</dd>
            <dt className="text-muted-foreground">Super Admin</dt><dd>{user.isSuperAdmin ? "Yes (all projects, all permissions)" : "No"}</dd>
            <dt className="text-muted-foreground">Project roles</dt>
            <dd>{memberships.rows.length ? memberships.rows.map((m) => <div key={m.code}>{m.code} — {ROLE_LABEL[m.role] ?? m.role}</div>) : "None"}</dd>
          </dl>
        </SectionCard>
        <ChangePasswordCard />
      </div>
      <SessionsCard sessions={sessions} />
      <SectionCard title="Recent security events (you)">
        <ul className="space-y-1 text-sm">
          {own.length === 0 && <li className="text-muted-foreground">No events.</li>}
          {own.map((e) => (
            <li key={e.id} className="flex gap-3">
              <span className="w-40 shrink-0 tabular-nums text-muted-foreground">{e.at.slice(0, 16)}</span>
              <span className={e.success ? "" : "text-critical"}>{e.event}</span>
              <span className="text-muted-foreground">{e.ip ?? ""}</span>
            </li>
          ))}
        </ul>
      </SectionCard>
    </div>
  );
}
