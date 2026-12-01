// npm run briefing:test - wywołuje GET /api/cron/morning na lokalnym serwerze tak, jak zrobi to Vercel Cron.
// Sekret wczytujemy z .env.local wbudowanym process.loadEnvFile i nigdzie go nie wypisujemy.
const URL_TO_TEST = "http://localhost:3000/api/cron/morning";

try {
  process.loadEnvFile(".env.local");
} catch {
  console.error("Nie znaleziono pliku .env.local w katalogu projektu. Uruchom polecenie z głównego folderu aplikacji.");
  process.exit(1);
}

const secret = process.env.CRON_SECRET?.trim();
if (!secret) {
  console.error("W pliku .env.local brakuje zmiennej CRON_SECRET.");
  process.exit(1);
}

console.log(`Wywołuję ${URL_TO_TEST} (to może potrwać do 2 minut)...`);
let response;
try {
  response = await fetch(URL_TO_TEST, {
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(150_000),
  });
} catch (error) {
  if (error?.name === "TimeoutError") {
    console.error("Serwer nie odpowiedział w ciągu 150 sekund.");
  } else {
    console.error("Serwer na http://localhost:3000 nie odpowiada. Uruchom go najpierw poleceniem npm run dev.");
  }
  process.exit(1);
}

console.log(`Status odpowiedzi: ${response.status}`);
const text = await response.text();
let body;
try {
  body = JSON.parse(text);
} catch {
  console.error("Odpowiedź nie jest w formacie JSON:");
  console.error(text.slice(0, 500));
  process.exit(1);
}

if (body?.ok && body.briefing) {
  console.log(`Zapisano briefing nr ${body.briefing.id} (${body.briefing.created_at}).\n`);
  console.log(body.briefing.content);
} else {
  console.error(`Błąd: ${body?.error?.message ?? "nieznany błąd"}`);
  process.exit(1);
}
