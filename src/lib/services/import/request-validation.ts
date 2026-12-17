/** Validates import requests coming from the browser (never trusted). */
import { isIsoDate } from "@/lib/domain/dates";
import { SHEET_DEFS } from "@/lib/importers/field-definitions";
import { IMPORT_MODES, type ImportMode, type ImportSheetType } from "@/lib/importers/import-types";
import { REGISTER_SHEET_DEFS, type RegisterSheetType } from "@/lib/importers/register/register-sheets";
import type { ImportRequest, NewProjectInput } from "./import-service";
import type { RegisterImportRequest } from "./register-import-service";

export class BadRequestError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODES = new Set<string>(IMPORT_MODES.map((m) => m.mode));
const SHEET_TYPES = new Set<string>(Object.keys(SHEET_DEFS));

function obj(v: unknown, what: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new BadRequestError(`${what} must be an object.`);
  return v as Record<string, unknown>;
}
function text(v: unknown, what: string, max = 500): string {
  if (typeof v !== "string" || v.trim() === "") throw new BadRequestError(`${what} is required.`);
  if (v.length > max) throw new BadRequestError(`${what} is too long.`);
  return v.trim();
}
function optionalText(v: unknown, what: string, max = 2000): string | null {
  if (v === undefined || v === null || v === "") return null;
  return text(v, what, max);
}
function stringList(v: unknown, what: string): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string") || v.length > 100_000) throw new BadRequestError(`${what} must be a list of text.`);
  return v as string[];
}
export function isoDate(v: unknown, what: string): string {
  if (typeof v !== "string" || !isIsoDate(v)) throw new BadRequestError(`${what} must be a date (YYYY-MM-DD).`);
  return v;
}
export function uuid(v: unknown, what: string): string {
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequestError(`${what} is not a valid id.`);
  return v;
}

export function parseImportRequest(json: unknown): ImportRequest {
  const o = obj(json, "Request");
  const mode = text(o.mode, "Import mode");
  if (!MODES.has(mode)) throw new BadRequestError(`Unknown import mode "${mode}".`);
  if (!Array.isArray(o.selections) || o.selections.length > 10) throw new BadRequestError("Sheet selection is invalid.");
  const selections = o.selections.map((raw, i) => {
    const s = obj(raw, `Sheet selection ${i + 1}`);
    const type = text(s.type, "Sheet type");
    if (!SHEET_TYPES.has(type)) throw new BadRequestError(`Unknown sheet type "${type}".`);
    const mappingIn = obj(s.mapping, "Column mapping");
    const mapping: Record<string, number | null> = {};
    for (const f of SHEET_DEFS[type as ImportSheetType].fields) {
      const col = mappingIn[f.key];
      if (col === null || col === undefined) mapping[f.key] = null;
      else if (typeof col === "number" && Number.isInteger(col) && col >= 1 && col <= 16384) mapping[f.key] = col;
      else throw new BadRequestError(`Column mapping of "${f.label}" is invalid.`);
    }
    return { sheetName: text(s.sheetName, "Sheet name", 100), type: type as ImportSheetType, mapping };
  });
  const del = o.selectedDeletions === undefined || o.selectedDeletions === null ? {} : obj(o.selectedDeletions, "Deletions");
  return {
    projectId: uuid(o.projectId, "Project"),
    dataDate: isoDate(o.dataDate, "Data Date"),
    mode: mode as ImportMode,
    fileName: text(o.fileName, "File name", 255),
    selections,
    selectedDeletions: { activities: stringList(del.activities, "Activities to delete"), relationships: stringList(del.relationships, "Relationships to delete") },
    baselineSource: optionalText(o.baselineSource, "Baseline source", 100),
    p6Project: optionalText(o.p6Project, "P6 project", 100),
    notes: optionalText(o.notes, "Notes"),
  };
}

export function parseNewProject(json: unknown): NewProjectInput {
  const o = obj(json, "Project");
  const code = text(o.code, "Project code", 50);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(code)) throw new BadRequestError("Project code may contain letters, digits, '.', '_' and '-' only.");
  const startDate = isoDate(o.startDate, "Start date");
  const plannedFinishDate = isoDate(o.plannedFinishDate, "Planned finish date");
  if (plannedFinishDate < startDate) throw new BadRequestError("Planned finish date must be on or after the start date.");
  return { code, name: text(o.name, "Project name", 200), startDate, plannedFinishDate, client: optionalText(o.client, "Client", 200) };
}

/** Request of a "Site & register data" import (sheet types and column mapping checked here). */
export function parseRegisterImportRequest(json: unknown): RegisterImportRequest {
  const o = obj(json, "Request");
  if (!Array.isArray(o.selections) || o.selections.length > 10) throw new BadRequestError("Sheet selection is invalid.");
  const selections = o.selections.map((raw, i) => {
    const s = obj(raw, `Sheet selection ${i + 1}`);
    const type = text(s.type, "Sheet type");
    if (!Object.hasOwn(REGISTER_SHEET_DEFS, type)) throw new BadRequestError(`Unknown sheet type "${type}".`);
    const mappingIn = obj(s.mapping, "Column mapping");
    const mapping: Record<string, number | null> = {};
    for (const f of REGISTER_SHEET_DEFS[type as RegisterSheetType].fields) {
      const col = mappingIn[f.key];
      if (col === null || col === undefined) mapping[f.key] = null;
      else if (typeof col === "number" && Number.isInteger(col) && col >= 1 && col <= 16384) mapping[f.key] = col;
      else throw new BadRequestError(`Column mapping of "${f.label}" is invalid.`);
    }
    return { sheetName: text(s.sheetName, "Sheet name", 100), type: type as RegisterSheetType, mapping };
  });
  return { projectId: uuid(o.projectId, "Project"), fileName: text(o.fileName, "File name", 255), selections, notes: optionalText(o.notes, "Notes") };
}
