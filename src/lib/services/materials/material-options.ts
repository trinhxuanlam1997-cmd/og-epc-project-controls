/** Material option lists (client-safe: no database import). */
import type { MaterialCategory, MaterialTransactionKind, MaterialUom } from "@/lib/types/database";

export const MATERIAL_CATEGORIES: ReadonlyArray<{ key: MaterialCategory; label: string }> = [
  { key: "PIPE", label: "Pipe" },
  { key: "FITTING", label: "Fittings" },
  { key: "VALVE", label: "Valves" },
  { key: "FLANGE_BOLTING", label: "Flanges & Bolting" },
  { key: "STEEL", label: "Structural Steel" },
  { key: "CABLE", label: "Cable" },
  { key: "INSTRUMENT", label: "Instruments" },
  { key: "EQUIPMENT", label: "Equipment" },
  { key: "CIVIL", label: "Civil Materials" },
  { key: "BULK", label: "Bulk Materials" },
  { key: "OTHER", label: "Other" },
];
export const MATERIAL_UOMS: readonly MaterialUom[] = ["NOS", "SET", "METER", "KG", "TON", "M2", "M3", "LOT", "DI"];
export const MOVEMENT_KINDS: ReadonlyArray<{ key: MaterialTransactionKind; label: string }> = [
  { key: "RECEIPT", label: "Receipt at site" },
  { key: "ISSUE", label: "Issue to construction" },
  { key: "RETURN", label: "Return to store" },
];
export const MATERIAL_CATEGORY_LABEL = Object.fromEntries(MATERIAL_CATEGORIES.map((c) => [c.key, c.label])) as Record<MaterialCategory, string>;
