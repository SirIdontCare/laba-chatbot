// Limity generowania obrazów: najwyżej 2 na odpowiedź czatu i dzienny limit na konto.
// Bez prawdziwej sieci: OpenRouter i baza (user-db.test) są podstawione przez fetch.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
Object.assign(process.env, {
  NODE_ENV: "development", VERCEL: "",
  SESSION_SECRET: "offline-test-secret-32-characters-long",
  OPENROUTER_API_KEY: "fake-key", OPENROUTER_MODEL: "test/chat-model",
});
const { installFakeAuth, TEST_AUTH_COOKIE, USER_DB_URL, TEST_USER } = require("./fake-auth.cjs");
installFakeAuth();
const { POST: agent } = require("../app/api/agent/route.ts");
const { IMAGES_PER_TURN, DEFAULT_IMAGES_PER_DAY, IMAGE_LIMIT_MESSAGES, imagesPerDay } = require("../lib/image-quota.ts");

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aShoAAAAASUVORK5CYII=";
const request = (body) => new Request("http://localhost:3000/api/agent", {
  method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json", cookie: TEST_AUTH_COOKIE },
  body: JSON.stringify(body),
});
const chunks = async (response) => (await response.text()).split("\n").filter((line) => line.startsWith("data: {"))
  .map((line) => JSON.parse(line.slice(6)));
const sse = (chunk) => new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
  headers: { "content-type": "text/event-stream" },
});

// Atrapa: model w pierwszym kroku prosi o `wanted` obrazów naraz, w drugim kończy tekstem.
// `usedToday` = ile prób konto miało już dziś przed tym żądaniem.
function installFetch(t, { wanted, usedToday = 0 }) {
  const state = { imageCalls: 0, inserts: 0, countQueries: [], chatCalls: 0 };
  t.mock.method(global, "fetch", async (input, options = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (options.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (url.startsWith(`${USER_DB_URL}/rest/v1/user_profiles`)) return Response.json([]);
    if (url.startsWith(`${USER_DB_URL}/rest/v1/image_generations`)) {
      if (method === "POST") {
        state.inserts++;
        assert.deepEqual(JSON.parse(options.body), {}, "user_id ustawia baza (auth.uid()), nie kod");
        return Response.json({ id: 100 + state.inserts }, { status: 201 });
      }
      assert.equal(method, "HEAD");
      const query = new URL(url).searchParams;
      state.countQueries.push(Object.fromEntries(query));
      assert.equal(query.get("user_id"), `eq.${TEST_USER.id}`);
      const count = usedToday + state.inserts;
      return new Response(null, { status: 200, headers: { "content-range": `0-${Math.max(count - 1, 0)}/${count}` } });
    }
    if (url === "https://openrouter.ai/api/v1/images") {
      state.imageCalls++;
      return Response.json({ model: "actual/image-v2", data: [{ b64_json: png }] });
    }
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    state.chatCalls++;
    if (state.chatCalls === 1) {
      return sse({ id: "q-1", model: "actual/chat-model", choices: [{ index: 0, finish_reason: "tool_calls", delta: {
        role: "assistant", tool_calls: Array.from({ length: wanted }, (_, index) => ({
          index, id: `image-${index}`, type: "function",
          function: { name: "generujObraz", arguments: JSON.stringify({ prompt: `Kot numer ${index + 1}` }) },
        })),
      } }] });
    }
    return sse({ id: "q-2", model: "actual/chat-model", choices: [{ index: 0, finish_reason: "stop",
      delta: { role: "assistant", content: "Gotowe." } }] });
  });
  return state;
}

const ask = (text) => ({ mode: "chat", messages: [{ id: "quota-user", role: "user", parts: [{ type: "text", text }] }] });

test("obrazy: najwyżej 2 w jednej odpowiedzi; trzeci dostaje komunikat bez płatnego wywołania", async (t) => {
  assert.equal(IMAGES_PER_TURN, 2);
  const state = installFetch(t, { wanted: 3 });
  const response = await agent(request(ask("Wygeneruj trzy obrazy kota")));
  assert.equal(response.status, 200);
  const stream = await chunks(response);
  assert.equal(stream.some((chunk) => chunk.type === "error"), false);
  const outputs = stream.filter((chunk) => chunk.type === "tool-output-available").map((chunk) => chunk.output);
  assert.equal(outputs.length, 3);
  assert.equal(outputs.filter((output) => output.ok).length, 2);
  assert.deepEqual(outputs.filter((output) => !output.ok).map((output) => output.komunikat), [IMAGE_LIMIT_MESSAGES.turn]);
  assert.equal(state.imageCalls, 2, "płatny model obrazu wywołany tylko dwa razy");
  assert.equal(state.inserts, 2, "odrzucona trzecia próba nie zajmuje dziennego limitu");
  assert.equal(state.chatCalls, 2, "odmowa nie przerywa odpowiedzi");
});

test("obrazy: dzienny limit konta blokuje generowanie, zanim zostanie wywołany model obrazu", async (t) => {
  const limit = imagesPerDay();
  assert.equal(limit, DEFAULT_IMAGES_PER_DAY);
  const state = installFetch(t, { wanted: 1, usedToday: limit });
  const stream = await chunks(await agent(request(ask("Narysuj psa"))));
  const output = stream.find((chunk) => chunk.type === "tool-output-available")?.output;
  assert.equal(output.ok, false);
  assert.equal(output.komunikat, IMAGE_LIMIT_MESSAGES.day(limit));
  assert.equal(state.imageCalls, 0);
  // Liczymy tylko dzisiejsze (czas polski) wiersze do własnego włącznie.
  const query = state.countQueries[0];
  assert.match(query.created_at ?? "", /^(gte|lt)\./);
  assert.equal(query.id, "lte.101");
});

test("obrazy: ostatni obraz w dziennym limicie jeszcze przechodzi", async (t) => {
  const state = installFetch(t, { wanted: 1, usedToday: imagesPerDay() - 1 });
  const stream = await chunks(await agent(request(ask("Narysuj psa"))));
  assert.equal(stream.find((chunk) => chunk.type === "tool-output-available")?.output.ok, true);
  assert.equal(state.imageCalls, 1);
});

test("obrazy: błąd bazy przy sprawdzaniu limitu = brak generowania", async (t) => {
  let imageCalls = 0;
  let chatCalls = 0;
  t.mock.method(global, "fetch", async (input, options = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(`${USER_DB_URL}/rest/v1/user_profiles`)) return Response.json([]);
    if (url.startsWith(`${USER_DB_URL}/rest/v1/image_generations`)) return Response.json({ message: "permission denied" }, { status: 403 });
    if (url === "https://openrouter.ai/api/v1/images") { imageCalls++; return Response.json({ data: [{ b64_json: png }] }); }
    chatCalls++;
    return sse(chatCalls === 1
      ? { id: "e-1", choices: [{ index: 0, finish_reason: "tool_calls", delta: { role: "assistant", tool_calls: [{ index: 0, id: "e", type: "function",
          function: { name: "generujObraz", arguments: JSON.stringify({ prompt: "Kot" }) } }] } }] }
      : { id: "e-2", choices: [{ index: 0, finish_reason: "stop", delta: { role: "assistant", content: "Nie wyszło." } }] });
  });
  const stream = await chunks(await agent(request(ask("Narysuj kota"))));
  const output = stream.find((chunk) => chunk.type === "tool-output-available")?.output;
  assert.equal(output.komunikat, IMAGE_LIMIT_MESSAGES.unavailable);
  assert.equal(imageCalls, 0);
});

test("obrazy: IMAGE_DAILY_LIMIT zmienia dzienny limit, a zła wartość wraca do domyślnej", () => {
  const previous = process.env.IMAGE_DAILY_LIMIT;
  try {
    process.env.IMAGE_DAILY_LIMIT = "3";
    assert.equal(imagesPerDay(), 3);
    process.env.IMAGE_DAILY_LIMIT = "abc";
    assert.equal(imagesPerDay(), DEFAULT_IMAGES_PER_DAY);
    process.env.IMAGE_DAILY_LIMIT = "-1";
    assert.equal(imagesPerDay(), DEFAULT_IMAGES_PER_DAY);
  } finally {
    if (previous === undefined) delete process.env.IMAGE_DAILY_LIMIT;
    else process.env.IMAGE_DAILY_LIMIT = previous;
  }
});
