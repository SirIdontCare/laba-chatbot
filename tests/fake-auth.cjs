// Atrapa weryfikacji użytkownika dla testów czatu, narzędzi i bazy wiedzy.
// Podstawia moduł lib/supabase-server.ts, więc te testy nie łączą się z Supabase Auth.
// Prawdziwą weryfikację tokenu (getClaims) sprawdza tests/auth.test.cjs.
// Wywołaj installFakeAuth() po rejestracji ładowania plików .ts i przed require handlerów.
const TEST_USER = Object.freeze({
  id: "11111111-1111-4111-8111-111111111111",
  email: "test@example.com",
  sessionId: "22222222-2222-4222-8222-222222222222",
  account: Object.freeze({ email: "test@example.com", name: null, avatarUrl: null }),
});
const TEST_AUTH_COOKIE = "sb-test-auth-token=valid";
// Baza "zalogowanej osoby" w testach: prawdziwy klient supabase-js z tokenem testowym.
// Zapytania trafiają do globalnego fetch, który testy podstawiają.
const USER_DB_URL = "https://user-db.test";
const USER_DB_TOKEN = "test-user-access-token";
// pageSignedIn: czy strony serwerowe (currentUser) widzą zalogowaną testową osobę.
const state = { stillSignedIn: true, pageSignedIn: false, rateLimit: null, rateLimitCalls: [], usageRecords: [], securityEvents: [] };

function signedIn(request) {
  const cookies = (request.headers.get("cookie") ?? "").split(/;\s*/);
  return cookies.includes(TEST_AUTH_COOKIE);
}

function testUser() {
  const { createClient } = require("@supabase/supabase-js");
  const db = createClient(USER_DB_URL, "sb_publishable_test", { accessToken: async () => USER_DB_TOKEN });
  return { ...TEST_USER, db, stillSignedIn: async () => state.stillSignedIn };
}

// Limit zapytań (lib/rate-limit.ts) w tych testach jest podstawiony: domyślnie przepuszcza,
// a fakeAuthState.rateLimit = { ok: false, ... } wymusza odmowę. Prawdziwy licznik na tabeli
// api_usage sprawdzają tests/security.test.cjs i tests/rate-limit.test.cjs (installFakeAuth({ realRateLimit: true })).
function installFakeRateLimit() {
  const file = require.resolve("../lib/rate-limit.ts");
  require.cache[file] = {
    id: file, filename: file, loaded: true, children: [], paths: [],
    exports: {
      DEFAULT_RATE_LIMIT_PER_HOUR: 50,
      DEFAULT_DAILY_TOKEN_LIMIT: 10000,
      checkRateLimit: async (user, endpoint, model) => {
        state.rateLimitCalls.push({ userId: user.id, endpoint, model });
        return state.rateLimit ?? { ok: true, usageId: state.rateLimitCalls.length };
      },
      recordUsage: async (_user, grant, totals) => { state.usageRecords.push({ usageId: grant.usageId, ...totals }); },
      runMetered: async (_user, _grant, work) => work(),
      rateLimitHeaders: (result) => ({ "Cache-Control": "no-store", ...(result.status === 429 ? { "Retry-After": String(result.retryAfterSeconds) } : {}) }),
    },
  };
}

// Zdarzenia bezpieczeństwa w tych testach trafiają do fakeAuthState.securityEvents zamiast do bazy.
function installFakeSecurityEvents() {
  const file = require.resolve("../lib/security-events.ts");
  const kinds = { input: "odrzucone wejście", document: "odrzucony dokument", output: "zatrzymana odpowiedź",
    hourly: "limit godzinowy", daily: "limit dzienny", access: "brak dostępu",
    blocked: "zablokowane konto", accountBlock: "blokada konta", accountUnblock: "odblokowanie konta" };
  require.cache[file] = {
    id: file, filename: file, loaded: true, children: [], paths: [],
    exports: {
      SECURITY_EVENT_KINDS: kinds, LIMIT_EVENT_INTERVAL_MS: 600000,
      logSecurityEvent: async (user, kind, reason) => { state.securityEvents.push({ userId: user?.id ?? null, kind, reason }); },
    },
  };
}

function installFakeAuth({ realRateLimit = false } = {}) {
  // Testowa osoba jest administratorem bazy wiedzy, chyba że test ustawi ADMIN_EMAILS sam.
  process.env.ADMIN_EMAILS ??= TEST_USER.email;
  if (!realRateLimit) { installFakeRateLimit(); installFakeSecurityEvents(); }
  const file = require.resolve("../lib/supabase-server.ts");
  const user = testUser();
  require.cache[file] = {
    id: file, filename: file, loaded: true, children: [], paths: [],
    exports: {
      requestUser: async (request) => (signedIn(request) ? user : null),
      currentUser: async () => (state.pageSignedIn ? user : null),
      createRouteClient: async () => null,
    },
  };
}

// Atrapa Supabase Auth Admin API (klucz secret): odczyt konta, lista kont i ban (ban_duration).
// Konto, którego nie ma w `accounts`, przy odczycie jest aktywne (testy limitów go nie rejestrują),
// a z { unknown: "missing" } dostaje 404 jak w prawdziwym Supabase.
// handle() zwraca Response dla zapytań /auth/v1/admin/users albo null dla innych adresów.
function fakeAuthAdmin(origin, { unknown = "active" } = {}) {
  const accounts = new Map();
  const calls = [];
  const user = (account) => ({ aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {},
    created_at: "2026-11-01T10:00:00.000Z", last_sign_in_at: null, banned_until: null, ...account });
  return {
    accounts, calls,
    add(account) { accounts.set(account.id, user(account)); return accounts.get(account.id); },
    handle(input, method = "GET", body) {
      const url = new URL(String(input));
      if (url.origin !== origin || !url.pathname.startsWith("/auth/v1/admin/users")) return null;
      calls.push({ method, path: url.pathname, body: body ? JSON.parse(body) : null });
      const id = decodeURIComponent(url.pathname.slice("/auth/v1/admin/users/".length));
      if (method === "GET" && url.pathname === "/auth/v1/admin/users") {
        return Response.json({ users: [...accounts.values()], aud: "authenticated" }, { headers: { "x-total-count": String(accounts.size) } });
      }
      if (method === "GET") {
        if (accounts.has(id)) return Response.json(accounts.get(id));
        if (unknown === "missing") return Response.json({ code: 404, error_code: "user_not_found", msg: "User not found" }, { status: 404 });
        return Response.json(user({ id, email: null }));
      }
      if (method === "PUT") {
        const account = accounts.get(id);
        if (!account) return Response.json({ code: 404, error_code: "user_not_found", msg: "User not found" }, { status: 404 });
        const change = JSON.parse(body);
        if (change.ban_duration === "none") account.banned_until = null;
        else if (/^\d+h$/.test(change.ban_duration ?? "")) account.banned_until = new Date(Date.now() + parseInt(change.ban_duration, 10) * 3_600_000).toISOString();
        return Response.json(account);
      }
      throw new Error(`Nieoczekiwane zapytanie Auth Admin: ${method} ${url}`);
    },
  };
}

module.exports = { fakeAuthAdmin, installFakeAuth, testUser, TEST_USER, TEST_AUTH_COOKIE, USER_DB_URL, USER_DB_TOKEN, fakeAuthState: state };
