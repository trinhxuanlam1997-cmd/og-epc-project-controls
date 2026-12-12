"use client";

import { SHEET_DEFS, MODE_SHEETS, requiredFields } from "@/lib/importers/field-definitions";
import { checkMapping } from "@/lib/importers/column-mapping";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { NativeSelect, Notice } from "./controls";
import type { ImportMode, ImportSheetType, InspectResponse, SheetChoice } from "./types";

export function SheetSelector({
  inspect,
  mode,
  choices,
  onChange,
}: {
  inspect: InspectResponse;
  mode: ImportMode;
  choices: SheetChoice[];
  onChange: (choices: SheetChoice[]) => void;
}) {
  const allowed = MODE_SHEETS[mode].allowed;
  const chosen = new Map(choices.map((c) => [c.sheetName, c]));

  function toggle(sheetName: string, on: boolean, type: ImportSheetType | null) {
    const info = inspect.sheets.find((s) => s.name === sheetName)!;
    if (!on || !type) return onChange(choices.filter((c) => c.sheetName !== sheetName));
    const mapping = info.detectedType === type && info.mapping ? { ...info.mapping } : {};
    onChange([...choices.filter((c) => c.sheetName !== sheetName && c.type !== type), { sheetName, type, mapping }]);
  }

  function changeType(sheetName: string, type: ImportSheetType) {
    toggle(sheetName, true, type);
  }

  const missingRequired = MODE_SHEETS[mode].required.filter((t) => !choices.some((c) => c.type === t));

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">Import</TableHead>
              <TableHead>Sheet in file</TableHead>
              <TableHead className="text-right">Data rows</TableHead>
              <TableHead>Detected as</TableHead>
              <TableHead className="min-w-48">Import as</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {inspect.sheets.map((s) => {
              const choice = chosen.get(s.name);
              const type = choice?.type ?? (s.detectedType && allowed.includes(s.detectedType) ? s.detectedType : null);
              return (
                <TableRow key={s.name} className={cn(!s.detectedType && "text-muted-foreground")}>
                  <TableCell>
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--primary)]"
                      aria-label={`Import sheet ${s.name}`}
                      checked={Boolean(choice)}
                      disabled={!type || s.headers.length === 0}
                      onChange={(e) => toggle(s.name, e.target.checked, type)}
                    />
                  </TableCell>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.rowCount}</TableCell>
                  <TableCell>
                    {s.detectedType ? <Badge variant="secondary">{SHEET_DEFS[s.detectedType].label}</Badge> : <span className="text-xs">Not an import sheet</span>}
                  </TableCell>
                  <TableCell>
                    <NativeSelect
                      aria-label={`Import ${s.name} as`}
                      value={type ?? ""}
                      disabled={s.headers.length === 0}
                      onChange={(e) => (e.target.value ? changeType(s.name, e.target.value as ImportSheetType) : toggle(s.name, false, null))}
                      className="h-8"
                    >
                      <option value="">— Do not import —</option>
                      {allowed.map((t) => (
                        <option key={t} value={t}>
                          {SHEET_DEFS[t].templateName} ({SHEET_DEFS[t].label})
                        </option>
                      ))}
                    </NativeSelect>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {missingRequired.length > 0 && (
        <Notice tone="warning">Select a sheet for: {missingRequired.map((t) => SHEET_DEFS[t].templateName).join(", ")} (required for this import type).</Notice>
      )}
      {mode === "PROGRESS_UPDATE" && (
        <p className="text-xs text-muted-foreground">Progress Update reads 03_Progress and/or the progress columns of 01_Activities only. Schedule dates and logic are not changed.</p>
      )}
    </div>
  );
}

export function mappingProblems(inspect: InspectResponse, mode: ImportMode, choice: SheetChoice) {
  const info = inspect.sheets.find((s) => s.name === choice.sheetName);
  return info ? checkMapping(SHEET_DEFS[choice.type], mode, choice.mapping, info.headers) : [];
}

export function ColumnMapper({
  inspect,
  mode,
  choices,
  onChange,
}: {
  inspect: InspectResponse;
  mode: ImportMode;
  choices: SheetChoice[];
  onChange: (choices: SheetChoice[]) => void;
}) {
  return (
    <div className="space-y-5">
      {choices.map((choice) => {
        const info = inspect.sheets.find((s) => s.name === choice.sheetName)!;
        const def = SHEET_DEFS[choice.type];
        const required = new Set(requiredFields(def, mode).map((f) => f.key));
        const problems = mappingProblems(inspect, mode, choice);
        const used = new Map<number, number>();
        for (const v of Object.values(choice.mapping)) if (v !== null) used.set(v, (used.get(v) ?? 0) + 1);
        const fields = mode === "PROGRESS_UPDATE" && choice.type === "ACTIVITIES" ? def.fields.filter((f) => f.progress || f.key === "projectId") : def.fields;
        return (
          <div key={choice.sheetName} className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {choice.sheetName} <span className="font-normal text-muted-foreground">→ {def.label}</span>
              </h3>
              <span className="text-xs text-muted-foreground">
                {Object.values(choice.mapping).filter((v) => v !== null).length} of {def.fields.length} fields mapped
              </span>
            </div>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>System field</TableHead>
                    <TableHead className="min-w-56">Column in file</TableHead>
                    <TableHead>First row value</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {fields.map((f) => {
                    const col = choice.mapping[f.key] ?? null;
                    const duplicate = col !== null && (used.get(col) ?? 0) > 1;
                    const missing = required.has(f.key) && col === null;
                    return (
                      <TableRow key={f.key}>
                        <TableCell className="whitespace-nowrap">
                          {f.label}
                          {required.has(f.key) && <span className="ml-1 text-critical" title="Required">*</span>}
                        </TableCell>
                        <TableCell>
                          <NativeSelect
                            aria-label={`Column for ${f.label}`}
                            aria-invalid={missing || duplicate}
                            className={cn("h-8", (missing || duplicate) && "border-critical")}
                            value={col ?? ""}
                            onChange={(e) =>
                              onChange(
                                choices.map((c) =>
                                  c.sheetName === choice.sheetName ? { ...c, mapping: { ...c.mapping, [f.key]: e.target.value ? Number(e.target.value) : null } } : c,
                                ),
                              )
                            }
                          >
                            <option value="">— Not mapped —</option>
                            {info.headers.map((h) => (
                              <option key={h.index} value={h.index}>
                                {h.letter}: {h.label}
                              </option>
                            ))}
                          </NativeSelect>
                        </TableCell>
                        <TableCell className="max-w-64 truncate text-xs text-muted-foreground">{col !== null ? (info.sample[col] ?? "") : ""}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            {problems.length > 0 && (
              <Notice tone="error">
                <ul className="list-disc pl-4">
                  {problems.map((p) => (
                    <li key={`${p.field}-${p.message}`}>
                      {p.field}: {p.message}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
          </div>
        );
      })}
    </div>
  );
}
