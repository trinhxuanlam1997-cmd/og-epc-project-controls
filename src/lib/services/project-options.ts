/** Header project / reporting date options from the database (the selection of every page). */
import { withUserTransaction, type AppUser, type Database } from "@/lib/db";
import type { ProjectOption } from "@/lib/navigation/selection";

/**
 * Projects the user can see, with their reporting dates (progress data dates, reporting period ends
 * and the current data date — never after the current data date), newest first.
 */
export async function listProjectOptions(db: Database, user: AppUser): Promise<ProjectOption[]> {
  return withUserTransaction(db, user, async (tx) => {
    const r = await tx.query<{ id: string; code: string; name: string; current_data_date: string | null; dates: string[] | null; sample: boolean }>(
      `select p.id, p.code, p.name, p.current_data_date::text,
              array(
                select d from (
                  select distinct u.data_date::text as d from public.progress_updates u where u.project_id = p.id
                  union select rp.period_end::text from public.reporting_periods rp where rp.project_id = p.id
                  union select p.current_data_date::text where p.current_data_date is not null
                ) x
                where p.current_data_date is null or d <= p.current_data_date::text
                order by d desc
              ) as dates,
              exists (select 1 from public.import_batches b where b.project_id = p.id and b.source_type = 'SEED') as sample
       from public.projects p order by p.code`,
    );
    return r.rows.map((p) => ({ id: p.code, code: p.code, name: p.name, reportingDates: p.dates ?? [], dbId: p.id, isSample: p.sample }));
  });
}
