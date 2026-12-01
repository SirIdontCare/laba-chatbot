// npm run webhook:test - wysyła zdarzenie testowe na http://localhost:3000/api/webhook.
// Sekret wczytujemy z .env.local wbudowanym process.loadEnvFile i nigdzie go nie wypisujemy.
const URL_TO_TEST = "http://localhost:3000/api/webhook";
const TEST_EVENT = {
  event_id: "evt-101",
  type: "nowa_opinia",
  data: {
    klient: "Irena Sowa",
    ocena: 2,
    tresc: "Kurs był ciekawy, ale kubek pękł po tygodniu i nikt nie odpisał na moją reklamację.",
  },
};

try {
  process.loadEnvFile(".env.local");
} catch {
  console.error("Nie znaleziono pliku .env.local w katalogu projektu. Uruchom polecenie z głównego folderu aplikacji.");
  process.exit(1);
}

const secret = process.env.WEBHOOK_SECRET?.trim();
if (!secret) {
  console.error("W pliku .env.local brakuje zmiennej WEBHOOK_SECRET.");
  process.exit(1);
}

console.log(`Wysyłam zdarzenie ${TEST_EVENT.event_id} (${TEST_EVENT.type}) na ${URL_TO_TEST}...`);
let response;
try {
  response = await fetch(URL_TO_TEST, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify(TEST_EVENT),
    redirect: "manual",
    signal: AbortSignal.timeout(150_000),
  });
} catch (error) {
  if (error?.name === "TimeoutError") console.error("Serwer nie odpowiedział w ciągu 150 sekund.");
  else console.error("Serwer na http://localhost:3000 nie odpowiada. Uruchom go najpierw poleceniem npm run dev.");
  process.exit(1);
}

console.log(`Status odpowiedzi: ${response.status}`);
if (response.status === 401) {
  console.error("Odmowa dostępu (401): WEBHOOK_SECRET w .env.local różni się od tego na serwerze. Po zmianie .env.local zrestartuj npm run dev.");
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

if (body?.ok && body.briefing) {
  const p = body.podsumowanie;
  console.log(`Wyzwalacz: ${p.wyzwalacz} | status: ${p.status} | pilność: ${p.pilnosc ?? "?"} | godzina: ${p.godzina}`);
  console.log(`Zapisano reakcję nr ${body.briefing.id}.\n`);
  console.log(body.briefing.content);
} else {
  console.error(`Błąd: ${body?.error?.message ?? "nieznany błąd"}`);
  process.exit(1);
}
