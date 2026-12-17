/**
 * P6-specific writes of a committed P6 import (inside the import transaction):
 *  - calendars: work week, hours per day, P6 id and exception dates taken from the P6 calendar
 *    (created when not referenced by any activity, e.g. the project default calendar);
 *  - p6_raw_records: the used P6 tables exactly as received (append-only).
 */
import type { Queryable } from "@/lib/db/types";
import type { ExistingState } from "@/lib/importers/import-state";
import type { ImportIssue } from "@/lib/importers/import-types";
import { P6_SHEETS, type P6Conversion } from "@/lib/importers/p6/p6-convert";
import { WEEKDAY_NAMES } from "@/lib/importers/p6/p6-calendar";
import { insertRows } from "./import-writer";

export interface P6WriteCounts {
  p6RawRecords: number;
  p6CalendarsUpdated: number;
  p6CalendarsCreated: number;
  calendarExceptionsInserted: number;
  calendarExceptionsUpdated: number;
  calendarExceptionsDeleted: number;
}

const weekText = (days: readonly number[]) => days.map((d) => WEEKDAY_NAMES[d]!.slice(0, 3)).join(", ");

/** Preview notes: which calendars the P6 import creates or updates. */
export function p6CalendarIssues(conversion: P6Conversion, existing: ExistingState): ImportIssue[] {
  const known = new Set(existing.calendars.map((c) => c.code.toUpperCase()));
  return conversion.calendars.map((c) => ({
    severity: "WARNING" as const,
    code: known.has(c.code.toUpperCase()) ? "P6_CALENDAR_UPDATED" : "P6_CALENDAR_CREATED",
    sheet: P6_SHEETS.ACTIVITIES,
    row: null,
    column: null,
    field: "Calendar",
    value: c.code,
    recordKey: c.code,
    message: `Calendar "${c.code}" will be ${known.has(c.code.toUpperCase()) ? "updated" : "created"} from P6: ${weekText(c.workWeek)}, ${c.hoursPerDay} h/day, ${c.nonWorkingDates.length} holiday(s)${c.workingDates.length ? `, ${c.workingDates.length} working exception(s)` : ""}.`,
  }));
}

const p6Id = (id: string) => (/^\d{1,15}$/.test(id) ? Number(id) : null);

export async function writeP6Extras(tx: Queryable, ctx: { projectId: string; batchId: string; conversion: P6Conversion }): Promise<P6WriteCounts> {
  const { projectId, batchId, conversion } = ctx;
  const counts: P6WriteCounts = {
    p6RawRecords: 0,
    p6CalendarsUpdated: 0,
    p6CalendarsCreated: 0,
    calendarExceptionsInserted: 0,
    calendarExceptionsUpdated: 0,
    calendarExceptionsDeleted: 0,
  };

  // --- calendars --------------------------------------------------------------------------
  const rows = (await tx.query<{ id: string; code: string; work_week: number[]; hours_per_day: string | number; p6_calendar_id: string | number | null; is_default: boolean }>(
    "select id, code, work_week, hours_per_day, p6_calendar_id, is_default from public.project_calendars where project_id = $1",
    [projectId],
  )).rows;
  const byCode = new Map(rows.map((r) => [r.code.toUpperCase(), r]));
  const hasDefault = rows.some((r) => r.is_default);
  for (const c of conversion.calendars) {
    const existing = byCode.get(c.code.toUpperCase());
    const week = [...c.workWeek].sort((a, b) => a - b);
    let calendarId: string;
    if (!existing) {
      const created = await tx.query<{ id: string }>(
        `insert into public.project_calendars (project_id, code, name, hours_per_day, work_week, is_default, p6_calendar_id)
         values ($1, $2, $3, $4, $5::smallint[], $6, $7) returning id`,
        [projectId, c.code, c.code, c.hoursPerDay, week, !hasDefault && c.code === (conversion.defaultCalendarCode ?? conversion.calendars[0]?.code), p6Id(c.p6CalendarId)],
      );
      calendarId = created.rows[0]!.id;
      counts.p6CalendarsCreated++;
    } else {
      calendarId = existing.id;
      const sameWeek = [...existing.work_week].map(Number).sort((a, b) => a - b).join(",") === week.join(",");
      const sameHours = Number(existing.hours_per_day) === c.hoursPerDay;
      const sameId = existing.p6_calendar_id !== null && String(existing.p6_calendar_id) === String(p6Id(c.p6CalendarId));
      if (!sameWeek || !sameHours || !sameId) {
        await tx.query("update public.project_calendars set work_week = $2::smallint[], hours_per_day = $3, p6_calendar_id = $4 where id = $1", [calendarId, week, c.hoursPerDay, p6Id(c.p6CalendarId)]);
        counts.p6CalendarsUpdated++;
      }
    }

    // Exceptions: make the stored dates equal to the P6 calendar's.
    const current = (await tx.query<{ id: string; d: string; is_working: boolean }>(
      "select id, exception_date::text as d, is_working from public.calendar_exceptions where calendar_id = $1",
      [calendarId],
    )).rows;
    const wanted = new Map<string, boolean>([...c.nonWorkingDates.map((d) => [d, false] as const), ...c.workingDates.map((d) => [d, true] as const)]);
    const have = new Map(current.map((e) => [e.d, e]));
    const remove = current.filter((e) => !wanted.has(e.d)).map((e) => e.id);
    if (remove.length) {
      await tx.query("delete from public.calendar_exceptions where id = any($1::uuid[])", [remove]);
      counts.calendarExceptionsDeleted += remove.length;
    }
    const flip = current.filter((e) => wanted.has(e.d) && wanted.get(e.d) !== e.is_working);
    for (const e of flip) {
      await tx.query("update public.calendar_exceptions set is_working = $2, description = $3 where id = $1", [e.id, !e.is_working, !e.is_working ? "P6 working exception" : "P6 holiday"]);
    }
    counts.calendarExceptionsUpdated += flip.length;
    const add = [...wanted].filter(([d]) => !have.has(d));
    const inserted = await insertRows(
      tx,
      "calendar_exceptions",
      add.map(([d, working]) => ({ calendar_id: calendarId, exception_date: d, is_working: working, description: working ? "P6 working exception" : "P6 holiday" })),
    );
    counts.calendarExceptionsInserted += inserted.length;
  }

  // Project default calendar when none is set yet: the P6 project default calendar.
  const defaultCode = conversion.defaultCalendarCode ?? conversion.calendars[0]?.code ?? null;
  if (defaultCode) {
    await tx.query(
      `update public.project_settings s set default_calendar_id = c.id
         from public.project_calendars c
        where s.project_id = $1 and s.default_calendar_id is null and c.project_id = $1 and upper(c.code) = upper($2)`,
      [projectId, defaultCode],
    );
  }

  // --- raw P6 records ------------------------------------------------------------------------
  const raw = await insertRows(
    tx,
    "p6_raw_records",
    conversion.raw.map((r) => ({
      project_id: projectId,
      import_batch_id: batchId,
      p6_table: r.table,
      line_number: r.line,
      p6_object_id: r.objectId,
      record_key: r.recordKey ?? null,
      raw: JSON.stringify(r.record),
    })),
  );
  counts.p6RawRecords = raw.length;
  return counts;
}
