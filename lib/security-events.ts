import "server-only";
import { securityEventsTable } from "./supabase-admin";
import type { SignedInUser } from "./supabase-server";

// Zdarzenia bezpieczeństwa w tabeli security_events (RLS bez polityk, zapis kluczem secret).
// Zapisujemy tylko rodzaj i krótki powód, nigdy treść rozmowy ani odrzuconej wiadomości.
// Błąd zapisu nie zmienia odpowiedzi dla użytkownika: blokada działa także bez logu.

export const SECURITY_EVENT_KINDS = {
  input: "odrzucone wejście",
  document: "odrzucony dokument",
  output: "zatrzymana odpowiedź",
  hourly: "limit godzinowy",
  daily: "limit dzienny",
  access: "brak dostępu",
  // Próba wywołania modelu przez zablokowane konto (lib/rate-limit.ts).
  blocked: "zablokowane konto",
  // Akcje administratora w /admin/users: kto = user_id/user_email wiersza, kogo = reason, kiedy = created_at.
  accountBlock: "blokada konta",
  accountUnblock: "odblokowanie konta",
} as const;

// Akcje administratora, nie odrzucone próby: nie liczą się do „zablokowanych prób” w /admin/users.
export const ADMIN_ACTION_KINDS: SecurityEventKind[] = [SECURITY_EVENT_KINDS.accountBlock, SECURITY_EVENT_KINDS.accountUnblock];
export type SecurityEventKind = (typeof SECURITY_EVENT_KINDS)[keyof typeof SECURITY_EVENT_KINDS];

// Przekroczenia limitów i próby zablokowanego konta zapisujemy najwyżej raz na 10 minut
// dla jednej osoby i jednego rodzaju zdarzenia.
const THROTTLED: SecurityEventKind[] = [SECURITY_EVENT_KINDS.hourly, SECURITY_EVENT_KINDS.daily, SECURITY_EVENT_KINDS.blocked];
export const LIMIT_EVENT_INTERVAL_MS = 10 * 60 * 1000;
const MAX_REASON = 200;

export async function logSecurityEvent(user: Pick<SignedInUser, "id" | "email"> | null, kind: SecurityEventKind, reason: string) {
  const events = securityEventsTable();
  if (!events.ok) return;
  try {
    const signal = AbortSignal.timeout(3_000);
    if (user && THROTTLED.includes(kind)) {
      const since = new Date(Date.now() - LIMIT_EVENT_INTERVAL_MS).toISOString();
      const { data, error } = await events.table().select("id").eq("user_id", user.id).eq("kind", kind)
        .gt("created_at", since).limit(1).abortSignal(signal);
      if (error || (Array.isArray(data) && data.length)) return;
    }
    await events.table().insert({
      user_id: user?.id ?? null, user_email: user?.email ?? null, kind, reason: reason.slice(0, MAX_REASON),
    }).abortSignal(signal);
  } catch {
    // Brak logu nie może odblokować ani zablokować żądania.
  }
}

// Zapis akcji administratora (blokada, odblokowanie konta): bez ograniczania częstotliwości.
// Zwraca false, gdy zapis się nie udał, żeby panel mógł o tym uczciwie powiedzieć.
export async function recordAdminAction(admin: Pick<SignedInUser, "id" | "email">, kind: SecurityEventKind, reason: string) {
  const events = securityEventsTable();
  if (!events.ok) return false;
  try {
    const { error } = await events.table().insert({
      user_id: admin.id, user_email: admin.email ?? null, kind, reason: reason.slice(0, MAX_REASON),
    }).abortSignal(AbortSignal.timeout(5_000));
    return !error;
  } catch {
    return false;
  }
}
