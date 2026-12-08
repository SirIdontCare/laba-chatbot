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
const state = { stillSignedIn: true, rateLimit: null, rateLimitCalls: [], usageRecords: [], securityEvents: [] };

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
    hourly: "limit godzinowy", daily: "limit dzienny", access: "brak dostępu" };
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
      currentUser: async () => null,
      createRouteClient: async () => null,
    },
  };
}

module.exports = { installFakeAuth, testUser, TEST_USER, TEST_AUTH_COOKIE, USER_DB_URL, USER_DB_TOKEN, fakeAuthState: state };
