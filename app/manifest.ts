import type { MetadataRoute } from "next";
import { BRAND } from "../lib/brand";

// Opis aplikacji dla przeglądarki (nazwa, kolory, ikona). Bez trybu offline i bez service workera.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND.name,
    short_name: BRAND.shortName,
    description: BRAND.description,
    lang: "pl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: BRAND.colors.pageLight,
    theme_color: BRAND.colors.accent,
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png", purpose: "any" },
    ],
  };
}
