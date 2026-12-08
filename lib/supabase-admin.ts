import "server-only";
import { createClient } from "@supabase/supabase-js";

// Połączenie z Supabase kluczem secret (SUPABASE_SECRET_KEY). Klucz omija RLS, dlatego:
// - działa wyłącznie na serwerze (import "server-only"), nigdy w przeglądarce;
// - ten plik udostępnia TYLKO trzy tabele z włączonym RLS bez polityk (nikt z kluczem
//   publishable ich nie odczyta ani nie zmieni):
//   - briefings: briefing jest wspólny i tworzy go harmonogram, który nie ma zalogowanej osoby;
//   - api_usage: licznik limitów i rejestr tokenów (lib/rate-limit.ts). Zapisujemy i czytamy
//     wyłącznie po sprawdzeniu logowania, tylko wiersze tej zalogowanej osoby;
//   - security_events: zdarzenia bezpieczeństwa (lib/security-events.ts), zapis po sprawdzeniu
//     logowania, bez treści rozmów.
//   Panel administratora (/admin/...) czyta obie tabele w całości, ale dopiero gdy isAdmin(user) (ADMIN_EMAILS).
// - oraz dwie wąskie furtki dla panelu administratora i blokady kont:
//   - authAdmin(): Supabase Auth Admin API (lista kont, odczyt jednego konta, blokada ban_duration).
//     Wolno go użyć tylko w lib/admin-panel.ts (po isAdmin) i w lib/account-block.ts
//     (sprawdzenie blokady zweryfikowanej osoby przed wywołaniem modelu);
//   - conversationCounts(): funkcje SQL zwracające WYŁĄCZNIE liczby rozmów (bez tytułów i treści),
//     tylko w lib/admin-panel.ts (po isAdmin).
// Rozmów, wiadomości, profili i bazy wiedzy NIE czytamy tym połączeniem: one idą przez
// user.db (klucz publishable + token zalogowanej osoby + RLS) z lib/supabase-server.ts.

function secretClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  const missing = [
    ...(url ? [] : ["NEXT_PUBLIC_SUPABASE_URL"]),
    ...(key ? [] : ["SUPABASE_SECRET_KEY"]),
  ];
  if (!url || !key) return { ok: false as const, missing };
  // Nowy klient przy każdym wywołaniu, bez sesji i bez pamięci podręcznej odpowiedzi.
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
  return { ok: true as const, client };
}

export type AdminConfigResult =
  | { ok: true; table: () => ReturnType<ReturnType<typeof createClient>["from"]> }
  | { ok: false; missing: string[] };

function adminTable(name: "briefings" | "api_usage" | "security_events"): AdminConfigResult {
  const secret = secretClient();
  if (!secret.ok) return secret;
  return { ok: true, table: () => secret.client.from(name) };
}

export function briefingsTable(): AdminConfigResult {
  return adminTable("briefings");
}

// Tylko dla lib/rate-limit.ts (po sprawdzeniu zalogowanej osoby) i panelu administratora (po isAdmin).
export function apiUsageTable(): AdminConfigResult {
  return adminTable("api_usage");
}

// Tylko dla lib/security-events.ts i panelu administratora (po isAdmin).
export function securityEventsTable(): AdminConfigResult {
  return adminTable("security_events");
}

export type AuthAdmin = ReturnType<typeof createClient>["auth"]["admin"];

// Supabase Auth Admin API. Tylko lib/admin-panel.ts (po isAdmin) i lib/account-block.ts.
export function authAdmin(): { ok: true; admin: AuthAdmin } | { ok: false; missing: string[] } {
  const secret = secretClient();
  if (!secret.ok) return secret;
  return { ok: true, admin: secret.client.auth.admin };
}

export type ConversationsPerDay = { day: string; conversations: number };
export type ConversationsPerUser = { user_id: string; conversations: number };

// Liczby rozmów z funkcji SQL admin_conversations_per_day / admin_conversations_per_user
// (supabase/baza.sql). Funkcje zwracają tylko liczby i może je wywołać wyłącznie service_role.
// null = funkcji jeszcze nie ma w bazie albo odczyt się nie udał (panel pokazuje „brak danych”).
export async function conversationCounts(from: string, to: string, signal: AbortSignal) {
  const secret = secretClient();
  if (!secret.ok) return null;
  const [perDay, perUser] = await Promise.all([
    secret.client.rpc("admin_conversations_per_day", { p_from: from, p_to: to }).abortSignal(signal),
    secret.client.rpc("admin_conversations_per_user").abortSignal(signal),
  ]);
  if (perDay.error || perUser.error || !Array.isArray(perDay.data) || !Array.isArray(perUser.data)) return null;
  return {
    perDay: (perDay.data as { day: string; conversations: number | string }[])
      .map((row) => ({ day: String(row.day), conversations: Number(row.conversations) || 0 })),
    perUser: (perUser.data as { user_id: string; conversations: number | string }[])
      .map((row) => ({ user_id: String(row.user_id), conversations: Number(row.conversations) || 0 })),
  };
}
