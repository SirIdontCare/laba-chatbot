// Ceny modeli do SZACUNKU kosztów w panelu /admin/dashboard. Nie zapisujemy kosztu wywołań
// (api_usage ma tylko model i tokeny), więc koszt liczymy: tokeny × cena z tej tabeli.
// Jedyne miejsce z cenami: po zmianie modelu albo cennika popraw wpis tutaj.
//
// Źródło: publiczny cennik OpenRouter (https://openrouter.ai/api/v1/models, pola pricing.prompt
// i pricing.completion), sprawdzony 2026-12-08. Ceny w USD za 1 000 000 tokenów.
// Szacunek NIE obejmuje opłat poza tokenami (wyszukiwanie w internecie, generowane obrazy,
// cache), więc prawdziwy rachunek może być wyższy. Modelu spoza tabeli nie wyceniamy:
// wywołanie z tokenami i nieznanym modelem liczy się jako „brak danych”, a nie zero.
// Model generowania obrazów (google/gemini-nano-banana-2.1) świadomie pominięty:
// jego koszt zależy od wygenerowanych obrazów, nie tylko od tokenów tekstu.

export const PRICES_CHECKED_AT = "2026-12-08";
export const PRICE_CURRENCY = "USD";

type Price = { inputPerMillion: number; outputPerMillion: number };

export const MODEL_PRICES: Readonly<Record<string, Price>> = {
  "mistralai/mistral-small-3.2-24b-instruct": { inputPerMillion: 0.075, outputPerMillion: 0.2 },
  "google/gemini-3.5-flash-lite": { inputPerMillion: 0.3, outputPerMillion: 2.5 },
  "openai/text-embedding-3-small": { inputPerMillion: 0.02, outputPerMillion: 0 },
};

// Koszt jednego wiersza api_usage w USD albo null, gdy nie da się go policzyć.
// Wiersz bez tokenów kosztuje 0 (np. wywołanie odrzucone przez walidację).
// Kilka modeli w jednym wierszu („a, b”) nie da się rozdzielić między ceny, więc = null.
export function estimateCost(model: string | null, inputTokens: number, outputTokens: number): number | null {
  if (inputTokens <= 0 && outputTokens <= 0) return 0;
  const price = model ? MODEL_PRICES[model.trim()] : undefined;
  if (!price) return null;
  return (inputTokens * price.inputPerMillion + outputTokens * price.outputPerMillion) / 1_000_000;
}
