// Panel administratora: dostęp tylko dla ADMIN_EMAILS (sprawdzany na serwerze w każdej akcji),
// weryfikacja identyfikatora konta z przeglądarki, ochrona administratorów, log blokad
// w security_events i natychmiastowa blokada wywołań modelu. Bez prawdziwej sieci:
// Supabase (REST i Auth Admin) jest podstawiony przez fetch.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText, filename);
// Strony panelu to pliki .tsx (JSX). fileName mówi TypeScriptowi, że to TSX.
require.extensions[".tsx"] = (module, filename) => module._compile(ts.transpileModule(readFileSync(filename, "utf8"), {
  fileName: filename,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText, filename);
const DB = "https://admin-db.test";
Object.assign(process.env, {
  NODE_ENV: "development", VERCEL: "",
  OPENROUTER_API_KEY: "fake-key", OPENROUTER_MODEL: "test/chat-model",
  NEXT_PUBLIC_SUPABASE_URL: DB, SUPABASE_SECRET_KEY: "sb_secret_test",
});
const ADMINS = "test@example.com, Other-Admin@example.com";
process.env.ADMIN_EMAILS = ADMINS;
const { installFakeAuth, fakeAuthAdmin, fakeAuthState, testUser, TEST_AUTH_COOKIE, TEST_USER } = require("./fake-auth.cjs");
installFakeAuth({ realRateLimit: true });
const { POST: accountAction } = require("../app/api/admin/users/route.ts");
const { loadAdminDashboard, loadAdminUsers, setAccountBlocked, NotAdminError, lastWarsawDays, dashboardPeriod } = require("../lib/admin-panel.ts");
const { checkRateLimit } = require("../lib/rate-limit.ts");
const { estimateCost } = require("../lib/model-prices.ts");

const USER = { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", email: "jan@example.com" };
const OTHER_ADMIN = { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", email: "other-admin@example.com" };

function installFetch(t, { usage = [], rpc = "missing" } = {}) {
  const auth = fakeAuthAdmin(DB, { unknown: "missing" });
  auth.add({ id: TEST_USER.id, email: TEST_USER.email });
  auth.add(USER);
  auth.add(OTHER_ADMIN);
  const state = { auth, events: [], usageInserts: [], rest: [] };
  t.mock.method(global, "fetch", async (input, options = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (options.method ?? "GET").toUpperCase();
    const handled = auth.handle(url, method, options.body);
    if (handled) return handled;
    assert.ok(url.startsWith(`${DB}/rest/v1/`), `Nieoczekiwane zapytanie: ${method} ${url}`);
    assert.equal(new Headers(options.headers).get("apikey"), "sb_secret_test");
    state.rest.push(`${method} ${url}`);
    if (url.startsWith(`${DB}/rest/v1/security_events`)) {
      if (method === "POST") { state.events.push(JSON.parse(options.body)); return new Response(null, { status: 201 }); }
      // Filtry eq (kind, user_id) jak w PostgREST: potrzebne do ograniczania częstotliwości zdarzeń.
      const filters = [...new URL(url).searchParams].filter(([, value]) => value.startsWith("eq."));
      return Response.json(state.events.map((event, index) => ({ id: index + 1, ...event }))
        .filter((event) => filters.every(([column, value]) => String(event[column]) === value.slice(3))));
    }
    if (url.startsWith(`${DB}/rest/v1/api_usage`)) {
      if (method === "POST") {
        state.usageInserts.push(JSON.parse(options.body));
        return Response.json({ id: 500 + state.usageInserts.length, created_at: new Date().toISOString() });
      }
      if (method === "DELETE" || method === "PATCH") return new Response(null, { status: 204 });
      if (url.includes("select=id")) return Response.json([]);
      if (url.includes("select=input_tokens")) return Response.json([]);
      return Response.json(usage);
    }
    if (url.startsWith(`${DB}/rest/v1/rpc/`)) {
      if (rpc === "missing") return Response.json({ code: "PGRST202", message: "Could not find the function" }, { status: 404 });
      return Response.json(url.includes("per_day") ? rpc.perDay : rpc.perUser);
    }
    throw new Error(`Nieoczekiwane zapytanie: ${method} ${url}`);
  });
  return state;
}

const post = (body, { cookie = TEST_AUTH_COOKIE, origin = "http://localhost:3000" } = {}) =>
  new Request("http://localhost:3000/api/admin/users", {
    method: "POST", headers: { "content-type": "application/json", ...(origin ? { origin } : {}), ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });

const withAdmins = async (value, work) => {
  process.env.ADMIN_EMAILS = value;
  try { return await work(); } finally { process.env.ADMIN_EMAILS = ADMINS; }
};

test("akcja blokady: bez logowania 401, z obcej strony 403 — bez odczytu kont", async (t) => {
  const state = installFetch(t);
  assert.equal((await accountAction(post({ userId: USER.id, action: "block" }, { cookie: null }))).status, 401);
  assert.equal((await accountAction(post({ userId: USER.id, action: "block" }, { origin: "https://evil.example" }))).status, 403);
  assert.equal(state.auth.calls.length, 0);
  assert.equal(state.auth.accounts.get(USER.id).banned_until, null);
});

test("akcja blokady: konto spoza ADMIN_EMAILS dostaje „Brak dostępu”, nic nie jest czytane ani zmieniane", async (t) => {
  const state = installFetch(t);
  const response = await withAdmins("admin@example.com", () => accountAction(post({ userId: USER.id, action: "block" })));
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /Brak dostępu/);
  assert.equal(state.auth.calls.length, 0);
  assert.deepEqual(state.events.map((event) => event.kind), ["brak dostępu"]);
  assert.equal(state.rest.filter((line) => line.startsWith("GET")).length, 0);
});

test("funkcje panelu same sprawdzają ADMIN_EMAILS (także wywołane z pominięciem strony)", async (t) => {
  const state = installFetch(t);
  await withAdmins("admin@example.com", async () => {
    await assert.rejects(loadAdminDashboard(testUser()), NotAdminError);
    await assert.rejects(loadAdminUsers(testUser()), NotAdminError);
    await assert.rejects(setAccountBlocked(testUser(), { userId: USER.id, action: "block" }), NotAdminError);
  });
  assert.equal(state.auth.calls.length, 0);
  assert.equal(state.rest.length, 0);
});

test("identyfikator z przeglądarki: zły format i dodatkowe pola = 400, nieznane konto = 404, bez zmian", async (t) => {
  const state = installFetch(t);
  for (const body of [{ userId: "1 or 1=1", action: "block" }, { userId: USER.id, action: "delete" },
    { userId: USER.id, action: "block", email: "ktos@example.com" }, [USER.id]]) {
    assert.equal((await accountAction(post(body))).status, 400, JSON.stringify(body));
  }
  assert.equal(state.auth.calls.length, 0);
  const unknown = await accountAction(post({ userId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", action: "block" }));
  assert.equal(unknown.status, 404);
  assert.equal(state.auth.calls.filter((call) => call.method === "PUT").length, 0);
  assert.equal(state.events.length, 0);
});

test("nie można zablokować siebie ani innego adresu z ADMIN_EMAILS (wielkość liter bez znaczenia)", async (t) => {
  const state = installFetch(t);
  const self = await accountAction(post({ userId: TEST_USER.id, action: "block" }));
  assert.equal(self.status, 403);
  assert.match((await self.json()).error, /własnego/);
  const admin = await accountAction(post({ userId: OTHER_ADMIN.id, action: "block" }));
  assert.equal(admin.status, 403);
  assert.match((await admin.json()).error, /ADMIN_EMAILS/);
  assert.equal(state.auth.calls.filter((call) => call.method === "PUT").length, 0);
  assert.equal(state.auth.accounts.get(OTHER_ADMIN.id).banned_until, null);
});

test("blokada: ban w Supabase Auth, wpis kto/kogo w security_events, model odrzucony od razu; odblokowanie przywraca", async (t) => {
  const state = installFetch(t);
  const blocked = await accountAction(post({ userId: USER.id, action: "block" }));
  assert.equal(blocked.status, 200);
  assert.deepEqual(await blocked.json(), { blocked: true, logged: true, message: "Konto jan@example.com jest zablokowane." });
  assert.deepEqual(state.auth.calls.find((call) => call.method === "PUT").body, { ban_duration: "876000h" });
  assert.ok(Date.parse(state.auth.accounts.get(USER.id).banned_until) > Date.now() + 365 * 24 * 3_600_000);
  assert.deepEqual(state.events.at(-1), { user_id: TEST_USER.id, user_email: TEST_USER.email, kind: "blokada konta",
    reason: `jan@example.com (${USER.id})` });

  // Zablokowana osoba ma jeszcze ważny token, ale model już nie ruszy: bez wiersza w api_usage.
  const denied = await checkRateLimit(USER, "/api/agent:chat", "test/chat-model");
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 403);
  assert.equal(denied.code, "account_blocked");
  assert.equal(state.usageInserts.length, 0);
  assert.equal(state.events.at(-1).kind, "zablokowane konto");

  const unblocked = await accountAction(post({ userId: USER.id, action: "unblock" }));
  assert.equal(unblocked.status, 200);
  assert.equal((await unblocked.json()).blocked, false);
  assert.equal(state.auth.accounts.get(USER.id).banned_until, null);
  assert.equal(state.events.at(-1).kind, "odblokowanie konta");
  assert.equal((await checkRateLimit(USER, "/api/agent:chat", "test/chat-model")).ok, true);
});

test("przegląd: 7 dni z zerami, tokeny, szacunek kosztu i „brak danych” zamiast zera", async (t) => {
  const now = new Date().toISOString();
  const usage = [
    { user_id: USER.id, user_email: USER.email, created_at: now, model: "mistralai/mistral-small-3.2-24b-instruct", input_tokens: 1000, output_tokens: 500 },
    { user_id: TEST_USER.id, user_email: TEST_USER.email, created_at: now, model: "mistralai/mistral-small-3.2-24b-instruct", input_tokens: 200, output_tokens: 0 },
  ];
  installFetch(t, { usage });
  const data = await loadAdminDashboard(testUser());
  assert.equal(data.days.length, 7);
  assert.deepEqual(data.days.map((day) => day.day), lastWarsawDays().days);
  assert.ok(data.days.slice(0, 6).every((day) => day.users === 0 && day.tokens === 0 && day.cost === 0));
  assert.equal(data.totals.users, 2);
  assert.equal(data.totals.tokens, 1700);
  assert.equal(data.totals.conversations, null, "bez funkcji SQL rozmowy to brak danych, nie zero");
  assert.ok(data.days.every((day) => day.conversations === null));
  assert.ok(Math.abs(data.totals.cost - (1200 * 0.075 + 500 * 0.2) / 1e6) < 1e-12);
  assert.equal(data.newAccounts, 0);
});

test("przegląd: model bez ceny = brak danych; liczby rozmów z funkcji SQL, puste dni = 0", async (t) => {
  const range = lastWarsawDays();
  installFetch(t, {
    usage: [{ user_id: USER.id, user_email: USER.email, created_at: new Date().toISOString(), model: "nieznany/model", input_tokens: 10, output_tokens: 10 }],
    rpc: { perDay: [{ day: range.today, conversations: 3 }], perUser: [{ user_id: USER.id, conversations: 5 }] },
  });
  const data = await loadAdminDashboard(testUser());
  assert.equal(data.totals.cost, null);
  assert.equal(data.totals.costUnpriced, 1);
  assert.equal(data.days.at(-1).cost, null);
  assert.equal(data.days[0].cost, 0);
  assert.equal(data.totals.conversations, 3);
  assert.deepEqual(data.days.map((day) => day.conversations), [0, 0, 0, 0, 0, 0, 3]);

  const users = await loadAdminUsers(testUser());
  const jan = users.rows.find((row) => row.id === USER.id);
  assert.equal(jan.conversations, 5);
  assert.equal(jan.tokens7d, 20);
  assert.equal(jan.tokensToday, 20);
  assert.equal(jan.blocked, false);
  assert.equal(jan.protectedAccount, false);
  assert.equal(users.rows.find((row) => row.id === OTHER_ADMIN.id).protectedAccount, true);
  assert.equal(users.rows.find((row) => row.id === TEST_USER.id).protectedAccount, true);
});

test("cennik: zero tokenów = 0, nieznany model lub kilka modeli w wierszu = null", () => {
  assert.equal(estimateCost(null, 0, 0), 0);
  assert.equal(estimateCost("nieznany/model", 1, 0), null);
  assert.equal(estimateCost("a/b, c/d", 1, 1), null);
  assert.ok(estimateCost("openai/text-embedding-3-small", 1_000_000, 0) === 0.02);
});

test("okres przeglądu: tylko 7 albo 30 dni, każda inna wartość = 7", () => {
  assert.equal(dashboardPeriod("30"), 30);
  assert.equal(dashboardPeriod(["30", "7"]), 30);
  for (const raw of [undefined, "", "7", "31", "30 ", "-1", "365", "30; drop table", ["x"]]) {
    assert.equal(dashboardPeriod(raw), raw === "7" ? 7 : 7, JSON.stringify(raw));
  }
});

test("przegląd 30 dni: kafelki i wykresy z tego samego okresu, tokeny wejściowe i wyjściowe osobno, licznik wywołań bez ceny", async (t) => {
  const now = new Date().toISOString();
  installFetch(t, { usage: [
    { user_id: USER.id, user_email: USER.email, created_at: now, model: "mistralai/mistral-small-3.2-24b-instruct", input_tokens: 900, output_tokens: 100 },
    { user_id: USER.id, user_email: USER.email, created_at: now, model: "nieznany/model", input_tokens: 50, output_tokens: 5 },
    { user_id: USER.id, user_email: USER.email, created_at: now, model: null, input_tokens: 0, output_tokens: 0 },
  ] });
  const data = await loadAdminDashboard(testUser(), "30");
  assert.equal(data.period, 30);
  assert.equal(data.days.length, 30);
  assert.deepEqual(data.days.map((day) => day.day), lastWarsawDays(30).days);
  assert.equal(data.from, lastWarsawDays(30).days[0]);
  assert.deepEqual([data.totals.inputTokens, data.totals.outputTokens, data.totals.tokens, data.totals.calls], [950, 105, 1055, 3]);
  const today = data.days.at(-1);
  assert.deepEqual([today.inputTokens, today.outputTokens, today.tokens, today.calls], [950, 105, 1055, 3]);
  assert.equal(data.totals.costUnpriced, 1, "wiersz bez tokenów nie jest „nieznanym kosztem”");
  assert.ok(Math.abs(data.totals.cost - (900 * 0.075 + 100 * 0.2) / 1e6) < 1e-12);
  assert.ok(data.days.slice(0, 29).every((day) => day.tokens === 0 && day.calls === 0 && day.cost === 0));
});

// Strony panelu wywołane bezpośrednio (tak jak robi to Next.js dla HTML i dla pobrania RSC).
// Wykresy (komponent przeglądarkowy z Recharts) podmieniamy: tu liczy się tylko, czy dane w ogóle powstały.
// Tak samo link i komponenty z "use client": w Next.js oddziela je granica klienta, a w gołym Node
// z warunkiem react-server ich import się nie uda (brak createContext).
function loadPage(file) {
  const stub = (path, exports) => {
    const resolved = require.resolve(path);
    require.cache[resolved] ??= { id: resolved, filename: resolved, loaded: true, children: [], paths: [], exports };
  };
  const component = (name) => Object.assign(() => null, { displayName: name });
  stub("../app/admin/dashboard/charts.tsx", { default: component("DashboardCharts") });
  stub("../app/user-menu.tsx", { default: component("UserMenu") });
  stub("../app/theme-toggle.tsx", { default: component("ThemeToggle") });
  stub("next/link", { __esModule: true, default: component("Link") });
  // next/navigation w wersji serwerowej podmienia bundler Next.js; tu bierzemy prawdziwe redirect() z Next.
  stub("next/navigation", { redirect: require("next/dist/client/components/redirect.js").redirect });
  return require(file).default;
}

const PAGES = [
  ["/admin/dashboard", "../app/admin/dashboard/page.tsx", () => ({ searchParams: Promise.resolve({ okres: "30" }) })],
  ["/admin/users", "../app/admin/users/page.tsx", () => ({})],
  ["/admin/security", "../app/admin/security/page.tsx", () => ({})],
];

test("strony panelu: niezalogowany → logowanie, konto spoza ADMIN_EMAILS → „Brak dostępu”; serwer nie czyta żadnych danych", async (t) => {
  const state = installFetch(t);
  try {
    for (const [path, file, props] of PAGES) {
      const Page = loadPage(file);
      fakeAuthState.pageSignedIn = false;
      await assert.rejects(Page(props()), (error) => String(error?.digest ?? "").includes(`/login?next=${encodeURIComponent(path)}`), path);
      fakeAuthState.pageSignedIn = true;
      const page = await withAdmins("admin@example.com", () => Page(props()));
      assert.match(JSON.stringify(page), /Brak dostępu/, path);
      assert.doesNotMatch(JSON.stringify(page), /jan@example\.com|tokens|api_usage/, path);
    }
    // Jedyny ruch do bazy: wpis „brak dostępu” w security_events przy każdej stronie. Zero odczytów.
    assert.equal(state.auth.calls.length, 0);
    assert.deepEqual(state.rest.map((line) => line.split("?")[0]), Array(3).fill(`POST ${DB}/rest/v1/security_events`));
    assert.deepEqual(state.events.map((event) => event.reason), PAGES.map(([path]) => path));
  } finally {
    fakeAuthState.pageSignedIn = false;
  }
});

test("strona przeglądu dla administratora: ?okres=30 daje 30 dni, nieznany okres wraca do 7", async (t) => {
  installFetch(t);
  const Page = loadPage("../app/admin/dashboard/page.tsx");
  fakeAuthState.pageSignedIn = true;
  try {
    const month = await Page({ searchParams: Promise.resolve({ okres: "30" }) });
    assert.equal(month.props.children.props.data.period, 30);
    assert.equal(month.props.children.props.data.days.length, 30);
    const fallback = await Page({ searchParams: Promise.resolve({ okres: "9999" }) });
    assert.equal(fallback.props.children.props.data.period, 7);
    assert.equal(fallback.props.children.props.data.days.length, 7);
  } finally {
    fakeAuthState.pageSignedIn = false;
  }
});
