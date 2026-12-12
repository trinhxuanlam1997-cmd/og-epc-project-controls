/** Shapes returned by the /api/import and /api/projects routes (type-only imports). */
import type { ImportPlan, ImportSummary } from "@/lib/importers/import-plan";
import type { SheetInfo } from "@/lib/importers/import-pipeline";
import type { ImportIssue, ImportMode, ImportSheetType } from "@/lib/importers/import-types";
import type { WriteCounts } from "@/lib/services/import/import-writer";
import type { ImportBatchSummary, ProjectOption } from "@/lib/services/import/import-service";

export type { ImportBatchSummary, ImportIssue, ImportMode, ImportSheetType, ImportSummary, ProjectOption, SheetInfo, WriteCounts };

export interface InspectResponse {
  fileName: string;
  fileSize: number;
  fileHash: string;
  sheets: SheetInfo[];
  suggestedDataDate: string | null;
}

export type PreviewPlan = Omit<ImportPlan, "rows">;

export interface PreviewResponse {
  plan: PreviewPlan;
  issues: ImportIssue[];
  summary: ImportSummary;
  canCommit: boolean;
  fileHash: string;
  stateToken: string;
}

export type CommitResponse =
  | { ok: true; batchId: string; counts: WriteCounts; summary: ImportSummary }
  | { ok: false; batchId: string | null; reason: "VALIDATION" | "STALE" | "FAILED"; message: string; issues: ImportIssue[] };

/** Sheet chosen for import with its (editable) mapping. */
export interface SheetChoice {
  sheetName: string;
  type: ImportSheetType;
  mapping: Record<string, number | null>;
}
