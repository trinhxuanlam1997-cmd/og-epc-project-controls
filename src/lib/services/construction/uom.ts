import type { QuantityUom } from "@/lib/types/database";

/** Display labels of the quantity units (shared by server and client). */
export const UOM_LABEL: Record<QuantityUom, string> = { DI: "DI", INCH_DIA: "Inch Dia", TON: "Ton", METER: "Meter", LOT: "Lot", NOS: "Nos", M3: "m3", WELD: "Weld" };
