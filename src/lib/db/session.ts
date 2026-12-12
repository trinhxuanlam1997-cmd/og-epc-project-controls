import type { AppUser, Database, Queryable } from "./types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs `fn` in one transaction as the given user: role `authenticated` and auth.uid() = user.id,
 * exactly like a Supabase request, so Row Level Security decides what the user may read or write.
 * Any error rolls the whole transaction back.
 */
export async function withUserTransaction<T>(db: Database, user: Pick<AppUser, "id">, fn: (tx: Queryable) => Promise<T>): Promise<T> {
  if (!UUID.test(user.id)) throw new Error("Invalid user id");
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user.id]);
    await tx.exec("set local role authenticated");
    return fn(tx);
  });
}
