/**
 * Lógica pura do assistente de configuração (`npm run setup` / `npm run doctor`).
 * Sem rede nem disco: o `fetch` é injetado, para testar sem chave e sem internet.
 */

/** Lê um .env: KEY=valor, ignora comentários e linhas vazias, tira aspas simples/duplas. */
export function parseEnv(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

/** Troca (ou acrescenta) uma variável preservando comentários e a ordem do resto do arquivo. */
export function upsertEnv(text, key, value) {
  const eol = String(text).includes("\r\n") ? "\r\n" : "\n";
  const lines = String(text).length ? String(text).split(/\r?\n/) : [];
  const re = new RegExp(`^\\s*${key}\\s*=`);
  const at = lines.findIndex((l) => re.test(l));
  const entry = `${key}=${value}`;
  if (at >= 0) lines[at] = entry;
  else {
    while (lines.length && lines[lines.length - 1] === "") lines.pop();
    lines.push(entry);
  }
  return lines.join(eol) + eol;
}

/** Mostra só o começo e o fim: nunca imprima um segredo inteiro no terminal. */
export function maskSecret(value) {
  const v = String(value ?? "");
  if (!v) return "(vazio)";
  if (v.length <= 10) return `${"*".repeat(v.length)} (${v.length} caracteres)`;
  return `${v.slice(0, 4)}…${v.slice(-2)} (${v.length} caracteres)`;
}

export const GEMINI_MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models";

/**
 * Confere a chave com uma chamada que NÃO gera texto nem gasta cota de geração (lista modelos).
 * kind: ok | limited (chave válida, mas sem cota agora) | invalid | network | other
 */
export async function checkGeminiKey(apiKey, fetchImpl = fetch) {
  if (!apiKey || !apiKey.trim()) return { ok: false, kind: "invalid", message: "Chave vazia." };
  let res;
  try {
    res = await fetchImpl(`${GEMINI_MODELS_URL}?pageSize=1`, {
      headers: { "x-goog-api-key": apiKey.trim() },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { ok: false, kind: "network", message: "Não consegui falar com o Google (sem internet, firewall ou proxy?)." };
  }
  if (res.ok) return { ok: true, kind: "ok", message: "Chave válida." };
  const body = await res.json().catch(() => null);
  const detail = String(body?.error?.message ?? "");
  // O Google responde HTTP 400 (não 401) para chave inválida.
  if (res.status === 400 && /api key/i.test(detail)) return { ok: false, kind: "invalid", message: "O Google diz que esta chave não é válida. Confira se copiou inteira." };
  if (res.status === 401 || res.status === 403) {
    return { ok: false, kind: "invalid", message: "O Google recusou a chave (apagada, restrita a outro uso ou sem permissão)." };
  }
  if (res.status === 429) return { ok: true, kind: "limited", message: "Chave válida, mas sem cota no momento (limite do plano gratuito)." };
  return { ok: false, kind: "other", message: `O Google respondeu com erro ${res.status}.` };
}

/** Confere se o modelo escolhido existe para esta chave. */
export async function checkGeminiModel(apiKey, model, fetchImpl = fetch) {
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(model)) return { ok: false, message: `Nome de modelo inválido: ${model}` };
  try {
    const res = await fetchImpl(`${GEMINI_MODELS_URL}/${model}`, { headers: { "x-goog-api-key": apiKey }, signal: AbortSignal.timeout(15_000) });
    if (res.ok) return { ok: true, message: `Modelo ${model} disponível.` };
    if (res.status === 404) return { ok: false, message: `O modelo ${model} não existe para esta chave. Veja a lista em aistudio.google.com.` };
    return { ok: false, message: `Não consegui confirmar o modelo (erro ${res.status}).` };
  } catch {
    return { ok: false, message: "Não consegui confirmar o modelo (sem internet?)." };
  }
}

/** Lê a URL do Postgres e aponta os erros mais comuns antes mesmo de conectar. */
export function analyzeDatabaseUrl(raw) {
  const result = { valid: false, provider: "outro", host: "", sslmode: null, problems: [], warnings: [] };
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    result.problems.push("Isto não parece uma URL. Ela começa com postgresql:// e é copiada do painel do banco.");
    return result;
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) {
    result.problems.push("A URL precisa começar com postgresql:// ou postgres://.");
    return result;
  }
  result.valid = true;
  result.host = url.hostname;
  result.sslmode = url.searchParams.get("sslmode");
  if (/\.neon\.tech$/.test(url.hostname)) result.provider = "neon";
  if (/supabase\.(co|com)$/.test(url.hostname)) result.provider = "supabase";
  if (/^\[?YOUR-PASSWORD\]?$/i.test(decodeURIComponent(url.password)) || /\[YOUR-PASSWORD\]|\[PASSWORD\]/i.test(String(raw))) {
    result.problems.push("A URL ainda tem o marcador [YOUR-PASSWORD]. Troque pela senha do banco.");
  }
  if (!url.password) result.warnings.push("A URL não tem senha.");
  if (result.provider === "supabase" && /^db\.[a-z0-9]+\.supabase\.co$/.test(url.hostname)) {
    result.problems.push("Esta é a conexão DIRETA do Supabase (só IPv6) e não funciona na Vercel. Use o Transaction pooler (porta 6543).");
  }
  if (result.provider === "neon" && !/-pooler\./.test(url.hostname)) {
    result.warnings.push("Neon: prefira a Pooled connection (o host tem -pooler) para uso na Vercel.");
  }
  if (!result.sslmode) {
    result.warnings.push("Sem ?sslmode=… a conexão NÃO é criptografada, e Neon/Supabase recusam. Acrescente ?sslmode=require.");
  } else if (result.sslmode === "no-verify") {
    result.warnings.push("sslmode=no-verify criptografa, mas não confirma a identidade do servidor. Use só se o certificado der erro.");
  } else if (result.sslmode === "disable") {
    result.warnings.push("sslmode=disable desliga a criptografia.");
  }
  return result;
}

/** Traduz o erro técnico de conexão para uma ação concreta. */
export function explainDbError(error) {
  const msg = String(error?.message ?? error);
  const code = error?.code;
  if (/self-signed|certificate/i.test(msg)) return "Certificado não confiável. No Supabase acrescente ?sslmode=no-verify; no Neon use ?sslmode=require.";
  if (code === "28P01" || /password authentication failed/i.test(msg)) return "Usuário ou senha do banco incorretos. Copie a URL de novo do painel.";
  if (code === "ENOTFOUND" || /ENOTFOUND|getaddrinfo/i.test(msg)) return "O endereço do banco não existe. Confira a URL copiada.";
  if (code === "ENETUNREACH" || code === "EHOSTUNREACH") return "Rede sem rota até o banco (comum com a conexão direta IPv6 do Supabase). Use o pooler.";
  if (code === "ECONNREFUSED") return "O banco recusou a conexão (desligado, pausado ou porta errada).";
  if (code === "ETIMEDOUT" || /timeout/i.test(msg)) return "Tempo esgotado. O banco pode estar pausado (Supabase gratuito) ou bloqueado por firewall.";
  if (/SSL|TLS/i.test(msg) && /not support|does not support/i.test(msg)) return "O servidor não aceita SSL. Remova ?sslmode=… (só em bancos locais).";
  return "Não foi possível conectar. Confira a URL.";
}

/** Verifica o essencial para publicar. Devolve itens {level: ok|aviso|erro, text}. */
export function productionChecklist(env) {
  const items = [];
  const need = (key, why) => {
    if (!env[key]) items.push({ level: "erro", text: `${key} não está definida. ${why}` });
    else items.push({ level: "ok", text: `${key} definida.` });
  };
  need("DATABASE_URL", "Sem ela a Vercel recusa iniciar o login.");
  need("BETTER_AUTH_SECRET", "Gere com: npm run gen:secret");
  if (env.BETTER_AUTH_SECRET && env.BETTER_AUTH_SECRET.length < 32) items.push({ level: "erro", text: "BETTER_AUTH_SECRET é curto demais (mínimo 32 caracteres). Gere com npm run gen:secret." });
  need("GEMINI_API_KEY", "Sem ela o IA Studio fica desligado.");
  if (!env.BETTER_AUTH_URL) items.push({ level: "aviso", text: "BETTER_AUTH_URL vazia: na Vercel o app usa o domínio .vercel.app automaticamente. Com domínio próprio, defina." });
  else if (!/^https:\/\//.test(env.BETTER_AUTH_URL) && !/localhost|127\.0\.0\.1/.test(env.BETTER_AUTH_URL)) items.push({ level: "erro", text: "BETTER_AUTH_URL precisa começar com https://." });
  else if (/\/$/.test(env.BETTER_AUTH_URL)) items.push({ level: "erro", text: "BETTER_AUTH_URL não pode terminar com barra." });
  if (!env.VITE_SITE_URL) items.push({ level: "aviso", text: "VITE_SITE_URL vazia: sem a imagem de compartilhamento (og:image)." });
  if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(env.GOOGLE_CLIENT_SECRET)) items.push({ level: "erro", text: "Google: defina GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET juntos (ou nenhum)." });
  return items;
}
