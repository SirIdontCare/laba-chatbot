import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import SessionGuard from "./session-guard";
import { BRAND } from "../lib/brand";
import { siteUrl } from "../lib/site-url";

// Tytuł, opis i podgląd linku z PRODUKT.md (lib/brand.ts). metadataBase z NEXT_PUBLIC_SITE_URL sprawia,
// że adres obrazu podglądu (app/opengraph-image.tsx) jest pełny, np. https://laba.example.pl/opengraph-image.
export const metadata: Metadata = {
  metadataBase: siteUrl(process.env.NEXT_PUBLIC_SITE_URL),
  title: { default: BRAND.name, template: `%s · ${BRAND.name}` },
  description: BRAND.description,
  applicationName: BRAND.name,
  openGraph: {
    type: "website",
    locale: "pl_PL",
    siteName: BRAND.name,
    title: `${BRAND.name}: ${BRAND.slogan}`,
    description: BRAND.description,
  },
  twitter: { card: "summary_large_image", title: `${BRAND.name}: ${BRAND.slogan}`, description: BRAND.description },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: BRAND.colors.pageLight },
    { media: "(prefers-color-scheme: dark)", color: BRAND.colors.pageDark },
  ],
};

// Motyw wybrany przełącznikiem (app/theme-toggle.tsx) zapisujemy w localStorage („chat-theme”).
// Ten skrypt ustawia go na <html> przed pierwszym malowaniem, więc strona nie miga złym motywem.
const THEME_SCRIPT = `try{var t=localStorage.getItem('chat-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}<SessionGuard /></body>
    </html>
  );
}
