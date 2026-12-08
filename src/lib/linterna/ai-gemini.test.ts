import assert from "node:assert/strict";
import test from "node:test";
import {
  buildGeminiRequest,
  callGemini,
  DEFAULT_GEMINI_MODEL,
  GEMINI_BASE,
  geminiHttpError,
  readGeminiReply,
  resolveModel,
  THINKING_HEADROOM,
} from "./ai-gemini.ts";

const base = { apiKey: "AIza-teste", system: "SYS", user: "USER", maxTokens: 600 };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ok = (text: string, finishReason = "STOP") => ({ candidates: [{ content: { parts: [{ text }] }, finishReason }] });

test("a requisição segue o formato generateContent e a chave vai só no cabeçalho", () => {
  const req = buildGeminiRequest(base);
  assert.equal(req.url, `${GEMINI_BASE}/models/${DEFAULT_GEMINI_MODEL}:generateContent`);
  assert.equal(req.init.headers["x-goog-api-key"], "AIza-teste");
  assert.equal(req.url.includes("AIza"), false);
  assert.equal(req.init.body.includes("AIza"), false);
  const body = JSON.parse(req.init.body);
  assert.deepEqual(body.systemInstruction, { parts: [{ text: "SYS" }] });
  assert.deepEqual(body.contents, [{ role: "user", parts: [{ text: "USER" }] }]);
  assert.equal(body.generationConfig.maxOutputTokens, 600 + THINKING_HEADROOM);
});

test("não envia temperature/topP/topK (ignorados ou recusados nos modelos novos)", () => {
  const body = JSON.parse(buildGeminiRequest(base).init.body);
  for (const key of ["temperature", "topP", "topK", "top_p", "top_k"]) {
    assert.equal(key in body.generationConfig, false, key);
    assert.equal(key in body, false, key);
  }
});

test("o modelo é configurável, mas só aceita um id simples (sem mexer no caminho da URL)", () => {
  assert.equal(resolveModel(" gemini-3.8-flash "), "gemini-3.8-flash");
  assert.equal(resolveModel(undefined), DEFAULT_GEMINI_MODEL);
  assert.equal(resolveModel(""), DEFAULT_GEMINI_MODEL);
  for (const bad of ["../v1/other", "a/b", "m:generate?key=x", "gemini 3", "x".repeat(80)]) {
    assert.equal(resolveModel(bad), DEFAULT_GEMINI_MODEL, bad);
  }
  assert.equal(buildGeminiRequest({ ...base, model: "a/../b" }).url.includes(".."), false);
});

test("junta partes de texto e ignora as de raciocínio", () => {
  const out = readGeminiReply({
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: "pensando", thought: true }, { text: "Olá, " }, { text: "mundo. " }] } }],
  });
  assert.deepEqual(out, { ok: true, text: "Olá, mundo." });
});

test("texto cortado, bloqueado ou vazio nunca é entregue como roteiro", () => {
  assert.equal(readGeminiReply(ok("meio", "MAX_TOKENS")).ok, false);
  assert.equal(readGeminiReply(ok("x", "SAFETY")).ok, false);
  assert.equal(readGeminiReply(ok("x", "PROHIBITED_CONTENT")).ok, false);
  assert.equal(readGeminiReply({ promptFeedback: { blockReason: "SAFETY" }, candidates: [] }).ok, false);
  assert.equal(readGeminiReply({ candidates: [] }).ok, false);
  assert.equal(readGeminiReply(ok("   ")).ok, false);
  assert.equal(readGeminiReply(null).ok, false);
  assert.equal(readGeminiReply("lixo").ok, false);
});

test("erros do Google viram mensagens em português; chave inválida vem como HTTP 400", () => {
  assert.match(geminiHttpError(400, { error: { message: "API key not valid. Please pass a valid API key." } }).error, /configurada/);
  assert.match(geminiHttpError(403).error, /configurada/);
  assert.match(geminiHttpError(404).error, /GEMINI_MODEL/);
  assert.match(geminiHttpError(429).error, /Muitos pedidos/);
  assert.match(geminiHttpError(503).error, /sobrecarregada/);
  assert.match(geminiHttpError(400, { error: { message: "too long" } }).error, /recusou/);
  assert.match(geminiHttpError(418).error, /418/);
  assert.equal(geminiHttpError(429, { error: { status: "RESOURCE_EXHAUSTED" } }).debug, "HTTP 429 RESOURCE_EXHAUSTED");
});

test("callGemini: sucesso, sem a chave na URL nem no corpo", async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return json(200, ok("Roteiro pronto."));
  }) as unknown as typeof fetch;
  const out = await callGemini({ ...base, fetchImpl });
  assert.deepEqual(out, { ok: true, text: "Roteiro pronto." });
  assert.equal(String(seen?.url).includes("AIza"), false);
  assert.equal(String(seen?.init.body).includes("AIza"), false);
});

test("callGemini: não vaza a mensagem do provedor e entrega só o código para o log", async () => {
  const fetchImpl = (async () => json(429, { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded for project 1234567890" } })) as unknown as typeof fetch;
  const out = await callGemini({ ...base, fetchImpl });
  assert.equal(out.ok, false);
  assert.equal(JSON.stringify(out).includes("1234567890"), false);
  assert.equal(!out.ok && out.debug, "HTTP 429 RESOURCE_EXHAUSTED");
});

test("callGemini: chave inválida (400) e falha de rede", async () => {
  const bad = (async () => json(400, { error: { status: "INVALID_ARGUMENT", message: "API key not valid." } })) as unknown as typeof fetch;
  const r = await callGemini({ ...base, fetchImpl: bad });
  assert.equal(!r.ok && /configurada/.test(r.error), true);
  const down = (async () => {
    throw new Error("socket hang up");
  }) as unknown as typeof fetch;
  assert.deepEqual(await callGemini({ ...base, fetchImpl: down }), {
    ok: false,
    error: "A IA demorou demais para responder. Tente de novo.",
    debug: "network",
  });
});
