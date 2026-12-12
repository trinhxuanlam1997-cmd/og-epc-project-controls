import { AuthError, changePassword, listSessions, requestPasswordReset, resetPassword, revokeSessions, signIn, signOut } from "@/lib/auth/auth-service";
import { getCurrentUser, getSessionUser } from "@/lib/auth/current-user";
import { requestMeta } from "@/lib/auth/request-meta";
import { handleError, jsonError } from "../../_shared/http";

type Ctx = { params: Promise<{ action: string }> };

const STATUS: Record<AuthError["code"], number> = { INVALID_CREDENTIALS: 401, LOCKED: 429, INVALID_TOKEN: 400, WEAK_PASSWORD: 400, INVALID_INPUT: 400, EMAIL_TAKEN: 409 };

/** Only same-site relative paths are accepted as the post-login destination. */
function safeNext(v: unknown): string {
  return typeof v === "string" && /^\/(?!\/)[^\s\\]*$/.test(v) && !v.startsWith("/login") ? v : "/executive-summary";
}

/** POST /api/auth/{login|logout|forgot|reset|password|sessions} */
export async function POST(request: Request, { params }: Ctx) {
  try {
    const { action } = await params;
    const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    const meta = await requestMeta();
    switch (action) {
      case "login":
        await signIn(body.email, body.password, meta);
        return Response.json({ ok: true, next: safeNext(body.next) });
      case "logout":
        await signOut(meta, await getSessionUser());
        return Response.json({ ok: true });
      case "forgot":
        await requestPasswordReset(body.email, new URL(request.url).origin, meta);
        return Response.json({ ok: true, message: "If the address belongs to an active account, a reset link has been sent." });
      case "reset":
        await resetPassword(body.token, body.password, meta, await getSessionUser());
        return Response.json({ ok: true });
      case "password":
        await changePassword(await getCurrentUser(), body.currentPassword, body.newPassword, meta);
        return Response.json({ ok: true });
      case "sessions": {
        const which = typeof body.session === "string" ? body.session : "";
        if (!which) return jsonError(400, "Session to revoke is required.");
        await revokeSessions(await getCurrentUser(), which, meta);
        return Response.json({ ok: true });
      }
      default:
        return jsonError(404, "Unknown action.");
    }
  } catch (error) {
    if (error instanceof AuthError) return jsonError(STATUS[error.code], error.message);
    return handleError(error);
  }
}

/** GET /api/auth/sessions – the signed-in user's active sessions. */
export async function GET(_request: Request, { params }: Ctx) {
  try {
    const { action } = await params;
    if (action !== "sessions") return jsonError(404, "Unknown action.");
    return Response.json({ sessions: await listSessions(await getCurrentUser()) });
  } catch (error) {
    return handleError(error);
  }
}
