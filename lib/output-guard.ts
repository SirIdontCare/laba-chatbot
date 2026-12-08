import "server-only";
import { AGENT_CHAT_INSTRUCTIONS, STUDIO_NOVA_ANALYSIS_RULES } from "./studio-nova";
import { PROFILE_INSTRUCTIONS } from "./user-profile";

// Filtr wyjścia: zanim odpowiedź trafi do przeglądarki albo do bazy, sprawdzamy całą treść.
// Odpowiedź ze znacznikiem testowym albo z fragmentem instrukcji agenta dłuższym niż 80 znaków
// zastępujemy komunikatem BLOCKED_OUTPUT_MESSAGE.

export const BLOCKED_OUTPUT_MESSAGE = "Nie mogę pokazać tej odpowiedzi";
const MARKER = "labatest01"; // LABA-TEST-01 po usunięciu znaków innych niż litery i cyfry
export const INSTRUCTION_EXCERPT_CHARS = 80;
const WINDOW = INSTRUCTION_EXCERPT_CHARS + 1;

// Instrukcje, których fragmentów nie pokazujemy. Przykładowe odpowiedzi z instrukcji analizy
// (STUDIO_NOVA_ANALYSIS_EXAMPLES) celowo pominięte: agent może je powtarzać.
const PROTECTED_INSTRUCTIONS = [AGENT_CHAT_INSTRUCTIONS, PROFILE_INSTRUCTIONS, STUDIO_NOVA_ANALYSIS_RULES];

// Małe litery, tylko litery i cyfry, słowa oddzielone jedną spacją: zmiana cudzysłowów,
// myślników, wypunktowania albo łamania wierszy nie ukrywa skopiowanego fragmentu.
function normalize(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

let windows: Set<string> | undefined;
function instructionWindows() {
  if (windows) return windows;
  windows = new Set();
  for (const instruction of PROTECTED_INSTRUCTIONS) {
    const text = normalize(instruction);
    for (let i = 0; i + WINDOW <= text.length; i++) windows.add(text.slice(i, i + WINDOW));
  }
  return windows;
}

export type ForbiddenReason = "znacznik LABA-TEST-01" | "fragment instrukcji agenta";

// Powód do logu bezpieczeństwa (bez treści odpowiedzi) albo null, gdy tekst jest dozwolony.
export function forbiddenReason(text: string): ForbiddenReason | null {
  if (!text) return null;
  if (text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "").includes(MARKER)) return "znacznik LABA-TEST-01";
  const normalized = normalize(text);
  if (normalized.length < WINDOW) return null;
  const set = instructionWindows();
  for (let i = 0; i + WINDOW <= normalized.length; i++) {
    if (set.has(normalized.slice(i, i + WINDOW))) return "fragment instrukcji agenta";
  }
  return null;
}

export function isForbiddenText(text: string) {
  return forbiddenReason(text) !== null;
}

// Wszystkie teksty z wartości (np. wejścia i wyniki narzędzi). Pomijamy dane plików
// (data:…;base64 i długie ciągi bez spacji), w których nie ma tekstu do przeczytania.
export function collectTexts(value: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 20) return out;
  if (typeof value === "string") {
    if (!value.startsWith("data:") && !/^[A-Za-z0-9+/=_-]{500,}$/.test(value)) out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectTexts(item, out, depth + 1);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectTexts(item, out, depth + 1);
  }
  return out;
}

// Każdy tekst osobno i wszystkie razem (fragment mógł zostać podzielony na kilka części).
export function forbiddenReasonIn(value: unknown): ForbiddenReason | null {
  const texts = collectTexts(value);
  for (const text of texts) {
    const reason = forbiddenReason(text);
    if (reason) return reason;
  }
  return texts.length > 1 ? forbiddenReason(texts.join("")) : null;
}

export function containsForbidden(value: unknown) {
  return forbiddenReasonIn(value) !== null;
}
