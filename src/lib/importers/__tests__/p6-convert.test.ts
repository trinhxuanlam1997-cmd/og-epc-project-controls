import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SheetData } from "../excel-reader";
import { convertP6, hoursToDays, p6Date, P6_SHEETS } from "../p6/p6-convert";
import { P6ReadError } from "../p6/p6-types";
import { decodeText, readXer } from "../p6/xer-reader";
import { readP6Xml } from "../p6/xml-reader";
import { buildP6SampleXer, buildP6SampleXml, scheduleP6Sample, P6_SAMPLE_RELATIONSHIPS } from "@/lib/sample-data/p6-sample";

const enc = (s: string) => new TextEncoder().encode(s);

/** Builds an XER text from tables (field list + rows). */
function xer(tables: Record<string, { fields: string[]; rows: Array<Array<string | number>> }>): string {
  const lines = ["ERMHDR\t19.12\t2026-12-10\tProject\tTEST"];
  for (const [name, t] of Object.entries(tables)) {
    lines.push(`%T\t${name}`, `%F\t${t.fields.join("\t")}`, ...t.rows.map((r) => `%R\t${r.join("\t")}`));
  }
  lines.push("%E");
  return lines.join("\r\n");
}

const CAL8 = "(0||CalendarData()((0||DaysOfWeek()((0||1()())(0||2()((0||0(s|08:00|f|16:00)())))(0||3()((0||0(s|08:00|f|16:00)())))(0||4()((0||0(s|08:00|f|16:00)())))(0||5()((0||0(s|08:00|f|16:00)())))(0||6()((0||0(s|08:00|f|16:00)())))(0||7()())))(0||Exceptions()((0||0(d|46388)())))))";
const CAL10 = "(0||CalendarData()((0||DaysOfWeek()((0||1()())(0||2()((0||0(s|07:00|f|17:00)())))(0||3()((0||0(s|07:00|f|17:00)())))(0||4()((0||0(s|07:00|f|17:00)())))(0||5()((0||0(s|07:00|f|17:00)())))(0||6()((0||0(s|07:00|f|17:00)())))(0||7()((0||0(s|07:00|f|17:00)())))))))";

const TASK_FIELDS = ["task_id", "proj_id", "wbs_id", "clndr_id", "task_code", "task_name", "task_type", "status_code", "target_drtn_hr_cnt", "remain_drtn_hr_cnt", "target_start_date", "target_end_date", "act_start_date", "act_end_date", "early_start_date", "early_end_date", "late_start_date", "late_end_date", "total_float_hr_cnt", "phys_complete_pct", "cstr_type", "cstr_date", "driving_path_flag"];

function testFile(opts: { critical?: string; secondProject?: boolean } = {}): Uint8Array {
  return enc(
    xer({
      CURRTYPE: { fields: ["curr_id"], rows: [[1]] },
      PROJECT: {
        fields: ["proj_id", "proj_short_name", "last_recalc_date", "clndr_id", "critical_drtn_hr_cnt", "critical_path_type"],
        rows: [[1, "PRJ-A", "2026-12-10 08:00", 10, 0, opts.critical ?? "CT_TotFloat"], ...(opts.secondProject ? [[2, "PRJ-B", "2026-11-30 08:00", 10, 0, "CT_TotFloat"]] : [])],
      },
      CALENDAR: { fields: ["clndr_id", "clndr_name", "day_hr_cnt", "clndr_data"], rows: [[10, "5D-8H", 8, CAL8], [20, "6D-10H", 10, CAL10], [30, "Unused", 8, CAL8]] },
      PROJWBS: {
        fields: ["wbs_id", "proj_id", "parent_wbs_id", "wbs_short_name", "wbs_name", "proj_node_flag", "seq_num"],
        rows: [[100, 1, "", "PRJ-A", "Project A", "Y", 0], [110, 1, 100, "E", "Engineering", "N", 1], [111, 1, 110, "PIP", "Piping", "N", 2], [200, 2, "", "PRJ-B", "Project B", "Y", 0]],
      },
      TASK: {
        fields: TASK_FIELDS,
        rows: [
          [1001, 1, 100, 10, "MS-1", "Start", "TT_Mile", "TK_Complete", 0, 0, "2026-09-01 08:00", "2026-09-01 08:00", "2026-09-01 08:00", "", "", "", "", "", "", 100, "", "", "N"],
          [1002, 1, 111, 20, "A-1", "Weld", "TT_Task", "TK_Active", 250, 25, "2026-09-02 07:00", "2026-10-01 17:00", "2026-09-02 07:00", "", "2026-12-10 07:00", "2026-12-13 00:00", "2026-12-12 07:00", "2026-12-15 17:00", -10, 60, "CS_MSOA", "2026-09-02 07:00", "Y"],
          [1003, 1, 111, 99, "A-2", "Test", "TT_Task", "TK_NotStart", 16, 16, "2026-10-02 08:00", "2026-10-05 16:00", "", "", "2026-12-14 08:00", "2026-12-15 16:00", "2026-12-14 08:00", "2026-12-15 16:00", 0, 0, "", "", "N"],
          [2001, 2, 200, 10, "B-1", "Other", "TT_Task", "TK_NotStart", 8, 8, "", "", "", "", "", "", "", "", 0, 0, "", "", "N"],
        ],
      },
      TASKPRED: {
        fields: ["task_pred_id", "task_id", "pred_task_id", "proj_id", "pred_type", "lag_hr_cnt"],
        rows: [[1, 1002, 1001, 1, "PR_FS", 16], [2, 1003, 1002, "1", "PR_SS", 15], [3, 2001, 1003, 2, "PR_FS", 0]],
      },
    }),
  );
}

const sheet = (sheets: readonly SheetData[], name: string) => sheets.find((s) => s.name === name)!;
/** Rows of a generated sheet as objects keyed by header label. */
function rows(s: SheetData): Array<Record<string, unknown>> {
  return s.rows.map((r) => Object.fromEntries(s.headers.map((h) => [h.label, r.cells.get(h.index)?.value ?? null])));
}

describe("XER reader", () => {
  it("refuses files without the ERMHDR header", () => {
    expect(() => readXer(enc("%T\tPROJECT"))).toThrow(P6ReadError);
  });

  it("reads only the used tables, keeping every field as text with its line number", () => {
    const d = readXer(testFile());
    expect(d.format).toBe("XER");
    expect(d.projects.map((p) => p.code)).toEqual(["PRJ-A"]);
    expect(d.activities).toHaveLength(4);
    expect(d.raw.map((r) => r.table)).not.toContain("CURRTYPE");
    const task = d.raw.find((r) => r.table === "TASK" && r.objectId === "1002")!;
    expect(task.record.task_code).toBe("A-1");
    expect(task.record.cstr_type).toBe("CS_MSOA");
    expect(task.line).toBeGreaterThan(1);
    expect(d.calendars.find((c) => c.name === "5D-8H")).toMatchObject({ workWeek: [1, 2, 3, 4, 5], nonWorkingDates: ["2027-01-01"], decoded: true });
  });

  it("decodes Windows-1252 exports (non UTF-8 bytes)", () => {
    const bytes = new Uint8Array([...enc("ERMHDR\r\n%T\tPROJECT\r\n%F\tproj_id\tproj_short_name\r\n%R\t1\tCaf"), 0xe9, ...enc("\r\n%E")]);
    expect(decodeText(bytes)).toContain("Café");
    expect(readXer(bytes).projects[0]!.code).toBe("Café");
  });

  it("refuses records before a field list and files without projects", () => {
    expect(() => readXer(enc("ERMHDR\r\n%T\tTASK\r\n%R\t1"))).toThrow(/field list/);
    expect(() => readXer(enc("ERMHDR\r\n%E"))).toThrow(/no project/);
  });
});

describe("P6 → import sheets conversion", () => {
  const conv = convertP6(readXer(testFile()), { rootWbsCode: "ROOT", mode: "INITIAL_IMPORT" });
  const acts = rows(sheet(conv.workbook.sheets, P6_SHEETS.ACTIVITIES));
  const byId = (id: string) => acts.find((a) => a["Activity ID"] === id)!;

  it("converts hours to days with the activity calendar and reports fractional days", () => {
    expect(byId("A-1")["Original Duration (d)"]).toBe(25); // 250 h ÷ 10 h/day
    expect(byId("A-1")["Remaining Duration (d)"]).toBe(2.5);
    expect(byId("A-1")["Total Float (d)"]).toBe(-1);
    expect(byId("A-2")["Original Duration (d)"]).toBe(2); // unknown calendar → project default 8 h
    expect(conv.issues.some((i) => i.code === "P6_FRACTIONAL_DAYS" && i.recordKey === "A-1" && i.field === "Remaining Duration")).toBe(true);
    expect(hoursToDays(null, 8)).toBeNull();
    expect(hoursToDays(12, 8)).toBe(1.5);
  });

  it("builds WBS codes from the P6 path; activities under the project node go to the root WBS", () => {
    expect(rows(sheet(conv.workbook.sheets, P6_SHEETS.WBS))).toEqual([
      { "WBS Code": "E", "WBS Name": "Engineering", "Parent WBS Code": null },
      { "WBS Code": "E.PIP", "WBS Name": "Piping", "Parent WBS Code": "E" },
    ]);
    expect(byId("A-1")["WBS Code"]).toBe("E.PIP");
    expect(byId("MS-1")["WBS Code"]).toBe("ROOT");
  });

  it("maps status / type / relationship codes and drops the time of day", () => {
    expect(byId("A-1")).toMatchObject({ "Activity Status": "In Progress", "Activity Type": "Task Dependent", "Actual Start": "2026-09-02", "Physical % Complete": 60 });
    expect(byId("MS-1")).toMatchObject({ "Activity Type": "Start Milestone", "Activity Status": "Completed" });
    const rels = rows(sheet(conv.workbook.sheets, P6_SHEETS.RELATIONSHIPS));
    // Lag on the predecessor calendar: 16 h ÷ 8 (MS-1, 5D-8H) = 2 d; 15 h ÷ 10 (A-1, 6D-10H) = 1.5 d.
    expect(rels).toEqual([
      { "Predecessor Activity ID": "MS-1", "Successor Activity ID": "A-1", "Relationship Type": "FS", "Lag (d)": 2 },
      { "Predecessor Activity ID": "A-1", "Successor Activity ID": "A-2", "Relationship Type": "SS", "Lag (d)": 1.5 },
    ]);
    expect(conv.issues.some((i) => i.code === "P6_TIME_DROPPED")).toBe(true);
  });

  it("reads a 00:00 finish as the end of the previous day", () => {
    expect(byId("A-1")["Early Finish"]).toBe("2026-12-12");
    expect(conv.issues.some((i) => i.code === "P6_MIDNIGHT_FINISH")).toBe(true);
    expect(p6Date("2026-12-13T00:00:00")).toEqual({ date: "2026-12-13", midnightFinish: true, time: true });
    expect(p6Date("13-Dec-26")).toEqual({ date: null, midnightFinish: false, time: false });
  });

  it("derives Current dates (Actual, else Early) and the critical flag from the project setting", () => {
    expect(byId("A-1")).toMatchObject({ "Current Start": "2026-09-02", "Current Finish": "2026-12-12", "Critical Flag (P6)": true });
    expect(byId("A-2")["Critical Flag (P6)"]).toBe(true); // TF 0 ≤ 0
    const longest = convertP6(readXer(testFile({ critical: "CT_DrivPath" })), { rootWbsCode: "ROOT", mode: "INITIAL_IMPORT" });
    const a2 = rows(sheet(longest.workbook.sheets, P6_SHEETS.ACTIVITIES)).find((a) => a["Activity ID"] === "A-2")!;
    expect(a2["Critical Flag (P6)"]).toBe(false); // driving_path_flag = N
    expect(longest.issues.find((i) => i.code === "P6_CRITICAL_DERIVED")!.message).toMatch(/driving path/);
  });

  it("reports constraints (not applied by the website CPM) and unknown calendars", () => {
    expect(conv.issues.find((i) => i.code === "P6_CONSTRAINT_NOT_APPLIED")).toMatchObject({ recordKey: "A-1" });
    expect(conv.issues.find((i) => i.code === "P6_UNKNOWN_CALENDAR")).toMatchObject({ recordKey: "A-2" });
  });

  it("takes BL dates from P6 Planned dates only on Initial Import; never blanks fields the format lacks", () => {
    expect(byId("A-1")["BL Start"]).toBe("2026-09-02");
    expect(conv.issues.some((i) => i.code === "P6_BL_FROM_PLANNED")).toBe(true);
    const update = convertP6(readXer(testFile()), { rootWbsCode: "ROOT", mode: "UPDATE_SCHEDULE" });
    const labels = sheet(update.workbook.sheets, P6_SHEETS.ACTIVITIES).headers.map((h) => h.label);
    expect(labels).not.toContain("BL Start");
    expect(labels).not.toContain("Actual Duration (d)"); // XER has no actual duration
    expect(update.issues.some((i) => i.code === "P6_BL_NOT_CHANGED")).toBe(true);
  });

  it("imports one project: other projects' activities and cross-project relationships are left out", () => {
    const two = convertP6(readXer(testFile({ secondProject: true })), { rootWbsCode: "ROOT", mode: "INITIAL_IMPORT" });
    expect(two.project.code).toBe("PRJ-A");
    expect(two.projects.map((p) => [p.code, p.activityCount])).toEqual([["PRJ-A", 3], ["PRJ-B", 1]]);
    expect(two.issues.some((i) => i.code === "P6_PROJECT_SELECTED")).toBe(true);
    expect(two.issues.find((i) => i.code === "P6_EXTERNAL_RELATIONSHIP")).toMatchObject({ recordKey: "A-2" });
    const b = convertP6(readXer(testFile({ secondProject: true })), { projectCode: "prj-b", rootWbsCode: "ROOT", mode: "INITIAL_IMPORT" });
    expect(rows(sheet(b.workbook.sheets, P6_SHEETS.ACTIVITIES)).map((a) => a["Activity ID"])).toEqual(["B-1"]);
    expect(b.dataDate).toBe("2026-11-30");
    expect(() => convertP6(readXer(testFile()), { projectCode: "NOPE", rootWbsCode: "ROOT", mode: "INITIAL_IMPORT" })).toThrow(/not in the P6 file/);
  });

  it("keeps the raw records of the selected project and of the used calendars only, with business keys", () => {
    const tables = conv.raw.map((r) => `${r.table}:${r.recordKey}`);
    expect(tables).toEqual(
      expect.arrayContaining(["PROJECT:PRJ-A", "CALENDAR:5D-8H", "CALENDAR:6D-10H", "PROJWBS:ROOT", "PROJWBS:E.PIP", "TASK:A-1", "TASKPRED:MS-1 → A-1", "TASKPRED:A-1 → A-2"]),
    );
    expect(tables.some((t) => t.includes("Unused") || t.includes("B-1"))).toBe(false);
    expect(conv.calendars.map((c) => [c.code, c.hoursPerDay, c.workWeek.join("")])).toEqual([["5D-8H", 8, "12345"], ["6D-10H", 10, "123456"]]);
    expect(conv.defaultCalendarCode).toBe("5D-8H");
    expect(conv.dataDate).toBe("2026-12-10");
  });
});

describe("P6 XML reader", () => {
  it("treats 0–1 percentages as fractions (with a warning)", () => {
    const xml = `<APIBusinessObjects><Project><ObjectId>1</ObjectId><Id>X</Id>
      <Activity><ObjectId>1</ObjectId><Id>A</Id><Name>a</Name><PhysicalPercentComplete>0.25</PhysicalPercentComplete></Activity>
      <Activity><ObjectId>2</ObjectId><Id>B</Id><Name>b</Name><PhysicalPercentComplete>1</PhysicalPercentComplete></Activity>
    </Project></APIBusinessObjects>`;
    const c = convertP6(readP6Xml(enc(xml)), { rootWbsCode: "R", mode: "INITIAL_IMPORT" });
    expect(rows(sheet(c.workbook.sheets, P6_SHEETS.ACTIVITIES)).map((a) => a["Physical % Complete"])).toEqual([25, 100]);
    expect(c.issues.some((i) => i.code === "P6_PERCENT_FRACTION")).toBe(true);
  });

  it("refuses XML that is not a P6 export", () => {
    expect(() => readP6Xml(enc("<html></html>"))).toThrow(/APIBusinessObjects/);
    expect(() => readP6Xml(enc("<APIBusinessObjects/>"))).toThrow(/no <Project>/);
  });
});

describe("SAMPLE P6 files", () => {
  it("the files in samples/ and public/templates match the generator", () => {
    for (const dir of ["samples/p6", "public/templates"]) {
      expect(readFileSync(`${dir}/OG_EPC_P6_Sample.xer`, "utf8"), `${dir} xer (run npm run p6:samples)`).toBe(buildP6SampleXer());
      expect(readFileSync(`${dir}/OG_EPC_P6_Sample.xml`, "utf8"), `${dir} xml (run npm run p6:samples)`).toBe(buildP6SampleXml());
    }
  });

  it("XER and XML exports of the same schedule convert to the same import data", () => {
    const fromXer = convertP6(readXer(enc(buildP6SampleXer())), { rootWbsCode: "SMP-P6", mode: "INITIAL_IMPORT" });
    const fromXml = convertP6(readP6Xml(enc(buildP6SampleXml())), { rootWbsCode: "SMP-P6", mode: "INITIAL_IMPORT" });
    for (const name of Object.values(P6_SHEETS)) {
      const a = rows(sheet(fromXer.workbook.sheets, name));
      const b = rows(sheet(fromXml.workbook.sheets, name)).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "Actual Duration (d)")));
      expect(b, name).toEqual(a);
    }
    expect(fromXml.calendars).toEqual(fromXer.calendars);
    expect(fromXer.dataDate).toBe("2026-12-10");
  });

  it("sample progress respects the logic (no out-of-sequence progress)", () => {
    const s = new Map(scheduleP6Sample().map((x) => [x.activity.id, x]));
    for (const r of P6_SAMPLE_RELATIONSHIPS) {
      const p = s.get(r.pred)!;
      const q = s.get(r.succ)!;
      if (q.status !== "TK_NotStart" && r.type === "PR_FS") expect(p.status, `${p.activity.code} → ${q.activity.code}`).toBe("TK_Complete");
      if (q.status === "TK_Complete" && r.type === "PR_FF") expect(p.status).toBe("TK_Complete");
    }
    expect([...s.values()].filter((x) => x.status === "TK_Active").length).toBeGreaterThan(0);
  });
});
