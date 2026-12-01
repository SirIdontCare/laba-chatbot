// npm run briefing:test - wywołuje GET /api/cron/morning na http://localhost:3000.
// npm run briefing:prod - to samo, ale na adresie aplikacji z APP_URL w .env.local.
// Sekret wczytujemy z .env.local wbudowanym process.loadEnvFile i nigdzie go nie wypisujemy.
// Skrypt nie wysyła nagłówka x-vercel-cron-schedule, więc briefing zapisze się jako „ręcznie”.
const prod = process.argv.includes("--prod");

try {
  process.loadEnvFile(".env.local");
} catch {
  console.error("Nie znaleziono pliku .env.local w katalogu projektu. Uruchom polecenie z głównego folderu aplikacji.");
  process.exit(1);
}

let base = "http://localhost:3000";
if (prod) {
  const appUrl = process.env.APP_URL?.trim();
  if (!appUrl) {
    console.error("W pliku .env.local brakuje zmiennej APP_URL (adres aplikacji na Vercel, np. https://moja-aplikacja.vercel.app).");
    process.exit(1);
  }
  let parsed;
  try {
    parsed = new URL(appUrl);
  } catch {
    console.error("APP_URL nie jest poprawnym adresem. Wpisz go razem z https://, np. https://moja-aplikacja.vercel.app");
    process.exit(1);
  }
  if (parsed.protocol !== "https:") {
    console.error("APP_URL musi zaczynać się od https://, żeby sekret nie szedł niezaszyfrowanym połączeniem.");
    process.exit(1);
  }
  base = parsed.origin;
}

const secret = process.env.CRON_SECRET?.trim();
if (!secret) {
  console.error("W pliku .env.local brakuje zmiennej CRON_SECRET.");
  process.exit(1);
}

const target = `${base}/api/cron/morning`;
console.log(`Wywołuję ${target} (to może potrwać do 2 minut)...`);
let response;
try {
  response = await fetch(target, {
    headers: { Authorization: `Bearer ${secret}` },
    redirect: "manual",
    signal: AbortSignal.timeout(150_000),
  });
} catch (error) {
  if (error?.name === "TimeoutError") {
    console.error("Serwer nie odpowiedział w ciągu 150 sekund.");
  } else if (prod) {
    console.error(`Serwer ${base} nie odpowiada. Sprawdź adres w APP_URL i połączenie z internetem.`);
  } else {
    console.error("Serwer na http://localhost:3000 nie odpowiada. Uruchom go najpierw poleceniem npm run dev.");
  }
  process.exit(1);
}

console.log(`Status odpowiedzi: ${response.status}`);
if (response.status >= 300 && response.status < 400) {
  console.error("Serwer przekierował żądanie zamiast odpowiedzieć. Adres jest chroniony logowaniem Vercel " +
    "albo to nie ten adres. Użyj głównego adresu produkcyjnego aplikacji (Settings → Domains).");
  process.exit(1);
}
if (response.status === 401) {
  console.error("Odmowa dostępu (401): CRON_SECRET w .env.local różni się od tego na serwerze albo serwer go nie ma.");
  process.exit(1);
}
const text = await response.text();
let body;
try {
  body = JSON.parse(text);
} catch {
  console.error("Odpowiedź nie jest w formacie JSON:");
  console.error(text.slice(0, 500));
  process.exit(1);
}

if (body?.podsumowanie) {
  const p = body.podsumowanie;
  console.log(`Wyzwalacz: ${p.wyzwalacz} | status: ${p.status} | godzina: ${p.godzina}` + (p.komunikat ? `\n${p.komunikat}` : ""));
}
if (body?.briefing) {
  console.log(`Briefing nr ${body.briefing.id}.\n`);
  console.log(body.briefing.content);
  if (body.briefing.status === "błąd") process.exit(1);
} else {
  console.error(`Błąd: ${body?.error?.message ?? "nieznany błąd"}`);
  process.exit(1);
}
