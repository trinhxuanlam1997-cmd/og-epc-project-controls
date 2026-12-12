"use client";

import { Loader2, Save } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ConstructionData } from "@/lib/services/construction/construction-service";
import { Field, NativeSelect, Notice, TextInput } from "../data-import/controls";
import { useConstructionApi } from "./use-post";

/** Manpower entry for a date / discipline / contractor / area (updates the existing record). */
export function ManpowerEntry({ data }: { data: ConstructionData }) {
  const api = useConstructionApi(data.project.id);
  const [f, setF] = useState({ reportDate: data.project.dataDate ?? "", disciplineId: "", contractorId: "", areaId: "", planned: "", actual: "", required: "", overtimeHours: "", remarks: "" });
  const [saved, setSaved] = useState(false);
  const existing = data.manpower.entries.find((e) => e.date === f.reportDate && e.disciplineId === f.disciplineId && (e.contractorId ?? "") === f.contractorId && (e.areaId ?? "") === f.areaId);
  const load = (patch: Partial<typeof f>) => {
    const next = { ...f, ...patch };
    const e = data.manpower.entries.find((x) => x.date === next.reportDate && x.disciplineId === next.disciplineId && (x.contractorId ?? "") === next.contractorId && (x.areaId ?? "") === next.areaId);
    setF(e ? { ...next, planned: String(e.planned), actual: e.actual === null ? "" : String(e.actual), required: e.required === null ? "" : String(e.required), overtimeHours: e.overtimeHours === null ? "" : String(e.overtimeHours), remarks: e.remarks ?? "" } : next);
    setSaved(false);
  };
  const save = async () => {
    const ok = await api.send("manpower", {
      reportDate: f.reportDate,
      disciplineId: f.disciplineId,
      contractorId: f.contractorId || null,
      areaId: f.areaId || null,
      planned: Number(f.planned || 0),
      actual: f.actual === "" ? null : Number(f.actual),
      required: f.required === "" ? null : Number(f.required),
      overtimeHours: f.overtimeHours === "" ? null : Number(f.overtimeHours),
      remarks: f.remarks || null,
    });
    setSaved(ok);
  };
  const num = (k: "planned" | "actual" | "required" | "overtimeHours", label: string, step = "1") => (
    <div className="w-28">
      <Field label={label} htmlFor={`mp-${k}`}>
        <TextInput id={`mp-${k}`} type="number" min={0} step={step} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      </Field>
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-36">
          <Field label="Date" htmlFor="mp-date">
            <TextInput id="mp-date" type="date" value={f.reportDate} onChange={(e) => load({ reportDate: e.target.value })} />
          </Field>
        </div>
        <div className="w-44">
          <Field label="Discipline" htmlFor="mp-disc">
            <NativeSelect id="mp-disc" value={f.disciplineId} onChange={(e) => load({ disciplineId: e.target.value })}>
              <option value="">— Select —</option>
              {data.disciplines.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="w-48">
          <Field label="Contractor" htmlFor="mp-con">
            <NativeSelect id="mp-con" value={f.contractorId} onChange={(e) => load({ contractorId: e.target.value })}>
              <option value="">— None —</option>
              {data.contractors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="w-40">
          <Field label="Area" htmlFor="mp-area">
            <NativeSelect id="mp-area" value={f.areaId} onChange={(e) => load({ areaId: e.target.value })}>
              <option value="">— None —</option>
              {data.areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        {num("planned", "Planned")}
        {num("actual", "Actual")}
        {num("required", "Required")}
        {num("overtimeHours", "Overtime (h)", "0.5")}
        <div className="w-48">
          <Field label="Remarks" htmlFor="mp-rem">
            <TextInput id="mp-rem" value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} />
          </Field>
        </div>
        <Button type="button" onClick={save} disabled={api.busy || !f.reportDate || !f.disciplineId}>
          {api.busy ? <Loader2 className="animate-spin" /> : <Save />} {existing ? "Update" : "Save"}
        </Button>
      </div>
      <p className="text-[11px] text-muted-foreground">{existing ? "A record exists for this date / discipline / contractor / area: it will be updated." : "New record."} Shortage = required (or planned) − actual.</p>
      {api.error && <Notice tone="error">{api.error}</Notice>}
      {saved && !api.error && <Notice tone="success">Manpower saved.</Notice>}
    </div>
  );
}
