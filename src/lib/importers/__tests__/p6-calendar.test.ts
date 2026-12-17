import { describe, expect, it } from "vitest";
import { decodeClndrData, hoursPerDayOf, intervalHours, parseClndrData, serialToIso, workWeekOf } from "../p6/p6-calendar";

// Calendar text as written by P6 (line breaks replaced by 0x7F inside an XER record).
const STANDARD =
  "(0||CalendarData()(\u007f  (0||DaysOfWeek()(\u007f    (0||1()())\u007f    (0||2()(\u007f      (0||0(s|08:00|f|12:00)())\u007f      (0||1(s|13:00|f|17:00)())))\u007f" +
  "    (0||3()((0||0(s|08:00|f|12:00)())(0||1(s|13:00|f|17:00)())))(0||4()((0||0(s|08:00|f|12:00)())(0||1(s|13:00|f|17:00)())))" +
  "(0||5()((0||0(s|08:00|f|12:00)())(0||1(s|13:00|f|17:00)())))(0||6()((0||0(s|08:00|f|12:00)())(0||1(s|13:00|f|16:00)())))(0||7()())))\u007f" +
  "  (0||VIEW(ShowTotal|Y)())\u007f  (0||Exceptions()(\u007f    (0||0(d|46388)())\u007f    (0||1(d|46389)(\u007f      (0||0(s|08:00|f|12:00)())))))))";

describe("P6 calendar decoding", () => {
  it("parses the nested clndr_data structure", () => {
    const root = parseClndrData(STANDARD);
    expect(root?.name).toBe("CalendarData");
    expect(root?.children.map((c) => c.name)).toEqual(["DaysOfWeek", "VIEW", "Exceptions"]);
    expect(root?.children[1]!.params).toEqual({ ShowTotal: "Y" });
  });

  it("reads hours per weekday (1 = Sunday … 7 = Saturday) and exception dates", () => {
    const cal = decodeClndrData(STANDARD)!;
    expect(cal.weekHours).toEqual([0, 8, 8, 8, 8, 7, 0]);
    // Serial days count from 1899-12-30 (Excel / P6 convention).
    expect(cal.nonWorkingDates).toEqual([serialToIso(46388)]);
    expect(cal.workingDates).toEqual([serialToIso(46389)]);
    expect(serialToIso(46388)).toBe("2027-01-01");
    expect(workWeekOf(cal.weekHours)).toEqual([1, 2, 3, 4, 5]);
  });

  it("returns null for text that is not P6 calendar data", () => {
    expect(decodeClndrData("")).toBeNull();
    expect(decodeClndrData("(0||CalendarData()(")).toBeNull();
    expect(decodeClndrData("(0||CalendarData()())")).toBeNull(); // no DaysOfWeek
  });

  it("computes interval hours, a 00:00 finish being midnight", () => {
    expect(intervalHours("08:00", "12:00")).toBe(4);
    expect(intervalHours("13:30", "17:00")).toBe(3.5);
    expect(intervalHours("00:00", "00:00")).toBe(24);
    expect(intervalHours("22:00", "06:00")).toBe(8);
    expect(intervalHours("x", "06:00")).toBe(0);
  });

  it("uses the P6 hours per day, otherwise the most common working-day length", () => {
    expect(hoursPerDayOf(10, [0, 8, 8, 8, 8, 8, 0])).toBe(10);
    expect(hoursPerDayOf(null, [0, 8, 8, 8, 8, 7, 0])).toBe(8);
    expect(hoursPerDayOf(null, [0, 0, 0, 0, 0, 0, 0])).toBe(8);
    expect(hoursPerDayOf(0, [10, 10, 10, 10, 10, 10, 10])).toBe(10);
    expect(hoursPerDayOf(30, [0, 9, 9, 9, 9, 9, 0])).toBe(9);
  });
});
