import { BRAND } from "../lib/brand";

// Znak ✳ narysowany kształtami (do ImageResponse w apple-icon i opengraph-image), żeby nie zależał
// od czcionki: cztery zaokrąglone belki obrócone co 45° w zaokrąglonym kwadracie w kolorze akcentu.
export function BrandMark({ size }: { size: number }) {
  const bar = Math.round(size * 0.1), length = Math.round(size * 0.58);
  return <div style={{ position: "relative", display: "flex", width: size, height: size, borderRadius: size * 0.25,
    background: BRAND.colors.accent }}>
    {[0, 45, 90, 135].map((angle) => <div key={angle} style={{ position: "absolute", left: (size - length) / 2, top: (size - bar) / 2,
      width: length, height: bar, borderRadius: bar, background: BRAND.colors.onAccent, transform: `rotate(${angle}deg)` }} />)}
  </div>;
}
