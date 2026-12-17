/**
 * Writes of material readiness: MTO items and their movements. Inputs are validated here
 * (shape, ranges, data date, running balance); permissions and append-only history are enforced
 * by the database (RLS can_manage_controls, triggers).
 */
import type { AppUser, Database } from "@/lib/db";
import { movementError, type MaterialMovement } from "@/lib/domain/materials/material-readiness";
import type { MaterialTransactionKind } from "@/lib/types/database";
import { MATERIAL_CATEGORIES, MATERIAL_UOMS, MOVEMENT_KINDS } from "./material-options";
import { ConstructionWriteError, date, num, obj, oneOf, run, text, touched, uuid } from "../construction/construction-mutations";

export async function saveMaterialItem(db: Database, user: AppUser, projectId: string, body: unknown): Promise<string> {
  const o = obj(body);
  const id = uuid(o.id, "Material item", true);
  const values = [
    uuid(o.activityId, "Activity"),
    text(o.code, "Code", 60),
    text(o.description, "Description", 300),
    oneOf(o.category, MATERIAL_CATEGORIES.map((c) => c.key), "Category"),
    oneOf(o.uom, MATERIAL_UOMS, "Unit"),
    num(o.requiredQuantity, "Required quantity", { min: 0.001 }),
    date(o.needDate, "Need date", true),
    text(o.supplier, "Supplier", 200, true),
    text(o.poNumber, "PO number", 60, true),
    date(o.poDate, "PO date", true),
    date(o.eta, "ETA", true),
    text(o.remarks, "Remarks", 1000, true),
  ] as const;
  return run(db, user, async (tx) => {
    if (id) {
      // The required quantity cannot drop below what the receipts already allow (150 % rule).
      const received = (await tx.query<{ r: number }>(
        `select coalesce(sum(case when reverses_id is null then quantity else -quantity end) filter (where kind = 'RECEIPT'), 0)::float8 as r
         from public.material_transactions where material_id = $1 and project_id = $2`,
        [id, projectId],
      )).rows[0]!.r;
      if (received > (values[5] as number) * 1.5 + 1e-9) {
        throw new ConstructionWriteError(`Already received ${received}: the required quantity cannot be lower than ${Math.ceil((received / 1.5) * 1000) / 1000}.`);
      }
      touched(
        await tx.query(
          `update public.material_items set activity_id = $2, code = $3, description = $4, category = $5, uom = $6, required_quantity = $7, need_date = $8,
                  supplier = $9, po_number = $10, po_date = $11, eta = $12, remarks = $13
           where id = $1 and project_id = $14`,
          [id, ...values, projectId],
        ),
      );
      return id;
    }
    const r = await tx.query<{ id: string }>(
      `insert into public.material_items (project_id, activity_id, code, description, category, uom, required_quantity, need_date, supplier, po_number, po_date, eta, remarks)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
      [projectId, ...values],
    );
    return r.rows[0]!.id;
  });
}

/** Deletes an item only while it has no movement (movements are history and are never deleted). */
export async function deleteMaterialItem(db: Database, user: AppUser, projectId: string, id: string): Promise<void> {
  const itemId = uuid(id, "Material item")!;
  await run(db, user, async (tx) => {
    const used = (await tx.query<{ n: number }>("select count(*)::int n from public.material_transactions where material_id = $1 and project_id = $2", [itemId, projectId])).rows[0]!.n;
    if (used > 0) throw new ConstructionWriteError(`The item has ${used} movement(s): it cannot be deleted. Movements are kept as history.`);
    touched(await tx.query("delete from public.material_items where id = $1 and project_id = $2", [itemId, projectId]));
  });
}

/**
 * Records a receipt / issue / return, or the reversal of an earlier entry (`reversesId`: same
 * kind and quantity, never dated before the original). Checked against the data date, the running
 * balance and the 150 % over-receipt limit with the item locked.
 */
export async function recordMaterialMovement(db: Database, user: AppUser, projectId: string, body: unknown): Promise<string> {
  const o = obj(body);
  const materialId = uuid(o.materialId, "Material item")!;
  const reversesId = uuid(o.reversesId, "Reversed entry", true);
  const transactionDate = date(o.date, "Date")!;
  const reference = text(o.reference, "Reference", 100, true);
  const remarks = text(o.remarks, "Remarks", 1000, true);
  return run(db, user, async (tx) => {
    const item = (await tx.query<{ required: number; d: string | null }>(
      `select m.required_quantity::float8 as required, p.current_data_date::text as d
       from public.material_items m join public.projects p on p.id = m.project_id where m.id = $1 and m.project_id = $2 for update of m`,
      [materialId, projectId],
    )).rows[0];
    if (!item) throw new ConstructionWriteError("Material item not found.");
    const existing = (await tx.query<{ id: string; kind: MaterialTransactionKind; d: string; quantity: number; reverses_id: string | null }>(
      "select id, kind::text as kind, transaction_date::text as d, quantity::float8, reverses_id from public.material_transactions where material_id = $1",
      [materialId],
    )).rows;
    const movements: MaterialMovement[] = existing.map((m) => ({ id: m.id, kind: m.kind, date: m.d, quantity: m.quantity, reversesId: m.reverses_id }));
    let kind: MaterialTransactionKind;
    let quantity: number;
    if (reversesId) {
      const original = movements.find((m) => m.id === reversesId);
      if (!original) throw new ConstructionWriteError("The entry to reverse does not belong to this material item.");
      kind = original.kind;
      quantity = original.quantity;
    } else {
      kind = oneOf(o.kind, MOVEMENT_KINDS.map((k) => k.key), "Movement");
      quantity = num(o.quantity, "Quantity", { min: 0.001 })!;
    }
    const problem = movementError({ requiredQuantity: item.required, movements }, { id: "new", kind, date: transactionDate, quantity, reversesId }, item.d);
    if (problem) throw new ConstructionWriteError(problem);
    const r = await tx.query<{ id: string }>(
      `insert into public.material_transactions (project_id, material_id, kind, transaction_date, quantity, reference, remarks, reverses_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [projectId, materialId, kind, transactionDate, quantity, reference, remarks, reversesId],
    );
    return r.rows[0]!.id;
  });
}
