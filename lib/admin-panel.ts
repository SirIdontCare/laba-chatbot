import "server-only";
import { z } from "zod";
import type { User } from "@supabase/supabase-js";
import { adminEmails, isAdmin } from "./admin";
import { apiUsageTable, authAdmin, conversationCounts, securityEventsTable, type AuthAdmin } from "./supabase-admin";
import type { SignedInUser } from "./supabase-server";
import { warsawDayRange, warsawTime } from "./chat-tools";
import { estimateCost } from "./model-prices";
import { ADMIN_ACTION_KINDS, recordAdminAction, SECURITY_EVENT_KINDS, type SecurityEventKind } from "./security-events";
import { BAN_FOREVER, bannedNow } from "./account-block";
import { NotAdminError } from "./security-dashboard";

// Dane i akcje panelu administratora (/admin/dashboard, /admin/users). Czytamy je kluczem secret
// (api_usage, security_events, Auth Admin API, funkcje SQL z samymi liczbami rozmów), dlatego
// KAŻDA eksportowana funkcja najpierw sprawdza isAdmin(user) i dopiero potem dotyka danych.
// Treści rozmów nie czytamy nigdzie: z tabeli conversations dostajemy wyłącznie liczby.

export { NotAdminError };

// Okres przeglądu: 7 albo 30 ostatnich dni (parametr ?okres= w adresie). Inna wartość = 7.
export const DASHBOARD_PERIODS = [7, 30] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];
export const DASHBOARD_DAYS: DashboardPeriod = 7;
export function dashboardPeriod(raw: unknown): DashboardPeriod {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return DASHBOARD_PERIODS.find((period) => String(period) === value) ?? DASHBOARD_DAYS;
}
const PAGE = 1000;
const MAX_PAGES = 50;

function assertAdmin(user: SignedInUser) {
  if (!isAdmin(user)) throw new NotAdminError("Brak dostępu");
}

// Ostatnie `count` dni kalendarzowych w Europe/Warsaw, od najstarszego do dziś (włącznie).
export function lastWarsawDays(count = DASHBOARD_DAYS, now = new Date()) {
  const today = warsawTime(now).data;
  const noon = Date.parse(`${today}T12:00:00Z`);
  const days = Array.from({ length: count }, (_, index) =>
    new Date(noon - (count - 1 - index) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  return { days, today, from: warsawDayRange(days[0]!).from, to: warsawDayRange(today).to };
}

const dayOf = (iso: string) => warsawTime(new Date(iso)).data;

type UsageRow = {
  user_id: string; user_email: string | null; created_at: string; model: string | null;
  input_tokens: number | null; output_tokens: number | null;
};

async function usageRows(from: string, to: string, signal: AbortSignal) {
  const usage = apiUsageTable();
  if (!usage.ok) throw new Error("Brak konfiguracji klucza secret.");
  const rows: UsageRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const offset = page * PAGE;
    const { data, error } = await usage.table()
      .select("user_id, user_email, created_at, model, input_tokens, output_tokens")
      .gte("created_at", from).lt("created_at", to).order("id", { ascending: true })
      .range(offset, offset + PAGE - 1).abortSignal(signal);
    if (error || !Array.isArray(data)) throw new Error("Nie udało się odczytać api_usage.");
    rows.push(...(data as UsageRow[]));
    if (data.length < PAGE) return rows;
  }
  throw new Error("Za dużo wierszy api_usage do policzenia w panelu.");
}

// Wszystkie konta z Supabase Auth (po 1000 na stronę). null = nie udało się odczytać.
async function allAccounts(admin: AuthAdmin): Promise<User[] | null> {
  const users: User[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data, error } = await admin.listUsers({ page, perPage: PAGE });
    if (error) return null;
    users.push(...data.users);
    if (data.users.length < PAGE || !data.nextPage) return users;
  }
  return null;
}

const tokensOf = (row: UsageRow) => (row.input_tokens ?? 0) + (row.output_tokens ?? 0);

// ---------- /admin/dashboard ----------

export type DashboardDay = {
  day: string;
  users: number;
  conversations: number | null;
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  calls: number;
  cost: number | null;
  costUnpriced: number;
};

export type AdminDashboard = {
  period: DashboardPeriod;
  from: string; to: string; today: string;
  days: DashboardDay[];
  totals: {
    users: number;
    conversations: number | null;
    tokens: number; inputTokens: number; outputTokens: number; calls: number;
    cost: number | null;
    // Wywołania z tokenami, których nie da się wycenić (model spoza lib/model-prices.ts albo kilka modeli).
    costUnpriced: number;
  };
  newAccounts: number | null;
};

export async function loadAdminDashboard(user: SignedInUser, requested: unknown = DASHBOARD_DAYS): Promise<AdminDashboard> {
  assertAdmin(user);
  const period = dashboardPeriod(typeof requested === "number" ? String(requested) : requested);
  const signal = AbortSignal.timeout(15_000);
  const range = lastWarsawDays(period);
  const auth = authAdmin();
  const [rows, conversations, accounts] = await Promise.all([
    usageRows(range.from, range.to, signal),
    conversationCounts(range.from, range.to, signal).catch(() => null),
    auth.ok ? allAccounts(auth.admin).catch(() => null) : Promise.resolve(null),
  ]);

  const byDay = new Map(range.days.map((day) => [day, {
    day, users: new Set<string>(), inputTokens: 0, outputTokens: 0, calls: 0, cost: 0, priced: 0, unpriced: 0,
  }]));
  const allUsers = new Set<string>();
  let inputTokens = 0, outputTokens = 0, calls = 0, cost = 0, priced = 0, unpriced = 0;
  for (const row of rows) {
    const bucket = byDay.get(dayOf(row.created_at));
    if (!bucket) continue;
    const input = row.input_tokens ?? 0, output = row.output_tokens ?? 0;
    bucket.users.add(row.user_id);
    allUsers.add(row.user_id);
    bucket.calls++; calls++;
    bucket.inputTokens += input; bucket.outputTokens += output;
    inputTokens += input; outputTokens += output;
    const rowCost = estimateCost(row.model, input, output);
    // „priced” liczy tylko wycenione wywołania z tokenami: wiersz z zerem tokenów niczego nie wycenia.
    if (rowCost === null) { bucket.unpriced++; unpriced++; }
    else {
      bucket.cost += rowCost; cost += rowCost;
      if (input + output > 0) { bucket.priced++; priced++; }
    }
  }

  // Koszt dnia = null („brak danych”), gdy były wywołania z tokenami, ale żadnego nie dało się wycenić.
  const conversationsByDay = conversations ? new Map(conversations.perDay.map((row) => [row.day, row.conversations])) : null;
  const days = [...byDay.values()].map((bucket): DashboardDay => ({
    day: bucket.day,
    users: bucket.users.size,
    conversations: conversationsByDay ? conversationsByDay.get(bucket.day) ?? 0 : null,
    tokens: bucket.inputTokens + bucket.outputTokens,
    inputTokens: bucket.inputTokens,
    outputTokens: bucket.outputTokens,
    calls: bucket.calls,
    cost: bucket.unpriced && !bucket.priced ? null : bucket.cost,
    costUnpriced: bucket.unpriced,
  }));

  return {
    period, from: range.days[0]!, to: range.today, today: range.today, days,
    totals: {
      users: allUsers.size,
      conversations: conversationsByDay ? days.reduce((sum, day) => sum + (day.conversations ?? 0), 0) : null,
      tokens: inputTokens + outputTokens, inputTokens, outputTokens, calls,
      cost: unpriced && !priced ? null : cost,
      costUnpriced: unpriced,
    },
    newAccounts: accounts ? accounts.filter((account) => {
      const at = Date.parse(account.created_at);
      return at >= Date.parse(range.from) && at < Date.parse(range.to);
    }).length : null,
  };
}

// ---------- /admin/users ----------

export type AdminUserRow = {
  id: string;
  email: string | null;
  createdAt: string;
  lastSignInAt: string | null;
  conversations: number | null;
  tokens7d: number;
  tokensToday: number;
  blockedAttempts: number;
  blocked: boolean;
  // Konto z ADMIN_EMAILS albo własne: przycisk „Zablokuj” jest wyłączony (serwer i tak odmówi).
  protectedAccount: boolean;
};

export type AdminUsers = { rows: AdminUserRow[]; from: string; today: string; conversationsAvailable: boolean };

async function blockedAttemptsByUser(signal: AbortSignal) {
  const events = securityEventsTable();
  if (!events.ok) throw new Error("Brak konfiguracji klucza secret.");
  const counts = new Map<string, number>();
  for (let page = 0; page < MAX_PAGES; page++) {
    const offset = page * PAGE;
    const { data, error } = await events.table().select("user_id, kind").not("user_id", "is", null)
      .order("id", { ascending: true }).range(offset, offset + PAGE - 1).abortSignal(signal);
    if (error || !Array.isArray(data)) throw new Error("Nie udało się odczytać security_events.");
    for (const row of data as { user_id: string; kind: string }[]) {
      if (ADMIN_ACTION_KINDS.includes(row.kind as SecurityEventKind)) continue;
      counts.set(row.user_id, (counts.get(row.user_id) ?? 0) + 1);
    }
    if (data.length < PAGE) return counts;
  }
  throw new Error("Za dużo zdarzeń do policzenia w panelu.");
}

export async function loadAdminUsers(user: SignedInUser): Promise<AdminUsers> {
  assertAdmin(user);
  const auth = authAdmin();
  if (!auth.ok) throw new Error("Brak konfiguracji klucza secret.");
  const signal = AbortSignal.timeout(15_000);
  const range = lastWarsawDays();
  const todayRange = warsawDayRange(range.today);
  const [accounts, rows, attempts, conversations] = await Promise.all([
    allAccounts(auth.admin),
    usageRows(range.from, range.to, signal),
    blockedAttemptsByUser(signal),
    conversationCounts(range.from, range.to, signal).catch(() => null),
  ]);
  if (!accounts) throw new Error("Nie udało się odczytać listy kont.");

  const tokens7d = new Map<string, number>(), tokensToday = new Map<string, number>();
  for (const row of rows) {
    tokens7d.set(row.user_id, (tokens7d.get(row.user_id) ?? 0) + tokensOf(row));
    const at = Date.parse(row.created_at);
    if (at >= Date.parse(todayRange.from) && at < Date.parse(todayRange.to)) {
      tokensToday.set(row.user_id, (tokensToday.get(row.user_id) ?? 0) + tokensOf(row));
    }
  }
  const conversationsByUser = conversations ? new Map(conversations.perUser.map((row) => [row.user_id, row.conversations])) : null;
  const admins = adminEmails();
  const now = Date.now();

  return {
    from: range.days[0]!, today: range.today, conversationsAvailable: !!conversationsByUser,
    rows: accounts.map((account) => ({
      id: account.id,
      email: account.email ?? null,
      createdAt: account.created_at,
      lastSignInAt: account.last_sign_in_at ?? null,
      conversations: conversationsByUser ? conversationsByUser.get(account.id) ?? 0 : null,
      tokens7d: tokens7d.get(account.id) ?? 0,
      tokensToday: tokensToday.get(account.id) ?? 0,
      blockedAttempts: attempts.get(account.id) ?? 0,
      blocked: bannedNow(account.banned_until, now),
      protectedAccount: account.id === user.id || admins.has((account.email ?? "").trim().toLowerCase()),
    })),
  };
}

// ---------- blokada i odblokowanie konta ----------

export const accountActionSchema = z.object({
  userId: z.uuid(),
  action: z.enum(["block", "unblock"]),
}).strict();

export type AccountActionResult =
  | { ok: true; status: 200; blocked: boolean; email: string | null; logged: boolean; message: string }
  | { ok: false; status: 400 | 403 | 404 | 503; message: string };

export const ACCOUNT_ACTION_MESSAGES = {
  input: "Nieprawidłowe dane akcji.",
  self: "Nie możesz zablokować własnego konta.",
  admin: "Nie można zablokować konta administratora (adres z ADMIN_EMAILS).",
  notFound: "Nie znaleziono takiego konta.",
  unavailable: "Nie udało się zmienić stanu konta. Spróbuj ponownie za chwilę.",
  notLogged: "Zmiana wykonana, ale nie udało się zapisać jej w logu bezpieczeństwa. Sprawdź SUPABASE_SECRET_KEY.",
} as const;

// Identyfikator konta przychodzi z przeglądarki, więc: sprawdzamy kształt (UUID), odczytujemy konto
// z Supabase Auth (nie ufamy e-mailowi z przeglądarki), odmawiamy dla siebie i ADMIN_EMAILS,
// a dopiero potem zmieniamy ban i zapisujemy w security_events, kto, kogo i kiedy.
export async function setAccountBlocked(user: SignedInUser, input: unknown): Promise<AccountActionResult> {
  assertAdmin(user);
  const parsed = accountActionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, status: 400, message: ACCOUNT_ACTION_MESSAGES.input };
  const { userId, action } = parsed.data;
  const block = action === "block";
  if (block && userId === user.id) return { ok: false, status: 403, message: ACCOUNT_ACTION_MESSAGES.self };

  const auth = authAdmin();
  if (!auth.ok) return { ok: false, status: 503, message: ACCOUNT_ACTION_MESSAGES.unavailable };
  let target: User;
  try {
    const { data, error } = await auth.admin.getUserById(userId);
    if (error?.status === 404 || (!error && !data?.user)) return { ok: false, status: 404, message: ACCOUNT_ACTION_MESSAGES.notFound };
    if (error || !data.user || data.user.id !== userId) return { ok: false, status: 503, message: ACCOUNT_ACTION_MESSAGES.unavailable };
    target = data.user;
  } catch {
    return { ok: false, status: 503, message: ACCOUNT_ACTION_MESSAGES.unavailable };
  }
  const targetEmail = target.email?.trim().toLowerCase() ?? "";
  if (block && targetEmail && adminEmails().has(targetEmail)) return { ok: false, status: 403, message: ACCOUNT_ACTION_MESSAGES.admin };

  let blocked: boolean;
  try {
    const { data, error } = await auth.admin.updateUserById(userId, { ban_duration: block ? BAN_FOREVER : "none" });
    if (error || !data?.user) return { ok: false, status: 503, message: ACCOUNT_ACTION_MESSAGES.unavailable };
    blocked = bannedNow(data.user.banned_until);
    if (blocked !== block) return { ok: false, status: 503, message: ACCOUNT_ACTION_MESSAGES.unavailable };
  } catch {
    return { ok: false, status: 503, message: ACCOUNT_ACTION_MESSAGES.unavailable };
  }

  const logged = await recordAdminAction(user, block ? SECURITY_EVENT_KINDS.accountBlock : SECURITY_EVENT_KINDS.accountUnblock,
    `${target.email ?? "konto bez e-maila"} (${target.id})`);
  const done = block ? `Konto ${target.email ?? target.id} jest zablokowane.` : `Konto ${target.email ?? target.id} jest odblokowane.`;
  return { ok: true, status: 200, blocked, email: target.email ?? null, logged,
    message: logged ? done : `${done} ${ACCOUNT_ACTION_MESSAGES.notLogged}` };
}
