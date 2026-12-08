import { ImageResponse } from "next/og";
import { BrandMark } from "./brand-image";

// Ikona na ekran główny iPhone'a i w manifeście (PNG 180×180). Generowana przy budowaniu.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(<BrandMark size={180} />, size);
}
