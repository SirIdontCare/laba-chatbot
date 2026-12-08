import "server-only";
import { authAdmin } from "./supabase-admin";

// Blokada konta = wbudowany ban Supabase Auth (pole banned_until, ustawiane przez ban_duration).
// Supabase sam nie wpuści zablokowanej osoby przy logowaniu ani przy odświeżeniu sesji, ale już
// wydany token dostępu działa do końca swojej ważności. Dlatego przed każdym wywołaniem modelu
// (lib/rate-limit.ts) sprawdzamy stan konta na serwerze: blokada działa tam od razu.

// Ban „na zawsze”: Supabase przyjmuje czas w formacie Go (jednostki do godzin), 100 lat.
export const BAN_FOREVER = "876000h";

export function bannedNow(bannedUntil: string | null | undefined, now = Date.now()) {
  if (!bannedUntil) return false;
  const until = Date.parse(bannedUntil);
  return Number.isFinite(until) && until > now;
}

// true = zablokowane, false = aktywne, null = nie udało się sprawdzić (wywołujący odmawia).
export async function isAccountBlocked(userId: string): Promise<boolean | null> {
  const auth = authAdmin();
  if (!auth.ok) return null;
  try {
    // Auth Admin API nie przyjmuje sygnału przerwania: po 5 s uznajemy stan za nieznany.
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 5_000).unref?.());
    const result = await Promise.race([auth.admin.getUserById(userId), timeout]);
    if (!result) return null;
    const { data, error } = result;
    if (error || !data?.user || data.user.id !== userId) return null;
    return bannedNow(data.user.banned_until);
  } catch {
    return null;
  }
}
