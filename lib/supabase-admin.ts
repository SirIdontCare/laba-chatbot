import "server-only";
import { createClient } from "@supabase/supabase-js";

// Połączenie z Supabase kluczem secret (SUPABASE_SECRET_KEY). Klucz omija RLS, dlatego:
// - działa wyłącznie na serwerze (import "server-only"), nigdy w przeglądarce;
// - ten plik udostępnia TYLKO tabelę briefings. Briefing jest wspólny i tworzy go harmonogram,
//   który nie ma zalogowanej osoby. Tabela ma włączony RLS bez polityk, więc nikt
//   z kluczem publishable jej nie odczyta ani nie zmieni.
// Rozmów, wiadomości, profili i bazy wiedzy NIE czytamy tym połączeniem: one idą przez
// user.db (klucz publishable + token zalogowanej osoby + RLS) z lib/supabase-server.ts.

export type AdminConfigResult =
  | { ok: true; table: () => ReturnType<ReturnType<typeof createClient>["from"]> }
  | { ok: false; missing: string[] };

export function briefingsTable(): AdminConfigResult {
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
  return { ok: true, table: () => client.from("briefings") };
}
