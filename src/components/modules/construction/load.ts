/** Server loader shared by the construction pages (selection from the header). */
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import type { SearchParamsRecord } from "@/lib/navigation/selection";
import { getSelection } from "@/lib/services/context-service";
import { getConstructionData, type ConstructionData } from "@/lib/services/construction/construction-service";

export type ConstructionLoad = { kind: "ok"; data: ConstructionData; isSample: boolean } | { kind: "empty" } | { kind: "error" };

export async function loadConstruction(params: SearchParamsRecord): Promise<ConstructionLoad> {
  try {
    const selection = await getSelection(params);
    if (!selection?.project.dbId) return { kind: "empty" };
    const data = await getConstructionData(await getDatabase(), await getCurrentUser(), selection.project.dbId);
    return { kind: "ok", data, isSample: selection.project.isSample === true };
  } catch (error) {
    console.error(error);
    return { kind: "error" };
  }
}
