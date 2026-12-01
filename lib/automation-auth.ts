import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

// Endpointy dla automatu (cron, webhook) nie mają zalogowanej osoby. Sprawdzają sekret
// z nagłówka Authorization: "Bearer " + wartość zmiennej. Brak zmiennej = zawsze odmowa.
export function hasAutomationSecret(request: Request, envName: "CRON_SECRET" | "WEBHOOK_SECRET") {
  const secret = process.env[envName]?.trim();
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  // Porównanie w stałym czasie: skróty mają zawsze tę samą długość.
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

export const unauthorizedResponse = () => Response.json(
  { error: { code: "unauthorized", message: "Brak dostępu." } },
  { status: 401, headers: { "Cache-Control": "no-store" } },
);
