import { hasAutomationSecret, unauthorizedResponse } from "../../../lib/automation-auth";
import { warsawLabel } from "../../../lib/briefing";
import { handleWebhookEvent, parseWebhookEvent, WEBHOOK_MAX_CHARS, type WebhookErrorCode } from "../../../lib/webhook";

// Endpoint dla automatu: zamiast zalogowanej osoby sprawdza sekret WEBHOOK_SECRET
// z nagłówka Authorization. Odmowa (401) zapada, zanim odczytamy dane albo wywołamy model.
// Reakcja to notatka dla człowieka zapisana w tabeli briefings; nic nie jest wysyłane dalej.
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "no-store" };
const badRequest = (message: string, status = 400) =>
  Response.json({ ok: false, error: { code: "input", message } }, { status, headers: NO_STORE });

const STATUS: Record<WebhookErrorCode, number> = { configuration: 500, model: 502, save: 500, interrupted: 503 };

export async function POST(request: Request) {
  if (!hasAutomationSecret(request, "WEBHOOK_SECRET")) return unauthorizedResponse();

  const text = await request.text();
  if (text.length > WEBHOOK_MAX_CHARS) {
    return badRequest(`Zdarzenie jest za duże (limit ${WEBHOOK_MAX_CHARS.toLocaleString("pl-PL")} znaków).`, 413);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return badRequest("Treść żądania nie jest poprawnym JSON-em. Wyślij obiekt z polami event_id, type i data.");
  }
  const parsed = parseWebhookEvent(raw);
  if (!parsed.ok) return badRequest(parsed.message);

  const result = await handleWebhookEvent(parsed.event, request.signal);
  if (!result.ok) {
    console.log(`[webhook] ${JSON.stringify({ event_id: parsed.event.event_id, type: parsed.event.type, blad: result.code })}`);
    return Response.json({ ok: false, error: { code: result.code, message: result.message } },
      { status: STATUS[result.code], headers: NO_STORE });
  }
  const podsumowanie = {
    wyzwalacz: result.briefing.trigger_type,
    status: result.briefing.status,
    godzina: warsawLabel(result.briefing.created_at),
    godzinaUtc: new Date(result.briefing.created_at).toISOString(),
    event_id: parsed.event.event_id,
    type: parsed.event.type,
    pilnosc: result.pilnosc,
    id: result.briefing.id,
  };
  console.log(`[webhook] ${JSON.stringify(podsumowanie)}`);
  return Response.json({ ok: true, podsumowanie, briefing: result.briefing }, { headers: NO_STORE });
}
