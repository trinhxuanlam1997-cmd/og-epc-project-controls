import { createHash } from "node:crypto";

/**
 * Deterministic UUID (RFC 4122 version-5 layout, SHA-1 of the joined parts) so that seed data has
 * stable primary keys across runs and foreign keys can be built without a database round-trip.
 */
export function deterministicUuid(...parts: Array<string | number>): string {
  const hash = createHash("sha1").update(parts.join("\u001f")).digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // RFC 4122 variant
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
