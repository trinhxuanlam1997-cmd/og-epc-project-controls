/**
 * Primavera P6 calendar decoding (pure).
 *
 * XER stores a calendar in CALENDAR.clndr_data as nested nodes, e.g.
 *   (0||CalendarData()(
 *     (0||DaysOfWeek()(
 *       (0||1()())                                 ← Sunday, no work
 *       (0||2()((0||0(s|08:00|f|12:00)())(0||1(s|13:00|f|17:00)())))   ← Monday 8 h
 *       …))
 *     (0||Exceptions()(
 *       (0||0(d|46022)())                          ← holiday (serial day, 1899-12-30 = 0)
 *       (0||1(d|46023)((0||0(s|08:00|f|17:00)()))) ← working exception
 *     ))))
 * Day numbers: 1 = Sunday … 7 = Saturday. Line breaks may be replaced by 0x7F in XER files.
 */

export interface ClndrNode {
  name: string;
  params: Record<string, string>;
  children: ClndrNode[];
}

/** Parses the clndr_data node text. Returns null when the text is not in the expected format. */
export function parseClndrData(text: string): ClndrNode | null {
  let i = 0;
  const skip = () => {
    while (i < text.length && /[\s\u007f]/.test(text[i]!)) i++;
  };
  const readUntil = (stop: string): string => {
    const start = i;
    while (i < text.length && !stop.includes(text[i]!)) i++;
    return text.slice(start, i);
  };
  const expect = (ch: string): boolean => {
    skip();
    if (text[i] !== ch) return false;
    i++;
    return true;
  };

  const node = (depth: number): ClndrNode | null => {
    if (depth > 20) return null;
    if (!expect("(")) return null;
    skip();
    // "<number>||<name>"
    readUntil("|");
    if (text.slice(i, i + 2) !== "||") return null;
    i += 2;
    const name = readUntil("(").trim();
    if (!expect("(")) return null;
    const paramText = readUntil(")");
    if (!expect(")")) return null;
    const parts = paramText.split("|");
    const params: Record<string, string> = {};
    for (let k = 0; k + 1 < parts.length; k += 2) params[parts[k]!.trim()] = parts[k + 1]!.trim();
    if (!expect("(")) return null;
    const children: ClndrNode[] = [];
    for (;;) {
      skip();
      if (text[i] === ")") {
        i++;
        break;
      }
      if (text[i] !== "(") return null;
      const child = node(depth + 1);
      if (!child) return null;
      children.push(child);
    }
    if (!expect(")")) return null;
    return { name, params, children };
  };

  return node(0);
}

/** Hours between two "HH:MM" times; a finish of 00:00 means midnight at the end of the day. */
export function intervalHours(start: string, finish: string): number {
  const toMin = (t: string) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(t.trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  };
  const s = toMin(start);
  let f = toMin(finish);
  if (Number.isNaN(s) || Number.isNaN(f)) return 0;
  if (f <= s) f += 24 * 60;
  return (f - s) / 60;
}

/** Excel / P6 serial day (0 = 1899-12-30) → ISO date. */
export function serialToIso(serial: number): string {
  const ms = Date.UTC(1899, 11, 30) + Math.round(serial) * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export interface DecodedCalendar {
  /** Hours worked per weekday, index 0 = Sunday. */
  weekHours: number[];
  nonWorkingDates: string[];
  workingDates: string[];
}

const findChild = (n: ClndrNode, name: string) => n.children.find((c) => c.name.toLowerCase() === name.toLowerCase()) ?? null;

const workHours = (n: ClndrNode): number =>
  n.children.reduce((sum, w) => sum + (w.params.s !== undefined && w.params.f !== undefined ? intervalHours(w.params.s, w.params.f) : 0), 0);

/** Decodes clndr_data: weekly hours and exception dates. Null when the text cannot be read. */
export function decodeClndrData(text: string): DecodedCalendar | null {
  const root = parseClndrData(text);
  if (!root) return null;
  const days = findChild(root, "DaysOfWeek");
  if (!days) return null;
  const weekHours = [0, 0, 0, 0, 0, 0, 0];
  for (const d of days.children) {
    const n = Number(d.name);
    if (Number.isInteger(n) && n >= 1 && n <= 7) weekHours[n - 1] = workHours(d);
  }
  const nonWorking = new Set<string>();
  const working = new Set<string>();
  const exceptions = findChild(root, "Exceptions");
  for (const e of exceptions?.children ?? []) {
    const serial = Number(e.params.d);
    if (!Number.isFinite(serial)) continue;
    const iso = serialToIso(serial);
    if (workHours(e) > 0) working.add(iso);
    else nonWorking.add(iso);
  }
  return { weekHours, nonWorkingDates: [...nonWorking].sort(), workingDates: [...working].sort() };
}

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Working weekdays (0 = Sunday) from hours per weekday. */
export function workWeekOf(weekHours: readonly number[]): number[] {
  return weekHours.flatMap((h, d) => (h > 0 ? [d] : []));
}

/**
 * Hours per day of a calendar: the P6 value when given, otherwise the most common hours of its
 * working weekdays (8 when the week has no working day).
 */
export function hoursPerDayOf(p6HoursPerDay: number | null, weekHours: readonly number[]): number {
  if (p6HoursPerDay !== null && p6HoursPerDay > 0 && p6HoursPerDay <= 24) return p6HoursPerDay;
  const counts = new Map<number, number>();
  for (const h of weekHours) if (h > 0) counts.set(h, (counts.get(h) ?? 0) + 1);
  let best = 8;
  let bestCount = 0;
  for (const [h, c] of counts) if (c > bestCount || (c === bestCount && h > best)) [best, bestCount] = [h, c];
  return Math.min(24, best);
}
