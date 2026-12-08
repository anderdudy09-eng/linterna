import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeDatabaseUrl, checkGeminiKey, checkGeminiModel, explainDbError, maskSecret, parseEnv, productionChecklist, upsertEnv } from "./setup-lib.mjs";

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("parseEnv: comentários, aspas e valores com =", () => {
  const env = parseEnv('# c\nA=1\n\nB="dois"\nC=\'tres\'\r\nD=postgres://u:p@h/db?x=y\n  E = 5 \nsemigual\n');
  assert.deepEqual(env, { A: "1", B: "dois", C: "tres", D: "postgres://u:p@h/db?x=y", E: "5" });
});

test("upsertEnv: troca no lugar, acrescenta e preserva comentários", () => {
  let t = "# topo\nA=1\n# meio\nB=2\n";
  t = upsertEnv(t, "B", "novo");
  t = upsertEnv(t, "C", "3");
  assert.equal(t, "# topo\nA=1\n# meio\nB=novo\nC=3\n");
  assert.equal(upsertEnv("", "X", "1"), "X=1\n");
  assert.equal(upsertEnv("A=1\r\n", "B", "2"), "A=1\r\nB=2\r\n");
  assert.equal(parseEnv(upsertEnv("GEMINI_API_KEY=\n", "GEMINI_API_KEY", "abc")).GEMINI_API_KEY, "abc");
});

test("maskSecret nunca mostra o segredo inteiro", () => {
  const key = "AIzaSyD-1234567890abcdefghijklmnopqrstu";
  const m = maskSecret(key);
  assert.equal(m.includes(key), false);
  assert.match(m, /^AIza….* \(\d+ caracteres\)$/);
  assert.equal(maskSecret(""), "(vazio)");
  assert.equal(maskSecret("curta").includes("curta"), false);
});

test("checkGeminiKey: válida, inválida (HTTP 400), recusada, sem cota, rede", async () => {
  const mk = (res) => async () => res;
  assert.deepEqual(await checkGeminiKey("k", mk(json(200, { models: [] }))), { ok: true, kind: "ok", message: "Chave válida." });
  const bad = await checkGeminiKey("k", mk(json(400, { error: { message: "API key not valid. Please pass a valid API key." } })));
  assert.equal(bad.kind, "invalid");
  assert.equal((await checkGeminiKey("k", mk(json(403, {})))).kind, "invalid");
  const limited = await checkGeminiKey("k", mk(json(429, {})));
  assert.equal(limited.ok, true);
  assert.equal(limited.kind, "limited");
  const down = await checkGeminiKey("k", async () => { throw new Error("x"); });
  assert.equal(down.kind, "network");
  assert.equal((await checkGeminiKey("", mk(json(200, {})))).kind, "invalid");
  assert.equal((await checkGeminiKey("k", mk(json(500, {})))).kind, "other");
});

test("checkGeminiKey envia a chave só no cabeçalho", async () => {
  let seen;
  await checkGeminiKey("AIza-segredo", async (url, init) => { seen = { url, init }; return json(200, {}); });
  assert.equal(seen.url.includes("AIza-segredo"), false);
  assert.equal(seen.init.headers["x-goog-api-key"], "AIza-segredo");
});

test("checkGeminiModel: existe, não existe, nome inválido", async () => {
  assert.equal((await checkGeminiModel("k", "gemini-3.5-flash-lite", async () => json(200, {}))).ok, true);
  assert.match((await checkGeminiModel("k", "gemini-x", async () => json(404, {}))).message, /não existe/);
  assert.equal((await checkGeminiModel("k", "../x", async () => json(200, {}))).ok, false);
});

test("analyzeDatabaseUrl: Neon bom e Supabase direto", () => {
  const neon = analyzeDatabaseUrl("postgresql://u:p@ep-cool-123-pooler.sa-east-1.aws.neon.tech/db?sslmode=require");
  assert.equal(neon.provider, "neon");
  assert.deepEqual(neon.problems, []);
  assert.deepEqual(neon.warnings, []);
  const direct = analyzeDatabaseUrl("postgresql://postgres:p@db.abcdefghij.supabase.co:5432/postgres?sslmode=require");
  assert.equal(direct.provider, "supabase");
  assert.match(direct.problems.join(" "), /DIRETA/);
  const pooler = analyzeDatabaseUrl("postgresql://postgres.abc:p@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=no-verify");
  assert.deepEqual(pooler.problems, []);
  assert.match(pooler.warnings.join(" "), /no-verify/);
});

test("analyzeDatabaseUrl: erros comuns", () => {
  assert.equal(analyzeDatabaseUrl("isso não é url").valid, false);
  assert.equal(analyzeDatabaseUrl("https://x.com").valid, false);
  assert.match(analyzeDatabaseUrl("postgresql://postgres:[YOUR-PASSWORD]@h.example.com/db").problems.join(" "), /YOUR-PASSWORD/);
  assert.match(analyzeDatabaseUrl("postgresql://u:p@host/db").warnings.join(" "), /NÃO é criptografada/);
  assert.match(analyzeDatabaseUrl("postgresql://u:p@ep-x.neon.tech/db?sslmode=require").warnings.join(" "), /Pooled/);
});

test("explainDbError traduz os erros mais comuns", () => {
  assert.match(explainDbError({ message: "self-signed certificate in certificate chain" }), /no-verify/);
  assert.match(explainDbError({ code: "28P01", message: "x" }), /senha/);
  assert.match(explainDbError({ code: "ENOTFOUND", message: "x" }), /endereço/);
  assert.match(explainDbError({ code: "ENETUNREACH", message: "x" }), /pooler/);
  assert.match(explainDbError({ code: "ETIMEDOUT", message: "x" }), /pausado/);
  assert.match(explainDbError(new Error("???")), /Confira a URL/);
});

test("productionChecklist", () => {
  const empty = productionChecklist({});
  assert.equal(empty.filter((i) => i.level === "erro").length, 3);
  const good = productionChecklist({ DATABASE_URL: "x", BETTER_AUTH_SECRET: "a".repeat(44), GEMINI_API_KEY: "k", BETTER_AUTH_URL: "https://app.vercel.app", VITE_SITE_URL: "https://app.vercel.app" });
  assert.equal(good.filter((i) => i.level !== "ok").length, 0);
  assert.ok(productionChecklist({ BETTER_AUTH_SECRET: "curto" }).some((i) => /curto demais/.test(i.text)));
  assert.ok(productionChecklist({ BETTER_AUTH_URL: "https://x.com/" }).some((i) => /barra/.test(i.text)));
  assert.ok(productionChecklist({ BETTER_AUTH_URL: "http://x.com" }).some((i) => /https/.test(i.text)));
  assert.ok(productionChecklist({ GOOGLE_CLIENT_ID: "a" }).some((i) => /juntos/.test(i.text)));
});
