import "server-only";
import { createClient } from "@supabase/supabase-js";

// Połączenie z Supabase kluczem secret (SUPABASE_SECRET_KEY). Klucz omija RLS, dlatego:
// - działa wyłącznie na serwerze (import "server-only"), nigdy w przeglądarce;
// - ten plik udostępnia TYLKO dwie tabele z włączonym RLS bez polityk (nikt z kluczem
//   publishable ich nie odczyta ani nie zmieni):
//   - briefings: briefing jest wspólny i tworzy go harmonogram, który nie ma zalogowanej osoby;
//   - api_usage: licznik limitów i rejestr tokenów (lib/rate-limit.ts). Zapisujemy i czytamy
//     wyłącznie po sprawdzeniu logowania, tylko wiersze tej zalogowanej osoby;
//   - security_events: zdarzenia bezpieczeństwa (lib/security-events.ts), zapis po sprawdzeniu
//     logowania, bez treści rozmów.
//   Panel /admin/security czyta obie tabele w całości, ale dopiero gdy isAdmin(user) (ADMIN_EMAILS).
// Rozmów, wiadomości, profili i bazy wiedzy NIE czytamy tym połączeniem: one idą przez
// user.db (klucz publishable + token zalogowanej osoby + RLS) z lib/supabase-server.ts.

export type AdminConfigResult =
  | { ok: true; table: () => ReturnType<ReturnType<typeof createClient>["from"]> }
  | { ok: false; missing: string[] };

function adminTable(name: "briefings" | "api_usage" | "security_events"): AdminConfigResult {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  const missing = [
    ...(url ? [] : ["NEXT_PUBLIC_SUPABASE_URL"]),
    ...(key ? [] : ["SUPABASE_SECRET_KEY"]),
  ];
  if (!url || !key) return { ok: false, missing };
  // Nowy klient przy każdym wywołaniu, bez sesji i bez pamięci podręcznej odpowiedzi.
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
  return { ok: true, table: () => client.from(name) };
}

export function briefingsTable(): AdminConfigResult {
  return adminTable("briefings");
}

// Tylko dla lib/rate-limit.ts (po sprawdzeniu zalogowanej osoby) i panelu /admin/security (po isAdmin).
export function apiUsageTable(): AdminConfigResult {
  return adminTable("api_usage");
}

// Tylko dla lib/security-events.ts i panelu /admin/security (po isAdmin).
export function securityEventsTable(): AdminConfigResult {
  return adminTable("security_events");
}
