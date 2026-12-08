import { ImageResponse } from "next/og";
import { BRAND } from "../lib/brand";
import { BrandMark } from "./brand-image";

// Obraz podglądu linku (Facebook, LinkedIn, Slack, Messenger): 1200×630 w stylu strony powitalnej.
// Generowany przy budowaniu; adres pełny dzięki metadataBase z NEXT_PUBLIC_SITE_URL (app/layout.tsx).
export const alt = `${BRAND.name}: ${BRAND.slogan}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  const { colors } = BRAND;
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between",
      padding: "72px 80px", color: colors.ink, position: "relative",
      // Poświata jak w nagłówku strony powitalnej, na całym tle (bez krawędzi).
      backgroundColor: colors.pageLight,
      backgroundImage: `radial-gradient(circle at 82% 22%, ${colors.glow} 0%, ${colors.pageLight} 42%)` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
        <BrandMark size={76} />
        <span style={{ fontSize: 40, letterSpacing: -0.5 }}>{BRAND.name}</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 22, maxWidth: 1040 }}>
        <span style={{ fontSize: 24, letterSpacing: 4, color: colors.accent }}>{BRAND.eyebrow}</span>
        <span style={{ fontSize: 68, lineHeight: 1.1, letterSpacing: -2 }}>{BRAND.slogan.replace(" z AI", "\u00a0z\u00a0AI")}</span>
        <span style={{ fontSize: 30, lineHeight: 1.4, color: colors.muted, maxWidth: 900 }}>{BRAND.description}</span>
      </div>
    </div>,
    size,
  );
}
