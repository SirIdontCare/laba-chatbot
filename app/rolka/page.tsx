import type { Metadata } from "next";
import { siteAddress } from "../../lib/site-url";
import Reel from "./reel";

// Rolka do wysyłania: 15-sekundowa animacja w pionie (9:16). Strona publiczna (lib/supabase-proxy.ts),
// bez linku w menu. Nie sprawdza, kto jest zalogowany, nie czyta bazy i nie wywołuje modelu:
// pokazuje tylko stały tekst i adres aplikacji z NEXT_PUBLIC_SITE_URL (wartość z chwili budowania).

export const metadata: Metadata = {
  title: "LABA Super Agent: rolka",
  description: "LABA Super Agent w 15 sekund.",
};

export default function RolkaPage() {
  return <Reel address={siteAddress(process.env.NEXT_PUBLIC_SITE_URL)} />;
}
