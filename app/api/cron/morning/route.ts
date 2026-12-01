import { createHash, timingSafeEqual } from "node:crypto";
import { createBriefing, warsawLabel, type BriefingErrorCode } from "../../../../lib/briefing";

// Endpoint dla automatu (Vercel Cron): nie ma zalogowanej osoby, więc zamiast sesji
// sprawdzamy sekret z nagłówka Authorization. Odmowa (401) zapada, zanim cokolwiek pobierzemy
// albo wywołamy model.
// Route Handlery w tej wersji Next nie są cache'owane domyślnie, a odczyt request.headers
// i tak wymusza wykonanie przy każdym żądaniu; force-dynamic zapisuje to wprost.
export const dynamic = "force-dynamic";
// Jak w innych endpointach, które wywołują model.
export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "no-store" };

// Porównanie w stałym czasie: skróty mają zawsze tę samą długość.
function sameSecret(received: string, expected: string) {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(received), digest(expected));
}

const STATUS: Record<BriefingErrorCode, number> = {
  configuration: 500, lookup: 500, model: 502, save: 500, interrupted: 503,
};

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const header = request.headers.get("authorization") ?? "";
  if (!secret || !sameSecret(header, `Bearer ${secret}`)) {
    return Response.json({ error: { code: "unauthorized", message: "Brak dostępu." } }, { status: 401, headers: NO_STORE });
  }

  // Vercel Cron dodaje nagłówek x-vercel-cron-schedule. Bez niego (np. npm run briefing:test
  // lub briefing:prod) zapisujemy wyzwalacz „ręcznie”.
  const trigger = request.headers.has("x-vercel-cron-schedule") ? "cron" : "ręcznie";
  const result = await createBriefing(trigger, request.signal);
  const now = new Date().toISOString();
  if (!result.ok) {
    const podsumowanie = { wyzwalacz: trigger, status: "nie utworzono", godzina: warsawLabel(now), godzinaUtc: now,
      blad: result.code };
    console.log(`[briefing] ${JSON.stringify(podsumowanie)}`);
    return Response.json({ ok: false, podsumowanie, error: { code: result.code, message: result.message } },
      { status: STATUS[result.code], headers: NO_STORE });
  }

  const { briefing, existing } = result;
  // Krótkie podsumowanie na początku odpowiedzi i w logach funkcji na Vercel. Bez sekretów i bez treści.
  const podsumowanie = {
    wyzwalacz: briefing.trigger_type,
    status: briefing.status,
    godzina: warsawLabel(briefing.created_at),
    godzinaUtc: new Date(briefing.created_at).toISOString(),
    id: briefing.id,
    ...(existing ? { komunikat: "Dzisiejszy briefing z harmonogramu już istnieje. Nie utworzono drugiego." } : {}),
  };
  console.log(`[briefing] ${JSON.stringify(podsumowanie)}`);
  // Status „błąd” (żadne źródło nie odpowiedziało) jest zapisany w bazie, ale automat dostaje 502.
  const failed = briefing.status === "błąd";
  return Response.json({ ok: !failed, juzIstnial: existing, podsumowanie, briefing },
    { status: failed ? 502 : 200, headers: NO_STORE });
}
