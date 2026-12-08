// Adres aplikacji do pokazania na planszy, np. „laba.example.pl”, z wartości NEXT_PUBLIC_SITE_URL.
// Bez „https://”, bez końcowego ukośnika, bez parametrów. Pusta albo błędna wartość = null
// (plansza pokazuje wtedy samą nazwę).
export function siteAddress(value: string | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  const withScheme = /^https?:\/\//i.test(raw) ? raw : raw.includes("://") ? null : `https://${raw}`;
  if (!withScheme) return null;
  try {
    const url = new URL(withScheme);
    return url.host + url.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

// Pełny adres strony (z https://) do metadataBase, np. dla adresu obrazu podglądu linku.
// Pusta albo błędna wartość = undefined (Next.js użyje wtedy adresu lokalnego).
export function siteUrl(value: string | undefined): URL | undefined {
  const address = siteAddress(value);
  if (!address) return undefined;
  const raw = value!.trim();
  try {
    return new URL(/^http:\/\//i.test(raw) ? `http://${address}` : `https://${address}`);
  } catch {
    return undefined;
  }
}
