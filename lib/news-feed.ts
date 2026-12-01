import "server-only";

// Darmowy kanał RSS Google News, bez klucza. Format: https://news.google.com/rss/search?q=...
// Parsujemy go prostymi wyrażeniami regularnymi, bez dodatkowych bibliotek.

export type NewsItem = { tytul: string; serwis: string; data: string; link: string };
export type NewsResult =
  | { ok: true; temat: string; wiadomosci: NewsItem[]; pobranoAt: string; zrodlo: string }
  | { ok: false; temat: string; komunikat: string; pobranoAt: string; zrodlo: string };

const DAY_MS = 24 * 60 * 60 * 1000;

export function newsFeedUrl(topic: string) {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(`${topic} when:7d`)}&hl=pl&gl=PL&ceid=PL:pl`;
}

function decode(text: string) {
  return text
    .replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();
}

function tag(item: string, name: string) {
  const match = item.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return match ? decode(match[1]) : "";
}

// Trzy (domyślnie) najnowsze wiadomości z ostatnich 7 dni, od najnowszej.
export async function fetchNews(topic: string, abortSignal?: AbortSignal, limit = 3): Promise<NewsResult> {
  const zrodlo = newsFeedUrl(topic);
  const pobranoAt = () => new Date().toISOString();
  const failure = (komunikat: string): NewsResult => ({ ok: false, temat: topic, komunikat, pobranoAt: pobranoAt(), zrodlo });
  try {
    const timeout = AbortSignal.timeout(10000);
    const response = await fetch(zrodlo, {
      signal: abortSignal ? AbortSignal.any([abortSignal, timeout]) : timeout,
      cache: "no-store",
      headers: { Accept: "application/rss+xml, application/xml", "User-Agent": "LabaChatbot/0.1 (educational assistant)" },
    });
    if (!response.ok) return failure(`Google News nie odpowiada (kod ${response.status}).`);
    const xml = await response.text();
    if (!/<rss[\s>]/i.test(xml)) return failure("Google News zwrócił dane w nieoczekiwanym formacie.");
    const now = Date.now();
    const items: (NewsItem & { time: number })[] = [];
    for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
      const link = tag(item, "link");
      const time = Date.parse(tag(item, "pubDate"));
      const serwis = tag(item, "source");
      let tytul = tag(item, "title");
      // Google dopisuje nazwę serwisu na końcu tytułu: „Tytuł - Serwis”.
      if (serwis && tytul.endsWith(` - ${serwis}`)) tytul = tytul.slice(0, -(serwis.length + 3)).trim();
      if (!tytul || !/^https:\/\//.test(link) || !Number.isFinite(time)) continue;
      if (time < now - 7 * DAY_MS || time > now + DAY_MS) continue;
      items.push({ tytul, serwis: serwis || "nieznany serwis", data: new Date(time).toISOString(), link, time });
    }
    items.sort((a, b) => b.time - a.time);
    const wiadomosci = items.slice(0, limit).map(({ time: _time, ...rest }) => rest);
    return { ok: true, temat: topic, wiadomosci, pobranoAt: pobranoAt(), zrodlo };
  } catch {
    if (abortSignal?.aborted) return failure("Pobieranie wiadomości zostało przerwane.");
    return failure("Nie udało się pobrać wiadomości z Google News: usługa nie odpowiada lub przekroczono czas oczekiwania.");
  }
}
