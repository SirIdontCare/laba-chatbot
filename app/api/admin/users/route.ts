import { requestUser } from "../../../../lib/supabase-server";
import { sameOrigin } from "../../../../lib/request-origin";
import { AUTH_MESSAGES } from "../../../../lib/auth-messages";
import { isAdmin, NO_ACCESS_MESSAGE } from "../../../../lib/admin";
import { logSecurityEvent, SECURITY_EVENT_KINDS } from "../../../../lib/security-events";
import { ACCOUNT_ACTION_MESSAGES, setAccountBlocked } from "../../../../lib/admin-panel";

// Blokada i odblokowanie konta z panelu /admin/users. Kolejność: zalogowana osoba (401),
// własne źródło żądania (403), ADMIN_EMAILS (403 + log), dopiero potem dane z przeglądarki.
// setAccountBlocked sprawdza administratora jeszcze raz i weryfikuje identyfikator konta.

const json = (body: unknown, status: number) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const user = await requestUser(request);
  if (!user) return json({ error: AUTH_MESSAGES.unauthorized }, 401);
  if (!sameOrigin(request)) return json({ error: AUTH_MESSAGES.origin }, 403);
  if (!isAdmin(user)) {
    await logSecurityEvent(user, SECURITY_EVENT_KINDS.access, "POST /api/admin/users");
    return json({ error: `${NO_ACCESS_MESSAGE}.` }, 403);
  }
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: ACCOUNT_ACTION_MESSAGES.input }, 400); }
  const result = await setAccountBlocked(user, body);
  if (!result.ok) return json({ error: result.message }, result.status);
  return json({ blocked: result.blocked, logged: result.logged, message: result.message }, 200);
}
