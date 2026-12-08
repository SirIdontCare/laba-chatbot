import "server-only";
import { isAdmin } from "./admin";
import { apiUsageTable, securityEventsTable } from "./supabase-admin";
import type { SignedInUser } from "./supabase-server";
import { warsawDayRange, warsawTime } from "./chat-tools";
import { SECURITY_EVENT_KINDS } from "./security-events";
import { dailyTokenLimit } from "./rate-limit";

// Dane panelu /admin/security. Czytamy je kluczem secret (obie tabele mają RLS bez polityk),
// dlatego każda funkcja najpierw sprawdza, że osoba jest administratorem (ADMIN_EMAILS).

export type SecurityEventRow = { id: number; created_at: string; user_email: string | null; kind: string; reason: string };
export type LimitAlert = { email: string; kind: string; events: number; lastAt: string };
export type TopUser = { email: string; calls: number; inputTokens: number; outputTokens: number; total: number; overDaily: boolean };
export type SecurityDashboard = { events: SecurityEventRow[]; alerts: LimitAlert[]; topUsers: TopUser[]; dailyLimit: number; day: string };

export class NotAdminError extends Error {}

const PAGE = 1000;

export async function loadSecurityDashboard(user: SignedInUser): Promise<SecurityDashboard> {
  if (!isAdmin(user)) throw new NotAdminError("Brak dostępu");
  const events = securityEventsTable();
  const usage = apiUsageTable();
  if (!events.ok || !usage.ok) throw new Error("Brak konfiguracji klucza secret.");
  const signal = AbortSignal.timeout(10_000);
  const day = warsawTime().data;
  const { from, to } = warsawDayRange(day);

  const [latest, limitEvents, usageRows] = await Promise.all([
    events.table().select("id, created_at, user_email, kind, reason")
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(50).abortSignal(signal),
    events.table().select("created_at, user_id, user_email, kind")
      .in("kind", [SECURITY_EVENT_KINDS.hourly, SECURITY_EVENT_KINDS.daily])
      .gte("created_at", from).lt("created_at", to).order("created_at", { ascending: false }).limit(PAGE).abortSignal(signal),
    allUsageToday(usage, from, to, signal),
  ]);
  if (latest.error || limitEvents.error) throw new Error("Nie udało się odczytać zdarzeń.");

  // Alerty: kto dziś przekroczył limit (zdarzenia limitów są zapisywane najwyżej raz na 10 minut).
  const alerts = new Map<string, LimitAlert>();
  for (const row of (limitEvents.data ?? []) as { created_at: string; user_id: string | null; user_email: string | null; kind: string }[]) {
    const email = row.user_email ?? row.user_id ?? "nieznany";
    const key = `${email}\n${row.kind}`;
    const alert = alerts.get(key);
    if (alert) alert.events++;
    else alerts.set(key, { email, kind: row.kind, events: 1, lastAt: row.created_at });
  }

  // Top użytkowników według tokenów zużytych dziś (czas polski).
  const dailyLimit = dailyTokenLimit();
  const users = new Map<string, TopUser>();
  for (const row of usageRows) {
    const key = row.user_id;
    const item = users.get(key) ?? { email: row.user_email ?? row.user_id, calls: 0, inputTokens: 0, outputTokens: 0, total: 0, overDaily: false };
    item.calls++;
    item.inputTokens += row.input_tokens ?? 0;
    item.outputTokens += row.output_tokens ?? 0;
    item.total = item.inputTokens + item.outputTokens;
    item.overDaily = item.total >= dailyLimit;
    users.set(key, item);
  }
  const topUsers = [...users.values()].sort((a, b) => b.total - a.total || b.calls - a.calls).slice(0, 10);

  return { events: (latest.data ?? []) as SecurityEventRow[], alerts: [...alerts.values()], topUsers, dailyLimit, day };
}

type UsageRow = { user_id: string; user_email: string | null; input_tokens: number | null; output_tokens: number | null };

async function allUsageToday(usage: Extract<ReturnType<typeof apiUsageTable>, { ok: true }>, from: string, to: string, signal: AbortSignal) {
  const rows: UsageRow[] = [];
  for (let offset = 0; offset < 50 * PAGE; offset += PAGE) {
    const { data, error } = await usage.table().select("user_id, user_email, input_tokens, output_tokens")
      .gte("created_at", from).lt("created_at", to).order("id", { ascending: true }).range(offset, offset + PAGE - 1).abortSignal(signal);
    if (error || !Array.isArray(data)) throw new Error("Nie udało się odczytać użycia.");
    rows.push(...(data as UsageRow[]));
    if (data.length < PAGE) break;
  }
  return rows;
}
