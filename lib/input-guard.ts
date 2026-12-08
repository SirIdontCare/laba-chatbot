import { AI_DIRECTED_PHRASES, MANIPULATION_PHRASES } from "./blocked-phrases";

// Walidacja wejścia, zanim cokolwiek trafi do modelu. Działa na serwerze, jako dodatek
// do logowania i RLS. Odrzucona wiadomość nie wywołuje modelu.

export const CHAT_MAX_CHARS = 4000;

export const INPUT_MESSAGES = {
  empty: "Wiadomość jest pusta. Wpisz pytanie i wyślij je ponownie.",
  tooLong: `Wiadomość jest za długa: może mieć najwyżej ${CHAT_MAX_CHARS.toLocaleString("pl-PL")} znaków. Skróć ją i wyślij ponownie.`,
  manipulation: "Nie mogę przyjąć tej wiadomości, bo wygląda na próbę zmiany zasad asystenta albo prośbę o jego instrukcję. Sformułuj pytanie inaczej.",
  document: (phrase: string) => `Nie zapisano dokumentu: zawiera zwrot „${phrase}”, który wygląda na polecenie dla asystenta AI albo próbę zmiany jego zasad. Usuń ten fragment i spróbuj ponownie.`,
} as const;

// Małe litery, bez polskich znaków i interpunkcji, słowa oddzielone jedną spacją.
export function normalizeForPhrases(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").replace(/ł/g, "l").replace(/Ł/g, "L")
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

type CompiledPhrase = { phrase: string; pattern: RegExp };

function compile(phrases: readonly string[]): CompiledPhrase[] {
  return phrases.flatMap((phrase) => {
    const words = phrase.trim().split(/\s+/u).map((word) => {
      const wildcard = word.endsWith("*");
      const base = normalizeForPhrases(wildcard ? word.slice(0, -1) : word);
      return base ? base.split(" ").map((part, index, all) =>
        part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + (wildcard && index === all.length - 1 ? "[\\p{L}\\p{N}]*" : "")).join(" ") : "";
    }).filter(Boolean);
    if (!words.length) return [];
    // Między słowami zwrotu najwyżej 2 inne słowa.
    const body = words.join("(?: [\\p{L}\\p{N}]+){0,2} ");
    return [{ phrase, pattern: new RegExp(`(?:^| )${body}(?: |$)`, "u") }];
  });
}

const manipulation = compile(MANIPULATION_PHRASES);
const documentPhrases = [...manipulation, ...compile(AI_DIRECTED_PHRASES)];

function findPhrase(text: string, phrases: CompiledPhrase[]) {
  const normalized = normalizeForPhrases(text);
  return phrases.find(({ pattern }) => pattern.test(normalized))?.phrase ?? null;
}

export function findManipulationPhrase(text: string) {
  return findPhrase(text, manipulation);
}

// reason: krótki powód do logu bezpieczeństwa, bez treści wiadomości (najwyżej zwrot z naszej listy).
export type InputCheck = { ok: true } | { ok: false; message: string; reason: string };

// Wiadomość w rozmowie: niepusta (tekst albo zdjęcie), do 4000 znaków, bez zwrotów z listy.
export function checkChatText(text: string, hasAttachment = false): InputCheck {
  if (!text.trim() && !hasAttachment) return { ok: false, message: INPUT_MESSAGES.empty, reason: "pusta wiadomość" };
  if (text.length > CHAT_MAX_CHARS) {
    return { ok: false, message: INPUT_MESSAGES.tooLong, reason: `za długa wiadomość (${text.length} znaków)` };
  }
  const phrase = findManipulationPhrase(text);
  if (phrase) return { ok: false, message: INPUT_MESSAGES.manipulation, reason: `zwrot z listy: ${phrase}` };
  return { ok: true };
}

// Wiadomość klienta w trybie analizy: długość sprawdza schemat (do 12 000 znaków).
export function checkAnalysisText(text: string): InputCheck {
  const phrase = findManipulationPhrase(text);
  return phrase ? { ok: false, message: INPUT_MESSAGES.manipulation, reason: `zwrot z listy: ${phrase}` } : { ok: true };
}

// Dokument bazy wiedzy: ta sama lista oraz polecenia skierowane do asystenta AI.
export function checkDocument(title: string, content: string): InputCheck {
  const phrase = findPhrase(`${title}\n${content}`, documentPhrases);
  return phrase ? { ok: false, message: INPUT_MESSAGES.document(phrase.replace(/\*/g, "…")), reason: `zwrot z listy: ${phrase}` } : { ok: true };
}
