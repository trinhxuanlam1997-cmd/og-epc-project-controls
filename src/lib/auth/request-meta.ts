/** Client IP and user agent of the current request (for the security log). */
import "server-only";
import { headers } from "next/headers";
import type { RequestMeta } from "./security-log";

export async function requestMeta(): Promise<RequestMeta> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  return { ip, userAgent: h.get("user-agent") };
}
