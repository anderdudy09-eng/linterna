#!/usr/bin/env node
/**
 * Assistente de configuração da Linterna.
 *
 *   npm run setup    pergunta e grava o .env (segredo, chave do Gemini, banco), validando cada coisa
 *   npm run doctor   só confere o que já está configurado e diz o que falta para publicar
 *
 * Roda no Windows, Mac e Linux. Não envia nada a ninguém além do Google (para validar a chave)
 * e do banco que VOCÊ informou. Nunca imprime um segredo inteiro.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  analyzeDatabaseUrl,
  checkGeminiKey,
  checkGeminiModel,
  explainDbError,
  maskSecret,
  parseEnv,
  productionChecklist,
  upsertEnv,
} from "./setup-lib.mjs";

/** Mantenha igual a DEFAULT_GEMINI_MODEL em src/lib/linterna/ai-gemini.ts. */
const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const CHECK_ONLY = process.argv.includes("--check");
const ENV_PATH = resolve(process.cwd(), ".env");
const tty = Boolean(process.stdout.isTTY);
const paint = (code, text) => (tty ? `\x1b[${code}m${text}\x1b[0m` : text);
const out = {
  ok: (t) => console.log(`${paint(32, "[OK]   ")} ${t}`),
  warn: (t) => console.log(`${paint(33, "[AVISO]")} ${t}`),
  err: (t) => console.log(`${paint(31, "[ERRO] ")} ${t}`),
  info: (t) => console.log(`       ${t}`),
  title: (t) => console.log(`\n${paint(1, t)}`),
};

// ── entrada: terminal interativo ou texto vindo por pipe (para testes) ─────────────────────
// Leitor próprio (modo "raw"): o readline reescreve a linha inteira como um único "*" quando um
// texto mascarado é longo e quebra de linha (como uma URL de banco), e o prompt sumia.
function readLine(prompt, { secret = false } = {}) {
  return new Promise((resolve) => {
    const { stdin, stdout } = process;
    stdout.write(prompt);
    let buf = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const finish = (value) => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
      resolve(value);
    };
    const onData = (chunk) => {
      if (chunk.startsWith("\x1b")) return; // setas e teclas de função
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return finish(buf.trim());
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          stdout.write("\n^C\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") {
          if (buf.length) {
            buf = buf.slice(0, -1);
            stdout.write("\b \b");
          }
          continue;
        }
        if (ch < " ") continue;
        buf += ch;
        stdout.write(secret ? "*" : ch);
      }
    };
    stdin.on("data", onData);
  });
}

async function createAsker() {
  if (process.stdin.isTTY) return { ask: (question, opts) => readLine(question, opts), close: () => {} };
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  const lines = data.split(/\r?\n/);
  return {
    ask: async (question) => {
      const answer = (lines.shift() ?? "").trim();
      console.log(`${question}${answer ? "(informado)" : "(vazio)"}`);
      return answer;
    },
    close: () => {},
  };
}
const yes = (answer, fallback) => (answer ? /^s(im)?$|^y(es)?$/i.test(answer) : fallback);

// ── banco ──────────────────────────────────────────────────────────────────────────────
async function testDatabase(url) {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 12_000 });
  try {
    await pool.query("select 1");
    let encrypted = null;
    try {
      encrypted = (await pool.query("select ssl from pg_stat_ssl where pid = pg_backend_pid()")).rows[0]?.ssl ?? null;
    } catch {
      /* alguns bancos gerenciados não expõem pg_stat_ssl */
    }
    let applied = null;
    try {
      applied = (await pool.query("select name from _migrations order by name")).rows.map((r) => r.name);
    } catch {
      applied = [];
    }
    return { ok: true, encrypted, applied };
  } catch (error) {
    return { ok: false, error };
  } finally {
    await pool.end().catch(() => {});
  }
}

function describeDb(url) {
  const a = analyzeDatabaseUrl(url);
  for (const p of a.problems) out.err(p);
  for (const w of a.warnings) out.warn(w);
  return a;
}

async function checkDatabase(url, { quiet = false } = {}) {
  const a = describeDb(url);
  if (!a.valid || a.problems.length) return { ok: false };
  const r = await testDatabase(url);
  if (!r.ok) {
    out.err(`Não conectou ao banco (${a.host}). ${explainDbError(r.error)}`);
    return { ok: false };
  }
  out.ok(`Conectou ao banco (${a.host})${r.encrypted === true ? ", conexão criptografada" : r.encrypted === false ? ", SEM criptografia" : ""}.`);
  const need = ["0002_linterna_quota.sql", "0003_auth.sql"];
  const missing = need.filter((n) => !r.applied.includes(n));
  if (!quiet && missing.length) out.info(`Tabelas ainda não criadas (${missing.length}). Elas são criadas no build da Vercel ou com: npm run db:migrate`);
  if (quiet && missing.length) out.warn("As tabelas do app ainda não existem neste banco: rode npm run db:migrate (ou faça o deploy, que roda sozinho).");
  if (!missing.length) out.ok("Tabelas do app presentes.");
  return { ok: true, missing };
}

// ── gemini ─────────────────────────────────────────────────────────────────────────────
async function checkGemini(key, model) {
  const r = await checkGeminiKey(key);
  if (r.kind === "ok") out.ok("Chave do Gemini válida.");
  else if (r.kind === "limited") out.warn(r.message);
  else if (r.kind === "network") out.warn(r.message);
  else out.err(r.message);
  if (r.ok) {
    const m = await checkGeminiModel(key, model || DEFAULT_MODEL);
    (m.ok ? out.ok : out.warn)(m.message);
  }
  return r;
}

function readEnvFile() {
  return existsSync(ENV_PATH) ? readFileSync(ENV_PATH, "utf8") : "";
}

function finishFile(text) {
  writeFileSync(ENV_PATH, text, "utf8");
  try {
    chmodSync(ENV_PATH, 0o600);
  } catch {
    /* Windows não usa permissões POSIX */
  }
}

// ── modo diagnóstico ───────────────────────────────────────────────────────────────────
async function doctor() {
  out.title("Diagnóstico da Linterna");
  const [major, minor] = process.versions.node.split(".").map(Number);
  (major > 22 || (major === 22 && minor >= 9) ? out.ok : out.err)(`Node ${process.versions.node} (precisa de 22.9 ou mais).`);
  const file = parseEnv(readEnvFile());
  const env = { ...file, ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(GEMINI|BETTER_AUTH|GOOGLE|DATABASE|VITE_SITE|PGLITE)/.test(k))) };
  if (existsSync(ENV_PATH)) out.ok("Arquivo .env encontrado.");
  else out.warn("Não há arquivo .env. Rode: npm run setup");

  out.title("IA (Google AI Studio)");
  if (env.GEMINI_API_KEY) await checkGemini(env.GEMINI_API_KEY, env.GEMINI_MODEL);
  else out.warn("GEMINI_API_KEY não definida: o IA Studio ficará desligado.");

  out.title("Banco de dados");
  let dbBad = false;
  if (env.DATABASE_URL) dbBad = !(await checkDatabase(env.DATABASE_URL, { quiet: true })).ok;
  else out.info(`Sem DATABASE_URL: usa o banco local${env.PGLITE_DIR ? ` em disco (${env.PGLITE_DIR})` : " em memória (zera ao reiniciar; defina PGLITE_DIR=.data/pglite)"}. Para publicar é OBRIGATÓRIA.`);

  out.title("Checklist para publicar na Vercel");
  const items = productionChecklist(env);
  for (const i of items) out[i.level === "erro" ? "err" : i.level === "aviso" ? "warn" : "ok"](i.text);
  const hasError = dbBad || items.some((i) => i.level === "erro");
  console.log(hasError ? "\nFalta resolver os itens [ERRO] antes de publicar." : "\nTudo certo para publicar.");
  console.log("Para a Vercel, cadastre as variáveis em Settings > Environment Variables (veja GUIA-PASSO-A-PASSO.md).");
  process.exitCode = hasError ? 1 : 0;
}

// ── modo assistente ────────────────────────────────────────────────────────────────────
async function setup() {
  out.title("Assistente de configuração da Linterna");
  console.log("Vou perguntar só o necessário e gravar tudo no arquivo .env (que NÃO vai para o GitHub).");
  const io = await createAsker();
  let text = readEnvFile();
  const current = parseEnv(text);
  const save = (key, value) => {
    text = upsertEnv(text, key, value);
    current[key] = value;
  };

  // 1) segredo do login
  out.title("1/4  Segredo do login (BETTER_AUTH_SECRET)");
  if (current.BETTER_AUTH_SECRET && current.BETTER_AUTH_SECRET.length >= 32) out.ok("Já existe um segredo. Mantido.");
  else {
    save("BETTER_AUTH_SECRET", randomBytes(32).toString("base64"));
    out.ok(`Gerei um segredo aleatório: ${maskSecret(current.BETTER_AUTH_SECRET)}`);
  }
  out.info("Este é para o seu computador. Na Vercel use OUTRO: rode npm run gen:secret e cole lá.");

  // 2) chave do gemini
  out.title("2/4  Chave do Google AI Studio (GEMINI_API_KEY)");
  console.log("Gere em https://aistudio.google.com/apikey (grátis, sem cartão) e cole abaixo. O que você digita aparece como *.");
  let keep = false;
  if (current.GEMINI_API_KEY) {
    out.info(`Já existe uma chave: ${maskSecret(current.GEMINI_API_KEY)}`);
    keep = !yes(await io.ask("Trocar por outra? (s/N) "), false);
    if (keep) await checkGemini(current.GEMINI_API_KEY, current.GEMINI_MODEL);
  }
  if (!keep) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const key = await io.ask("Cole a chave (Enter para pular): ", { secret: true });
      if (!key) {
        out.info("Pulado. O IA Studio ficará desligado até você rodar npm run setup de novo.");
        break;
      }
      if (!/^AIza/.test(key)) out.warn("Chaves do AI Studio costumam começar com AIza. Confira se copiou a certa.");
      const r = await checkGemini(key, current.GEMINI_MODEL);
      if (r.ok) {
        save("GEMINI_API_KEY", key);
        out.ok(`Chave guardada: ${maskSecret(key)}`);
        break;
      }
      if (r.kind === "network" || r.kind === "other") {
        if (yes(await io.ask("Não consegui validar. Guardar mesmo assim? (s/N) "), false)) {
          save("GEMINI_API_KEY", key);
          out.warn("Guardada SEM validar. Rode npm run doctor quando tiver internet.");
        }
        break;
      }
      if (attempt === 3) out.info("Três tentativas. Rode npm run setup de novo quando tiver a chave certa.");
    }
  }

  // 3) banco
  out.title("3/4  Banco de dados (DATABASE_URL)");
  console.log("Para testar no seu computador NÃO precisa: o app usa um banco local. Para publicar, precisa de um Postgres");
  console.log("(recomendado: Neon, grátis; veja o guia). Cole a URL abaixo, ou aperte Enter para usar o banco local.");
  let dbDone = false;
  if (current.DATABASE_URL) {
    out.info(`Já existe uma URL (host ${analyzeDatabaseUrl(current.DATABASE_URL).host || "?"}).`);
    if (!yes(await io.ask("Trocar por outra? (s/N) "), false)) {
      await checkDatabase(current.DATABASE_URL);
      dbDone = true;
    }
  }
  if (!dbDone) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const url = await io.ask("Cole a DATABASE_URL (Enter = banco local): ", { secret: true });
      if (!url) {
        if (!current.PGLITE_DIR) save("PGLITE_DIR", ".data/pglite");
        out.ok("Banco local em disco (.data/pglite): suas contas sobrevivem a reinícios.");
        break;
      }
      const r = await checkDatabase(url);
      if (r.ok) {
        save("DATABASE_URL", url);
        out.warn("Com esta URL no .env, o npm run dev também usa esse banco (não o local).");
        if (r.missing?.length && yes(await io.ask("Criar as tabelas agora? (S/n) "), true)) {
          const run = spawnSync(process.execPath, ["scripts/migrate.mjs"], { env: { ...process.env, DATABASE_URL: url }, encoding: "utf8" });
          if (run.status === 0) out.ok("Tabelas criadas.");
          else out.err(`Não consegui criar as tabelas: ${(run.stdout + run.stderr).trim().split("\n").slice(-2).join(" ")}`);
        }
        break;
      }
      if (attempt < 3 && !yes(await io.ask("Tentar outra URL? (S/n) "), true)) break;
    }
  }

  // 4) google (opcional)
  out.title("4/4  Login com Google (opcional)");
  if (current.GOOGLE_CLIENT_ID && current.GOOGLE_CLIENT_SECRET) out.ok("Já configurado.");
  else if (yes(await io.ask("Configurar o login com Google agora? (s/N) "), false)) {
    const id = await io.ask("GOOGLE_CLIENT_ID: ");
    const secret = await io.ask("GOOGLE_CLIENT_SECRET: ", { secret: true });
    if (id && secret) {
      save("GOOGLE_CLIENT_ID", id);
      save("GOOGLE_CLIENT_SECRET", secret);
      out.ok("Guardado. Lembre de cadastrar o endereço de retorno no Google Cloud (veja o guia).");
    } else out.info("Faltou um dos dois: nada foi guardado.");
  } else out.info("Pulado. O botão do Google só aparece quando isto estiver configurado.");

  io.close();
  finishFile(text);

  out.title("Pronto");
  out.ok(`Arquivo .env gravado em ${ENV_PATH}`);
  const gitignore = existsSync(resolve(process.cwd(), ".gitignore")) ? readFileSync(resolve(process.cwd(), ".gitignore"), "utf8") : "";
  if (!/^\.env$/m.test(gitignore)) out.warn("O .gitignore não protege o .env! Adicione a linha .env antes de enviar ao GitHub.");
  console.log("\nPróximos passos:\n  1) npm run dev      (abra http://localhost:8080)\n  2) npm run doctor   (confere tudo e diz o que falta para publicar)");
}

(CHECK_ONLY ? doctor() : setup()).catch((error) => {
  console.error("Falhou:", error?.message ?? error);
  process.exit(1);
});
