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
