import "server-only";
import type { SignedInUser } from "./supabase-server";
import { warsawDayRange, warsawTime } from "./chat-tools";

// Limity generowania obrazów (płatny model): najwyżej IMAGES_PER_TURN w jednej odpowiedzi
// czatu i najwyżej imagesPerDay() na konto w ciągu dnia (czas polski).
export const IMAGES_PER_TURN = 2;
export const DEFAULT_IMAGES_PER_DAY = 10;

// Dzienny limit można zmienić zmienną IMAGE_DAILY_LIMIT (liczba całkowita od 0).
export function imagesPerDay() {
  const raw = process.env.IMAGE_DAILY_LIMIT?.trim();
  if (!raw) return DEFAULT_IMAGES_PER_DAY;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : DEFAULT_IMAGES_PER_DAY;
}

export const IMAGE_LIMIT_MESSAGES = {
  turn: `W jednej odpowiedzi można wygenerować najwyżej ${IMAGES_PER_TURN} obrazy. Poproś o kolejne w następnej wiadomości.`,
  day: (limit: number) => `Wykorzystano dzienny limit obrazów (${limit} na konto). Spróbuj ponownie jutro.`,
  unavailable: "Nie udało się sprawdzić dziennego limitu obrazów, więc obraz nie został wygenerowany. Spróbuj ponownie za chwilę.",
} as const;

type QuotaOwner = Pick<SignedInUser, "db" | "id">;

// Rezerwuje jedną próbę generowania przed wywołaniem płatnego modelu.
// Najpierw zapis, potem liczenie wierszy do własnego włącznie: równoległe żądania
// nie przekroczą limitu, bo każde widzi swoje miejsce w kolejce. Próba się liczy także wtedy,
// gdy dostawca obrazu potem zawiedzie. Każdy błąd bazy = odmowa (bez generowania).
// Wiersze czytamy i zapisujemy klientem bazy zalogowanej osoby (RLS „tylko własne”).
export async function reserveImageGeneration(owner: QuotaOwner, now = new Date()):
  Promise<{ ok: true } | { ok: false; komunikat: string }> {
  const limit = imagesPerDay();
  if (limit === 0) return { ok: false, komunikat: IMAGE_LIMIT_MESSAGES.day(limit) };
  try {
    const signal = AbortSignal.timeout(5_000);
    const { data: row, error } = await owner.db.from("image_generations")
      .insert({}).select("id").abortSignal(signal).single();
    if (error || !row || typeof row.id !== "number") return { ok: false, komunikat: IMAGE_LIMIT_MESSAGES.unavailable };
    const { from, to } = warsawDayRange(warsawTime(now).data);
    const { count, error: countError } = await owner.db.from("image_generations")
      .select("id", { count: "exact", head: true })
      .eq("user_id", owner.id).gte("created_at", from).lt("created_at", to).lte("id", row.id)
      .abortSignal(signal);
    if (countError || typeof count !== "number") return { ok: false, komunikat: IMAGE_LIMIT_MESSAGES.unavailable };
    return count <= limit ? { ok: true } : { ok: false, komunikat: IMAGE_LIMIT_MESSAGES.day(limit) };
  } catch {
    return { ok: false, komunikat: IMAGE_LIMIT_MESSAGES.unavailable };
  }
}
