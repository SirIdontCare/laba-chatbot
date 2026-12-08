const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");

// Uruchamiamy prawdziwe handlery TS bez Next.js i bez ładowania plików .env.
require.extensions[".ts"] = (module, filename) => {
  const source = readFileSync(filename, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(outputText, filename);
};

// Fikcyjny projekt Supabase. Sieć zastępuje atrapa serwera Supabase Auth.
const SUPABASE_URL = "https://authtest.supabase.co";
Object.assign(process.env, {
  NODE_ENV: "development",
  NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_offline_test",
  SESSION_SECRET: "offline-test-secret-32-characters-long",
  OPENROUTER_API_KEY: "", OPENROUTER_MODEL: "", SUPABASE_URL: "", SUPABASE_SECRET_KEY: "",
});

const { POST: agent } = require("../app/api/agent/route.ts");
const { POST: dashboard } = require("../app/api/dashboard/route.ts");
const { DELETE: deleteChat } = require("../app/api/history/route.ts");
const { PATCH: profile } = require("../app/api/profile/route.ts");
const { POST: upload, DELETE: deleteDocument } = require("../app/api/upload/route.ts");
const { requestUser } = require("../lib/supabase-server.ts");
const { sameOrigin } = require("../lib/request-origin.ts");
const { updateSession } = require("../lib/supabase-proxy.ts");
const { AUTH_MESSAGES, authErrorMessage, MIN_PASSWORD_LENGTH } = require("../lib/auth-messages.ts");
const { safeNextPath, loginPath } = require("../lib/redirect-target.ts");
const { POST: googleStart } = require("../app/auth/google/route.ts");
const { GET: googleCallback } = require("../app/auth/callback/route.ts");
const { accountFromClaims } = require("../lib/account.ts");
const { loginErrorMessage, oauthHashErrorMessage } = require("../lib/auth-messages.ts");
const { NextRequest } = require("next/server");

const origin = "http://localhost:3000";
const COOKIE_NAME = "sb-authtest-auth-token";
const alice = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "alicja@example.com", sessionId: "s-alicja" };
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const now = () => Math.floor(Date.now() / 1000);
// Tokeny, które atrapa serwera Auth uznaje za ważne (jak po prawdziwym logowaniu).
const issued = new Map();
const revoked = new Set();

function accessToken(user, claims = {}) {
  return [
    b64({ alg: "HS256", typ: "JWT" }),
    b64({ sub: user.id, email: user.email, role: "authenticated", aud: "authenticated",
      session_id: user.sessionId, iat: now(), exp: now() + 3600, iss: `${SUPABASE_URL}/auth/v1`, ...claims }),
    Buffer.from(`podpis-${Math.random()}`).toString("base64url"),
  ].join(".");
}

function sessionCookie(token, user, expiresAt = now() + 3600) {
  const session = {
    access_token: token, token_type: "bearer", expires_in: 3600, expires_at: expiresAt, refresh_token: "refresh-test",
    user: { id: user.id, aud: "authenticated", role: "authenticated", email: user.email, app_metadata: {}, user_metadata: {} },
  };
  return `${COOKIE_NAME}=base64-${b64(session)}`;
}

function signIn(user) {
  const token = accessToken(user);
  issued.set(token, user);
  return { token, cookie: sessionCookie(token, user) };
}

// Konto Google w atrapie. Pola user_metadata jak w danych Supabase dla Google (dane testowe).
const GOOGLE_CODE = "kod-od-google";
const googleUser = { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", email: "gosia@example.com", sessionId: "s-google" };
const GOOGLE_METADATA = { iss: "https://accounts.google.com", sub: "1234567890", name: "Gosia Testowa", full_name: "Gosia Testowa",
  email: "gosia@example.com", email_verified: true, picture: "https://lh3.googleusercontent.com/a/test-photo",
  avatar_url: "https://lh3.googleusercontent.com/a/test-photo", provider_id: "1234567890", phone_verified: false };
const pkceRequests = [];

// Atrapa Supabase Auth: /user potwierdza tylko wydane i nieunieważnione tokeny.
function authServer(t) {
  const calls = [];
  t.mock.method(global, "fetch", async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    if (url === `${SUPABASE_URL}/auth/v1/user`) {
      const token = new Headers(init.headers).get("authorization")?.replace(/^Bearer /, "");
      const user = issued.get(token);
      if (!user || revoked.has(token)) {
        return Response.json({ code: 403, error_code: "bad_jwt", msg: "invalid JWT" }, { status: 403 });
      }
      return Response.json({ id: user.id, aud: "authenticated", role: "authenticated", email: user.email,
        app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" });
    }
    if (url === `${SUPABASE_URL}/auth/v1/token?grant_type=pkce`) {
      // Wymiana kodu od Google: tylko znany kod i niepusty weryfikator PKCE dają sesję.
      const body = JSON.parse(init.body);
      pkceRequests.push(body);
      if (body.auth_code !== GOOGLE_CODE || !body.code_verifier) {
        return Response.json({ code: 400, error_code: "bad_code_verifier", msg: "invalid flow state" }, { status: 400 });
      }
      const token = accessToken(googleUser, { user_metadata: GOOGLE_METADATA });
      issued.set(token, googleUser);
      return Response.json({ access_token: token, token_type: "bearer", expires_in: 3600, expires_at: now() + 3600,
        refresh_token: "google-refresh", user: { id: googleUser.id, aud: "authenticated", role: "authenticated",
          email: googleUser.email, app_metadata: { provider: "google" }, user_metadata: GOOGLE_METADATA } });
    }
    if (url.startsWith(`${SUPABASE_URL}/auth/v1/token`)) {
      return Response.json({ code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" }, { status: 400 });
    }
    throw new Error(`Sieć zablokowana w testach: ${url}`);
  });
  return calls;
}

const chatBody = { mode: "chat", messages: [{ id: "test", role: "user", parts: [{ type: "text", text: "Test" }] }] };
const request = (method, path, body, cookie = "", source = origin) => new Request(origin + path, {
  method, headers: { origin: source, "content-type": "application/json", ...(cookie ? { cookie } : {}) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const endpoints = [
  ["POST /api/agent", (cookie, source) => agent(request("POST", "/api/agent", chatBody, cookie, source))],
  ["POST /api/dashboard", (cookie, source) => dashboard(request("POST", "/api/dashboard", { city: "Kraków", date: "2026-12-01" }, cookie, source))],
  ["DELETE /api/history", (cookie, source) => deleteChat(request("DELETE", "/api/history?chat=3f2504e0-4f89-41d3-9a0c-0305e82c3301", undefined, cookie, source))],
  ["PATCH /api/profile", (cookie, source) => profile(request("PATCH", "/api/profile", { action: "clear" }, cookie, source))],
  ["POST /api/upload", (cookie, source) => upload(request("POST", "/api/upload", { title: "Cennik", content: "Treść" }, cookie, source))],
  ["DELETE /api/upload", (cookie, source) => deleteDocument(request("DELETE", "/api/upload?document=1", undefined, cookie, source))],
];

async function unauthorizedMessage(response) {
  const text = await response.text();
  return text.startsWith("{") ? JSON.parse(text).error : text;
}

test("bez ciasteczek każdy endpoint zwraca 401, zanim dotknie sieci, bazy albo modelu", async (t) => {
  const calls = authServer(t);
  for (const [name, call] of endpoints) {
    const response = await call("");
    assert.equal(response.status, 401, name);
    assert.equal(await unauthorizedMessage(response), AUTH_MESSAGES.unauthorized, name);
  }
  assert.deepEqual(calls, []);
});

test("sfałszowany, nieznany lub uszkodzony token: 401 po weryfikacji, nie po samym ciasteczku", async (t) => {
  const calls = authServer(t);
  const forged = sessionCookie(accessToken(alice), alice); // poprawny wygląd, ale nie wydany przez Auth
  const { token } = signIn(alice);
  const [header, , signature] = token.split(".");
  const swapped = [header, b64({ sub: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", email: "ktos@example.com",
    role: "authenticated", exp: now() + 3600 }), signature].join(".");
  for (const cookie of [forged, sessionCookie(swapped, alice), `${COOKIE_NAME}=base64-zepsute`, `${COOKIE_NAME}=nie-json`]) {
    for (const [name, call] of endpoints) assert.equal((await call(cookie)).status, 401, name);
  }
  // Sfałszowane tokeny zostały sprawdzone w Supabase Auth; nic więcej nie poszło do sieci.
  assert.ok(calls.length > 0);
  assert.ok(calls.every((url) => url === `${SUPABASE_URL}/auth/v1/user`));
});

test("wygasła sesja bez możliwości odświeżenia: 401", async (t) => {
  authServer(t);
  const token = accessToken(alice, { exp: now() - 60 });
  issued.set(token, alice);
  const cookie = sessionCookie(token, alice, now() - 60);
  for (const [name, call] of endpoints) assert.equal((await call(cookie)).status, 401, name);
});

test("poprawna sesja: tożsamość pochodzi ze zweryfikowanego tokenu i można ją sprawdzić ponownie", async (t) => {
  authServer(t);
  const { token, cookie } = signIn(alice);
  const user = await requestUser(request("POST", "/api/agent", chatBody, cookie));
  assert.equal(user.id, alice.id);
  assert.equal(user.email, alice.email);
  assert.equal(user.sessionId, alice.sessionId);
  assert.equal(await user.stillSignedIn(), true);
  revoked.add(token); // np. wylogowanie w innej karcie
  assert.equal(await user.stillSignedIn(), false);
  assert.equal(await requestUser(request("POST", "/api/agent", chatBody, cookie)), null);
});

test("identyfikator z adresu, nagłówka albo treści nie loguje", async (t) => {
  const calls = authServer(t);
  const spoofed = new Request(`${origin}/api/agent?user=${alice.id}&user_id=${alice.id}`, {
    method: "POST", headers: { origin, "x-user-id": alice.id, authorization: `Bearer ${alice.id}` },
    body: JSON.stringify({ ...chatBody, userId: alice.id }),
  });
  assert.equal(await requestUser(spoofed), null);
  assert.equal((await agent(spoofed)).status, 401);
  assert.deepEqual(calls, []);
});

test("zalogowany przechodzi bramkę, ale żądanie z obcej strony dostaje 403", async (t) => {
  authServer(t);
  const { cookie } = signIn(alice);
  for (const [name, call] of endpoints) {
    assert.equal((await call(cookie, "https://other.test")).status, 403, name);
  }
});

test("brak konfiguracji Supabase blokuje dostęp (401)", async (t) => {
  const calls = authServer(t);
  const { cookie } = signIn(alice);
  const saved = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "";
  try {
    for (const [name, call] of endpoints) assert.equal((await call(cookie)).status, 401, name);
  } finally {
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = saved;
  }
  assert.deepEqual(calls, []);
});

test("proxy: niezalogowany trafia na /login z adresem powrotu, API i logowanie przechodzą dalej", async (t) => {
  authServer(t);
  const { cookie } = signIn(alice);
  const visit = (path, withCookie = "") => updateSession(new NextRequest(origin + path, { headers: withCookie ? { cookie: withCookie } : {} }));
  const chatPath = "/?chat=3f2504e0-4f89-41d3-9a0c-0305e82c3301";
  for (const [path, next] of [["/history", "/history"], ["/profile", "/profile"], ["/upload", "/upload"],
    ["/dashboard", "/dashboard"], ["/misje", "/misje"], ["/briefings", "/briefings"], ["/email-triage", "/email-triage"],
    ["/admin/security", "/admin/security"], [chatPath, chatPath]]) {
    const response = await visit(path);
    assert.equal(response.status, 307, path);
    const location = new URL(response.headers.get("location"));
    assert.equal(location.pathname, "/login", path);
    assert.equal(location.searchParams.get("next"), next, path);
  }
  // Sam adres / to strona powitalna: proxy przepuszcza, a app/page.tsx pokazuje ją tylko niezalogowanym.
  // /rolka to publiczna plansza bez danych; adresy tylko podobne do niej nadal wymagają logowania.
  // Manifest, obraz podglądu linku i ikona Apple: stałe pliki bez danych, pobierane bez ciasteczek.
  for (const path of ["/", "/?new=1", "/login", "/auth/confirm", "/api/agent", "/rolka",
    "/manifest.webmanifest", "/opengraph-image", "/apple-icon"]) {
    assert.equal((await visit(path)).headers.get("x-middleware-next"), "1", path);
  }
  for (const path of ["/rolka/x", "/rolkaa", "/opengraph-image/x", "/apple-icon-x", "/manifest.webmanifest/x"]) {
    const response = await visit(path);
    assert.equal(response.status, 307, path);
    assert.equal(new URL(response.headers.get("location")).pathname, "/login", path);
  }
  assert.equal((await visit("/history", cookie)).headers.get("x-middleware-next"), "1");
  // Zalogowany na /login wraca pod zapamiętany adres, ale nigdy na obcą stronę.
  for (const [path, expected] of [["/login", "/"], ["/login?next=%2Fupload", "/upload"], [`/login?next=${encodeURIComponent(chatPath)}`, chatPath],
    ["/login?next=%2F%2Fevil.example", "/"], ["/login?next=https%3A%2F%2Fevil.example", "/"], ["/login?next=%2F%5Cevil.example", "/"]]) {
    const response = await visit(path, cookie);
    assert.equal(response.status, 307, path);
    const location = new URL(response.headers.get("location"));
    assert.equal(location.origin, origin, path);
    assert.equal(location.pathname + location.search, expected, path);
  }
});

test("adres powrotu: tylko ścieżki wewnątrz aplikacji", () => {
  for (const [value, expected] of [["/upload", "/upload"], ["/?chat=abc", "/?chat=abc"], ["/history#top", "/history#top"],
    ["/profile?x=1&y=2", "/profile?x=1&y=2"], ["/%2F%2Fevil.example", "/%2F%2Fevil.example"]]) {
    assert.equal(safeNextPath(value), expected, value);
  }
  for (const value of ["//evil.example", "/\\evil.example", "/\t/evil.example", "https://evil.example/upload", "http:/evil.example",
    "javascript:alert(1)", "upload", "", " /upload", "/login", "/login?next=/upload", "/auth/confirm", "/api/agent", "/_next/static/x.js",
    "/" + "a".repeat(2100), null, undefined, ["/upload"], 42]) {
    assert.equal(safeNextPath(value), null, String(value));
  }
  assert.equal(loginPath("/upload"), "/login?next=%2Fupload");
  assert.equal(loginPath("/?chat=abc"), "/login?next=%2F%3Fchat%3Dabc");
  assert.equal(loginPath("/"), "/login");
  assert.equal(loginPath("//evil.example"), "/login");
});

test("sprawdzanie źródła: NextRequest normalizuje 127.0.0.1, liczy się prawdziwy Host", () => {
  const local = new NextRequest("http://127.0.0.1:3000/api/agent", {
    method: "POST", headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" },
  });
  assert.equal(new URL(local.url).hostname, "localhost");
  assert.equal(sameOrigin(local), true);
  assert.equal(sameOrigin(new NextRequest(`${origin}/api/agent`, { method: "POST", headers: { host: "localhost:3000", origin } })), true);
  for (const source of ["https://other.test", "http://127.0.0.1:3001", "http://localhost:3000", "null", ""]) {
    const foreign = new NextRequest("http://127.0.0.1:3000/api/agent", {
      method: "POST", headers: { host: "127.0.0.1:3000", origin: source, "x-forwarded-host": "other.test" },
    });
    assert.equal(sameOrigin(foreign), false, source);
  }
});

test("błędy logowania i rejestracji po polsku", () => {
  assert.equal(authErrorMessage({ code: "invalid_credentials", status: 400 }), "Nieprawidłowy e-mail lub hasło.");
  assert.equal(authErrorMessage({ message: "Invalid login credentials", status: 400 }), AUTH_MESSAGES.invalidCredentials);
  for (const code of ["user_already_exists", "email_exists"]) {
    assert.equal(authErrorMessage({ code, status: 422 }), "Konto z tym adresem e-mail już istnieje. Zaloguj się.");
  }
  assert.equal(authErrorMessage({ code: "weak_password", status: 422 }), AUTH_MESSAGES.weakPassword);
  assert.equal(MIN_PASSWORD_LENGTH, 8);
  assert.match(AUTH_MESSAGES.passwordTooShort, /za krótkie.*8 znaków/);
  assert.equal(authErrorMessage({ code: "email_not_confirmed" }), AUTH_MESSAGES.emailNotConfirmed);
  assert.equal(authErrorMessage({ code: "over_request_rate_limit", status: 429 }), AUTH_MESSAGES.rateLimited);
  assert.equal(authErrorMessage({ name: "AuthRetryableFetchError", status: 0 }), AUTH_MESSAGES.network);
  assert.equal(authErrorMessage({ code: "cos_nowego", message: "Something else" }), AUTH_MESSAGES.unknown);
});

// ---- Logowanie przez Google (PKCE po stronie serwera) ----
const startGoogle = (next, { host = "localhost:3000", source = `http://${host}` } = {}) => googleStart(new NextRequest(`http://${host}/auth/google`, {
  method: "POST", headers: { origin: source, host, "content-type": "application/x-www-form-urlencoded" },
  body: next === undefined ? "" : `next=${encodeURIComponent(next)}`,
}));
const callback = (query, cookie = "", host = "localhost:3000") => googleCallback(new NextRequest(`http://${host}/auth/callback?${query}`, {
  headers: { host, ...(cookie ? { cookie } : {}) },
}));
const cookiePairs = (response) => response.headers.getSetCookie().map((line) => line.split(";")[0]);

test("Google: start buduje adres powrotu z bieżącego adresu i zapisuje weryfikator PKCE", async (t) => {
  const calls = authServer(t);
  const response = await startGoogle("/upload");
  assert.equal(response.status, 303);
  const location = new URL(response.headers.get("location"));
  assert.equal(location.origin + location.pathname, `${SUPABASE_URL}/auth/v1/authorize`);
  assert.equal(location.searchParams.get("provider"), "google");
  assert.equal(location.searchParams.get("redirect_to"), "http://localhost:3000/auth/callback?next=%2Fupload");
  assert.ok(location.searchParams.get("code_challenge"));
  assert.equal(location.searchParams.get("code_challenge_method"), "s256");
  assert.ok(cookiePairs(response).some((pair) => pair.startsWith(`${COOKIE_NAME}-code-verifier=`)));
  assert.deepEqual(calls, [], "start nie potrzebuje sieci");
  // Inny adres aplikacji (np. 127.0.0.1 albo domena produkcyjna) → ten sam adres w powrocie.
  const local = new URL((await startGoogle("/history", { host: "127.0.0.1:3000" })).headers.get("location"));
  assert.equal(local.searchParams.get("redirect_to"), "http://127.0.0.1:3000/auth/callback?next=%2Fhistory");
  // Adres powrotu tylko wewnątrz aplikacji.
  for (const next of ["//evil.example", "https://evil.example/x", "/api/agent", undefined]) {
    const redirect = new URL((await startGoogle(next)).headers.get("location")).searchParams.get("redirect_to");
    assert.equal(redirect, "http://localhost:3000/auth/callback", String(next));
  }
  // Żądanie z obcej strony nie startuje logowania.
  assert.equal((await startGoogle("/upload", { source: "https://evil.example" })).status, 403);
});

test("Google: /auth/callback wymienia kod na sesję i wraca pod zapamiętany adres", async (t) => {
  authServer(t);
  const start = await startGoogle("/upload");
  const verifier = cookiePairs(start).find((pair) => pair.startsWith(`${COOKIE_NAME}-code-verifier=`));
  pkceRequests.length = 0;
  const response = await callback(`code=${GOOGLE_CODE}&next=%2Fupload`, verifier);
  assert.equal(response.status, 307);
  assert.equal(response.headers.get("location"), "http://localhost:3000/upload");
  assert.equal(pkceRequests.length, 1);
  assert.equal(pkceRequests[0].auth_code, GOOGLE_CODE);
  assert.ok(pkceRequests[0].code_verifier.length >= 43);
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  const session = cookiePairs(response).find((pair) => pair.startsWith(`${COOKIE_NAME}=`));
  assert.ok(session, "sesja w ciasteczku");
  // Nowa sesja przechodzi weryfikację serwera; nagłówek dostaje imię i avatar z konta Google.
  const user = await requestUser(request("POST", "/api/agent", chatBody, session));
  assert.equal(user.id, googleUser.id);
  assert.deepEqual(user.account, { email: "gosia@example.com", name: "Gosia Testowa",
    avatarUrl: "https://lh3.googleusercontent.com/a/test-photo" });
  // Niebezpieczny adres powrotu → czat.
  const unsafe = await callback(`code=${GOOGLE_CODE}&next=%2F%2Fevil.example`, verifier);
  assert.equal(unsafe.headers.get("location"), "http://localhost:3000/");
});

test("Google: anulowanie i błędy wracają na /login z komunikatem, bez sesji", async (t) => {
  authServer(t);
  const target = async (query, cookie) => {
    const response = await callback(query, cookie);
    assert.equal(response.status, 307);
    assert.ok(!cookiePairs(response).some((pair) => pair.startsWith(`${COOKIE_NAME}=base64-`)), "bez sesji");
    const location = new URL(response.headers.get("location"));
    return `${location.pathname}?${location.searchParams}`;
  };
  assert.equal(await target("error=access_denied&error_description=User+cancelled&next=%2Fupload"), "/login?next=%2Fupload&error=google_cancelled");
  assert.equal(await target("next=%2Fupload"), "/login?next=%2Fupload&error=google");
  assert.equal(await target("error=server_error"), "/login?error=google");
  // Zły kod albo brak weryfikatora (np. logowanie rozpoczęte w innej przeglądarce).
  const verifier = cookiePairs(await startGoogle("/upload")).find((pair) => pair.startsWith(`${COOKIE_NAME}-code-verifier=`));
  assert.equal(await target("code=zly-kod", verifier), "/login?error=google");
  assert.equal(await target(`code=${GOOGLE_CODE}`), "/login?error=google");
  // Komunikaty po polsku, także gdy błąd przychodzi w części adresu po „#”.
  assert.equal(loginErrorMessage("google_cancelled"), "Logowanie przez Google zostało anulowane. Możesz spróbować ponownie.");
  assert.match(loginErrorMessage("google"), /Nie udało się zalogować przez Google/);
  assert.equal(loginErrorMessage("cokolwiek"), "");
  assert.equal(oauthHashErrorMessage("#error=access_denied&error_code=403&error_description=x"), loginErrorMessage("google_cancelled"));
  assert.equal(oauthHashErrorMessage("#error=server_error&error_code=500"), loginErrorMessage("google"));
  assert.equal(oauthHashErrorMessage(""), "");
});

test("nagłówek: imię i avatar tylko z bezpiecznych pól", () => {
  assert.deepEqual(accountFromClaims("a@example.com", { full_name: "Ala", avatar_url: "https://lh3.googleusercontent.com/a/x" }),
    { email: "a@example.com", name: "Ala", avatarUrl: "https://lh3.googleusercontent.com/a/x" });
  assert.deepEqual(accountFromClaims("a@example.com", { name: "Ala", picture: "https://example.com/p.png" }),
    { email: "a@example.com", name: "Ala", avatarUrl: "https://example.com/p.png" });
  for (const avatar of ["http://example.com/p.png", "javascript:alert(1)", "data:image/png;base64,AAAA", "nie-adres"]) {
    assert.equal(accountFromClaims(null, { avatar_url: avatar }).avatarUrl, null, avatar);
  }
  assert.deepEqual(accountFromClaims("e@example.com", undefined), { email: "e@example.com", name: null, avatarUrl: null });
  assert.equal(accountFromClaims(null, { full_name: "x".repeat(300) }).name.length, 100);
});
