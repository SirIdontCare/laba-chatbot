import "server-only";
import { apiUsageTable } from "./supabase-admin";
import type { SignedInUser } from "./supabase-server";
import { warsawDayRange, warsawTime } from "./chat-tools";
import { logSecurityEvent, SECURITY_EVENT_KINDS } from "./security-events";
import { emptyUsage, runWithUsage, type UsageTotals } from "./usage-meter";
import { isAccountBlocked } from "./account-block";

// Dwa niezależne limity na zalogowaną osobę, sprawdzane w jednej funkcji przed wywołaniem modelu:
// - godzinowy: najwyżej rateLimitPerHour() wierszy tej osoby w api_usage z ostatnich 60 minut;
// - dzienny: najwyżej dailyTokenLimit() tokenów (wejście + wyjście) od północy czasu polskiego.
// Każde wywołanie w granicach limitów to jeden wiersz w api_usage; po zakończeniu pracy
// recordUsage uzupełnia w nim model i tokeny z informacji o użyciu zwróconej przez AI SDK.
// Wywołujemy checkRateLimit zaraz po sprawdzeniu logowania, przed walidacją danych,
// więc odrzucone potem wiadomości i dokumenty też zużywają limit godzinowy.
// Tabela ma RLS bez polityk: czytamy ją i zapisujemy kluczem secret (lib/supabase-admin.ts),
// zawsze tylko wiersze zweryfikowanej osoby. Gdy licznika nie da się odczytać, odmawiamy.
// Przed limitami sprawdzamy blokadę konta (ban w Supabase Auth, ustawiany w /admin/users):
// zablokowane konto nie wywoła modelu od razu, a nie dopiero po wygaśnięciu tokenu.
// Gdy stanu konta nie da się sprawdzić, też odmawiamy.

export const DEFAULT_RATE_LIMIT_PER_HOUR = 50;
export const DEFAULT_DAILY_TOKEN_LIMIT = 10_000;
const WINDOW_MS = 60 * 60 * 1000;

// Skąd przyszło wywołanie (kolumna endpoint).
export type RateLimitEndpoint =
  | "/api/agent:chat" | "/api/agent:image" | "/api/agent:generujObraz" | "/api/agent:analyze"
  | "/api/misje" | "/api/email-triage" | "/api/upload" | "/api/dashboard";

function positiveInteger(name: string, fallback: number) {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

export const rateLimitPerHour = () => positiveInteger("RATE_LIMIT_PER_HOUR", DEFAULT_RATE_LIMIT_PER_HOUR);
export const dailyTokenLimit = () => positiveInteger("DAILY_TOKEN_LIMIT", DEFAULT_DAILY_TOKEN_LIMIT);

function plural(count: number, one: string, few: string, many: string) {
  if (count === 1) return one;
  const last = count % 10, lastTwo = count % 100;
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? few : many;
}
const minutesWord = (count: number) => plural(count, "minutę", "minuty", "minut");

function waitText(ms: number) {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  if (!hours) return `${minutes} ${minutesWord(minutes)}`;
  return `${hours} ${plural(hours, "godzinę", "godziny", "godzin")}${rest ? ` i ${rest} ${minutesWord(rest)}` : ""}`;
}

export const RATE_LIMIT_MESSAGES = {
  exceeded: (limit: number, minutes: number) =>
    `Wykorzystano limit ${limit} zapytań na godzinę. Spróbuj ponownie za ${minutes} ${minutesWord(minutes)}.`,
  daily: (limit: number, waitMs: number) =>
    `Dzienny limit ${limit.toLocaleString("pl-PL")} tokenów się skończył. Odnowi się o północy czasu polskiego (za ${waitText(waitMs)}).`,
  unavailable: "Nie udało się sprawdzić limitu zapytań, więc zapytanie nie zostało wykonane. Spróbuj ponownie za chwilę.",
  blocked: "Twoje konto jest zablokowane przez administratora, więc zapytanie nie zostało wykonane.",
} as const;

// Zgoda na wywołanie: numer wiersza w api_usage, do którego dopisujemy model i tokeny.
export type UsageGrant = { ok: true; usageId: number };
export type RateLimitDenied =
  | { ok: false; status: 429; code: "rate_limit"; kind: "hourly" | "daily"; message: string; retryAfterSeconds: number }
  | { ok: false; status: 503; code: "rate_limit_unavailable"; message: string }
  | { ok: false; status: 403; code: "account_blocked"; message: string };
export type RateLimitResult = UsageGrant | RateLimitDenied;

type UsageRow = { id: number; created_at: string };
type Usage = Extract<ReturnType<typeof apiUsageTable>, { ok: true }>;

const unavailable = (): RateLimitDenied =>
  ({ ok: false, status: 503, code: "rate_limit_unavailable", message: RATE_LIMIT_MESSAGES.unavailable });

// Najpierw zapis, potem liczenie wierszy do własnego włącznie: równoległe żądania nie przekroczą
// limitu godzinowego, bo każde widzi swoje miejsce w kolejce. Wywołanie ponad limit usuwa swój wiersz,
// więc w tabeli zostają tylko wywołania w granicach limitów. Czas liczymy zegarem bazy
// (created_at nowego wiersza), nie zegarem serwera.
export async function checkRateLimit(
  user: Pick<SignedInUser, "id" | "email">, endpoint: RateLimitEndpoint, model: string | null = null,
): Promise<RateLimitResult> {
  const limit = rateLimitPerHour();
  const usage = apiUsageTable();
  if (!usage.ok) return unavailable();
  const blocked = await isAccountBlocked(user.id);
  if (blocked === null) return unavailable();
  if (blocked) {
    await logSecurityEvent(user, SECURITY_EVENT_KINDS.blocked, `${endpoint}: konto zablokowane`);
    return { ok: false, status: 403, code: "account_blocked", message: RATE_LIMIT_MESSAGES.blocked };
  }
  try {
    const signal = AbortSignal.timeout(5_000);
    const { data: row, error } = await usage.table()
      .insert({ user_id: user.id, user_email: user.email, endpoint, model, input_tokens: 0, output_tokens: 0 })
      .select("id, created_at").abortSignal(signal).single();
    const mine = row as UsageRow | null;
    if (error || !mine || typeof mine.id !== "number" || Number.isNaN(Date.parse(mine.created_at))) return unavailable();
    const now = Date.parse(mine.created_at);

    // Limit godzinowy.
    const since = new Date(now - WINDOW_MS).toISOString();
    const { data: rows, error: listError } = await usage.table()
      .select("id, created_at").eq("user_id", user.id).gt("created_at", since).lte("id", mine.id)
      .order("created_at", { ascending: true }).order("id", { ascending: true })
      .limit(limit + 500).abortSignal(signal);
    if (listError || !Array.isArray(rows)) {
      await removeRow(usage, user.id, mine.id);
      return unavailable();
    }
    const earlier = (rows as UsageRow[]).filter((item) => item.id !== mine.id);
    if (earlier.length >= limit) {
      await removeRow(usage, user.id, mine.id);
      // Miejsce zwolni się, gdy z okna wypadnie tyle najstarszych wierszy, ile brakuje do limitu.
      const freeing = earlier[earlier.length - limit] ?? earlier[0];
      const minutes = Math.max(1, Math.ceil((freeing ? Date.parse(freeing.created_at) + WINDOW_MS - now : WINDOW_MS) / 60_000));
      await logSecurityEvent(user, SECURITY_EVENT_KINDS.hourly, `${endpoint}: ${limit} wywołań w ciągu godziny`);
      return { ok: false, status: 429, code: "rate_limit", kind: "hourly", message: RATE_LIMIT_MESSAGES.exceeded(limit, minutes), retryAfterSeconds: minutes * 60 };
    }

    // Limit dzienny: tokeny zapisane dziś (od północy w Europe/Warsaw) przez wcześniejsze wywołania.
    const daily = dailyTokenLimit();
    const { from, to } = warsawDayRange(warsawTime(new Date(now)).data);
    const used = await tokensToday(usage, user.id, from, to, mine.id, signal);
    if (used === null) {
      await removeRow(usage, user.id, mine.id);
      return unavailable();
    }
    if (used >= daily) {
      await removeRow(usage, user.id, mine.id);
      const waitMs = Date.parse(to) - now;
      await logSecurityEvent(user, SECURITY_EVENT_KINDS.daily, `${endpoint}: ${used} z ${daily} tokenów dziennie`);
      return { ok: false, status: 429, code: "rate_limit", kind: "daily", message: RATE_LIMIT_MESSAGES.daily(daily, waitMs),
        retryAfterSeconds: Math.max(60, Math.ceil(waitMs / 1000)) };
    }
    return { ok: true, usageId: mine.id };
  } catch {
    return unavailable();
  }
}

// Suma tokenów osoby w danym dniu, po 1000 wierszy na zapytanie (limit odpowiedzi Supabase).
async function tokensToday(usage: Usage, userId: string, from: string, to: string, exceptId: number, signal: AbortSignal) {
  let used = 0;
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await usage.table()
      .select("input_tokens, output_tokens").eq("user_id", userId).gte("created_at", from).lt("created_at", to)
      .neq("id", exceptId).order("id", { ascending: true }).range(offset, offset + 999).abortSignal(signal);
    if (error || !Array.isArray(data)) return null;
    for (const item of data as { input_tokens: number | null; output_tokens: number | null }[]) {
      used += (item.input_tokens ?? 0) + (item.output_tokens ?? 0);
    }
    if (data.length < 1000) return used;
  }
}

async function removeRow(usage: Usage, userId: string, id: number) {
  try {
    await usage.table().delete().eq("user_id", userId).eq("id", id).abortSignal(AbortSignal.timeout(5_000));
  } catch {
    // Wiersz, którego nie udało się usunąć, tylko zaostrza limit.
  }
}

// Uzupełnia wiersz wywołania o model i tokeny (z informacji o użyciu z AI SDK).
// Błąd zapisu nie zmienia odpowiedzi; wiersz zostaje z zerami.
export async function recordUsage(user: Pick<SignedInUser, "id">, grant: UsageGrant, totals: UsageTotals) {
  const usage = apiUsageTable();
  if (!usage.ok) return;
  try {
    await usage.table().update({
      ...(totals.models.length ? { model: totals.models.join(", ").slice(0, 200) } : {}),
      input_tokens: totals.inputTokens, output_tokens: totals.outputTokens,
    }).eq("user_id", user.id).eq("id", grant.usageId).abortSignal(AbortSignal.timeout(5_000));
  } catch {
    // Brak zapisu tokenów nie może zablokować odpowiedzi.
  }
}

// Uruchamia pracę z licznikiem użycia i po jej zakończeniu (także po błędzie) zapisuje tokeny w wierszu.
export async function runMetered<T>(user: Pick<SignedInUser, "id">, grant: UsageGrant, work: () => Promise<T>): Promise<T> {
  const totals = emptyUsage();
  try {
    return await runWithUsage(totals, work);
  } finally {
    await recordUsage(user, grant, totals);
  }
}

export function rateLimitHeaders(result: RateLimitDenied): Record<string, string> {
  return { "Cache-Control": "no-store", ...(result.status === 429 ? { "Retry-After": String(result.retryAfterSeconds) } : {}) };
}
