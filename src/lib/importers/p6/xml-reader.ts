/**
 * Primavera P6 XML reader (pure): APIBusinessObjects export → normalised P6 shape.
 * Projects contain WBS, Activity, Relationship and (project) Calendar elements; global calendars
 * and, in some versions, relationships sit at the root. Durations, lags and float are in hours.
 */
import { intervalHours, WEEKDAY_NAMES, workWeekOf } from "./p6-calendar";
import { decodeText } from "./xer-reader";
import { childrenNamed, childText, elementToRecord, parseXml, type XmlElement } from "./xml-parser";
import { P6ReadError, type P6Activity, type P6Calendar, type P6Data, type P6Project, type P6RawRecord, type P6Relationship, type P6Wbs } from "./p6-types";

const num = (v: string | null): number | null => {
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const workTimeHours = (el: XmlElement): number =>
  childrenNamed(el, "WorkTime").reduce((sum, w) => {
    const s = childText(w, "Start");
    const f = childText(w, "Finish");
    return sum + (s && f ? intervalHours(s, f) : 0);
  }, 0);

function readCalendar(el: XmlElement, line: number): P6Calendar {
  const weekHours = [0, 0, 0, 0, 0, 0, 0];
  const week = el.children.find((c) => c.name === "StandardWorkWeek");
  for (const day of week ? childrenNamed(week, "StandardWorkHours") : []) {
    const idx = WEEKDAY_NAMES.findIndex((d) => d.toLowerCase() === (childText(day, "DayOfWeek") ?? "").toLowerCase());
    if (idx >= 0) weekHours[idx] = workTimeHours(day);
  }
  const nonWorking = new Set<string>();
  const working = new Set<string>();
  const exceptions = el.children.find((c) => c.name === "HolidayOrExceptions");
  for (const ex of exceptions ? childrenNamed(exceptions, "HolidayOrException") : []) {
    const date = childText(ex, "Date")?.slice(0, 10);
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (workTimeHours(ex) > 0) working.add(date);
    else nonWorking.add(date);
  }
  const objectId = childText(el, "ObjectId") ?? "";
  return {
    objectId,
    name: childText(el, "Name") ?? `Calendar ${objectId}`,
    hoursPerDay: num(childText(el, "HoursPerDay")),
    workWeek: workWeekOf(weekHours),
    weekHours,
    nonWorkingDates: [...nonWorking].sort(),
    workingDates: [...working].sort(),
    decoded: week !== undefined,
    line,
  };
}

export function readP6Xml(bytes: Uint8Array): P6Data {
  const doc = parseXml(decodeText(bytes));
  if (doc.name !== "APIBusinessObjects") {
    throw new P6ReadError(`The file is not a Primavera P6 XML export (root element <${doc.name}>, expected <APIBusinessObjects>).`);
  }
  const raw: P6RawRecord[] = [];
  const counters = new Map<string, number>();
  const keep = (table: string, el: XmlElement, objectId: string | null, projectObjectId: string | null): number => {
    const line = (counters.get(table) ?? 0) + 1;
    counters.set(table, line);
    raw.push({ table, line, objectId, projectObjectId, record: elementToRecord(el) });
    return line;
  };

  const projects: P6Project[] = [];
  const wbs: P6Wbs[] = [];
  const activities: P6Activity[] = [];
  const relationships: P6Relationship[] = [];
  const calendars: P6Calendar[] = [];

  const readRelationship = (el: XmlElement) => {
    const line = keep("Relationship", el, childText(el, "ObjectId"), childText(el, "SuccessorProjectObjectId") ?? childText(el, "ProjectObjectId"));
    relationships.push({
      objectId: childText(el, "ObjectId"),
      predecessorObjectId: childText(el, "PredecessorActivityObjectId") ?? "",
      successorObjectId: childText(el, "SuccessorActivityObjectId") ?? "",
      type: childText(el, "Type") ?? "Finish to Start",
      lagHours: num(childText(el, "Lag")) ?? 0,
      line,
    });
  };

  for (const el of childrenNamed(doc, "Calendar")) {
    calendars.push(readCalendar(el, keep("Calendar", el, childText(el, "ObjectId"), childText(el, "ProjectObjectId"))));
  }
  for (const el of childrenNamed(doc, "Relationship")) readRelationship(el);

  for (const p of childrenNamed(doc, "Project")) {
    const projectId = childText(p, "ObjectId") ?? "";
    // Raw project record without its (separately stored) children.
    const header: XmlElement = { ...p, children: p.children.filter((c) => c.children.length === 0) };
    const line = keep("Project", header, projectId, projectId);
    const pathType = childText(p, "CriticalActivityPathType");
    projects.push({
      objectId: projectId,
      code: childText(p, "Id") ?? projectId,
      name: childText(p, "Name"),
      dataDate: childText(p, "DataDate"),
      defaultCalendarId: childText(p, "ActivityDefaultCalendarObjectId"),
      criticalPathType: pathType === null ? null : /longest/i.test(pathType) ? "CT_DrivPath" : "CT_TotFloat",
      criticalFloatHours: num(childText(p, "CriticalActivityFloatLimit")),
      line,
    });
    for (const el of childrenNamed(p, "Calendar")) {
      calendars.push(readCalendar(el, keep("Calendar", el, childText(el, "ObjectId"), projectId)));
    }
    for (const el of childrenNamed(p, "WBS")) {
      const id = childText(el, "ObjectId") ?? "";
      const l = keep("WBS", el, id, projectId);
      wbs.push({
        objectId: id,
        projectObjectId: projectId,
        parentObjectId: childText(el, "ParentObjectId"),
        code: childText(el, "Code") ?? "",
        name: childText(el, "Name") ?? "",
        isProjectNode: false,
        sequence: num(childText(el, "SequenceNumber")) ?? 0,
        line: l,
      });
    }
    for (const el of childrenNamed(p, "Activity")) {
      const id = childText(el, "ObjectId") ?? "";
      const l = keep("Activity", el, id, projectId);
      const t = (n: string) => childText(el, n);
      const driving = t("DrivingPathFlag");
      activities.push({
        objectId: id,
        projectObjectId: projectId,
        wbsObjectId: t("WBSObjectId"),
        calendarObjectId: t("CalendarObjectId"),
        code: t("Id") ?? "",
        name: t("Name") ?? "",
        type: t("Type"),
        status: t("Status"),
        plannedDurationHours: num(t("PlannedDuration")),
        remainingDurationHours: num(t("RemainingDuration")),
        actualDurationHours: num(t("ActualDuration")),
        plannedStart: t("PlannedStartDate"),
        plannedFinish: t("PlannedFinishDate"),
        start: t("StartDate"),
        finish: t("FinishDate"),
        actualStart: t("ActualStartDate"),
        actualFinish: t("ActualFinishDate"),
        earlyStart: t("EarlyStartDate"),
        earlyFinish: t("EarlyFinishDate"),
        lateStart: t("LateStartDate"),
        lateFinish: t("LateFinishDate"),
        totalFloatHours: num(t("TotalFloat")),
        freeFloatHours: num(t("FreeFloat")),
        physicalPct: num(t("PhysicalPercentComplete")),
        drivingPath: driving === null ? null : /^(1|true|y|yes)$/i.test(driving),
        constraintType: t("PrimaryConstraintType"),
        constraintDate: t("PrimaryConstraintDate"),
        secondaryConstraintType: t("SecondaryConstraintType"),
        secondaryConstraintDate: t("SecondaryConstraintDate"),
        line: l,
      });
    }
    for (const el of childrenNamed(p, "Relationship")) readRelationship(el);
  }

  if (projects.length === 0) throw new P6ReadError("The XML file contains no <Project> element.");
  return { format: "XML", projects, wbs, activities, relationships, calendars, raw };
}
