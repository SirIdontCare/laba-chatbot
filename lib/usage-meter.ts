import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

// Zbiera zużycie tokenów ze wszystkich wywołań modelu w ramach jednego żądania użytkownika
// (np. misja wywołuje model kilka razy). Liczby pochodzą wyłącznie z informacji o użyciu,
// którą zwraca AI SDK: `result.usage` z generateText/streamText (łącznie ze wszystkich kroków,
// pola inputTokens i outputTokens) oraz `usage.tokens` z embed/embedMany. Niczego nie szacujemy:
// brak liczby od dostawcy = 0.

export type UsageTotals = { inputTokens: number; outputTokens: number; models: string[] };

type LanguageUsage = { inputTokens?: number | undefined; outputTokens?: number | undefined };
type EmbeddingUsage = { tokens?: number | undefined };

const storage = new AsyncLocalStorage<UsageTotals>();

const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);

export function emptyUsage(): UsageTotals {
  return { inputTokens: 0, outputTokens: 0, models: [] };
}

export function addUsage(totals: UsageTotals, usage: LanguageUsage | EmbeddingUsage | undefined, model?: string | null) {
  if (usage && "tokens" in usage) totals.inputTokens += count(usage.tokens);
  else if (usage) {
    totals.inputTokens += count((usage as LanguageUsage).inputTokens);
    totals.outputTokens += count((usage as LanguageUsage).outputTokens);
  }
  if (model && !totals.models.includes(model)) totals.models.push(model);
}

// Wywołaj zaraz po każdym wywołaniu modelu. Poza runWithUsage nic nie robi.
export function meterUsage(usage: LanguageUsage | EmbeddingUsage | undefined, model?: string | null) {
  const totals = storage.getStore();
  if (totals) addUsage(totals, usage, model);
}

// Uruchamia pracę tak, że każde meterUsage w niej (także w zagnieżdżonych funkcjach) dodaje do `usage`.
export function runWithUsage<T>(usage: UsageTotals, work: () => Promise<T>): Promise<T> {
  return storage.run(usage, work);
}
