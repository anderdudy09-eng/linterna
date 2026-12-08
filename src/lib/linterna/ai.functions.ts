import { createServerFn } from "@tanstack/react-start";
import { callGemini } from "./ai-gemini";
import { decodeEntities } from "./text";
import { assertPublicUrl, BlockedUrlError, isBlockedHostname } from "./net-guard";

const NEEDS_SESSION = { ok: false as const, error: "Entre ou continue como visitante para usar este recurso." };

const ACTIONS = [
  "generate",
  "natural",
  "youtube",
  "tiktok",
  "instagram",
  "talk",
  "tone",
  "summary",
  "grammar",
  "duration",
  "translate",
  "pauses",
] as const;

type Action = (typeof ACTIONS)[number];

/** A IA lê no máximo isto por pedido. Acima disso, avisamos em vez de cortar em silêncio. */
const MAX_TEXT = 6000;
/** Teto de segurança do corpo recebido (evita payload gigante em memória). */
const MAX_PAYLOAD = 200_000;

/** Reescritas devolvem texto do tamanho da entrada; PT-BR rende ~3 a 4 caracteres por token. */
function outputTokens(action: Action, chars: number): number {
  const floor = action === "generate" ? 1500 : 600;
  return Math.min(4000, Math.max(floor, Math.ceil(chars / 2.5)));
}

const SYSTEM = `Você escreve roteiros para teleprompter em português do Brasil, salvo pedido explícito de outro idioma.
Regras de saída:
- Entregue somente o roteiro, sem comentários, sem aspas e sem título markdown com #.
- Frases curtas, uma ideia por linha, no máximo 14 palavras.
- Linha em branco entre blocos.
- Cena nova: linha própria começando com ## e o nome.
- Pausa: linha própria no formato [pausa 1] ou [pausa 1.5].
- Instrução que o apresentador não fala: linha própria [[texto]].
- Palavra difícil de pronunciar: envolva com {chaves}.
- Não use bullets, emojis nem numeração.`;

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function instruction(action: Action, tone: string, minutes: number, lang: string): string {
  switch (action) {
    case "generate":
      return "Transforme o material abaixo num roteiro falado completo, com abertura, desenvolvimento e fecho.";
    case "natural":
      return "Reescreva o texto para linguagem falada, natural, sem cara de texto lido.";
    case "youtube":
      return "Adapte como roteiro de YouTube: gancho nos 5 primeiros segundos, desenvolvimento claro e chamada final curta.";
    case "tiktok":
      return "Adapte como roteiro curto de TikTok, direto, com gancho na primeira linha e no máximo 45 segundos estimados a 150 palavras por minuto.";
    case "instagram":
      return "Adapte como roteiro de Reels ou stories: frases muito curtas e um único assunto.";
    case "talk":
      return "Adapte como fala de apresentação presencial, com pausas reais e uma ideia por bloco.";
    case "tone":
      return `Reescreva no tom «${tone || "conversa"}», sem mudar os fatos.`;
    case "summary":
      return "Resuma mantendo o que precisa ser dito em voz alta. Corte repetição e moldura.";
    case "grammar":
      return "Corrija gramática e clareza em português do Brasil sem mudar o sentido nem o tom.";
    case "duration":
      return `Reescreva para caber em cerca de ${minutes} minuto(s) falados a 140 palavras por minuto. Corte o que for secundário.`;
    case "translate":
      return `Traduza para ${lang || "inglês"}, mantendo o formato de teleprompter e a naturalidade falada.`;
    case "pauses":
      return "Mantenha o texto. Insira [pausa 1] onde a fala precisa respirar e [[ênfase]] só onde a ênfase muda o sentido. Não exagere.";
  }
}

export const assistScript = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const src = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    const action = clip(src.action, 40);
    if (!ACTIONS.includes(action as Action)) throw new Error("Ação inválida");
    const text = clip(src.text, MAX_PAYLOAD);
    const tone = clip(src.tone, 40) || "conversa";
    const lang = clip(src.lang, 40) || "inglês";
    const minutesRaw = typeof src.minutes === "number" ? src.minutes : Number(src.minutes);
    const minutes = Number.isFinite(minutesRaw) ? Math.min(10, Math.max(0.5, minutesRaw)) : 1;
    if (!text) throw new Error("Escreva o material no roteiro antes de pedir ajuda.");
    return { action: action as Action, text, tone, lang, minutes };
  })
  .handler(async ({ data }) => {
    // Só quem tem sessão (conta ou visitante) usa recursos que gastam dinheiro ou fazem requisições de saída.
    if (!(await (await import("../auth/session.server")).getSessionUser())) return NEEDS_SESSION;
    const gate = await (await import("./quota.server")).chargeRequest();
    if (!gate.ok) return gate;
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return { ok: false as const, error: "A IA não está disponível neste ambiente." };
    if (data.text.length > MAX_TEXT) {
      return {
        ok: false as const,
        error: `O roteiro tem ${data.text.length.toLocaleString("pt-BR")} caracteres e a IA aceita até ${MAX_TEXT.toLocaleString("pt-BR")} por vez. Divida em cenas e peça uma de cada vez.`,
      };
    }

    const result = await callGemini({
      apiKey,
      model: process.env.GEMINI_MODEL,
      system: SYSTEM,
      user: `${instruction(data.action, data.tone, data.minutes, data.lang)}\n\nMaterial:\n${data.text}`,
      maxTokens: outputTokens(data.action, data.text.length),
    });
    if (!result.ok) {
      // Só o código do erro (sem chave, sem texto do usuário): ajuda a depurar nos logs da hospedagem.
      console.error(`[ia] falha: ${result.debug ?? "sem detalhe"}`);
      return { ok: false as const, error: result.error };
    }
    return { ok: true as const, text: result.text };
  });

function htmlToText(html: string): string {
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h1|h2|h3|li|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[^\S\n]{2,}/g, " ")
    .trim();
  return decodeEntities(stripped);
}

async function readBody(res: Response, max: number): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new Error("O link é grande demais (máx. 8 MB).");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export const importFromLink = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const src = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    const raw = typeof src.url === "string" ? src.url.trim() : "";
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new Error("Cole um link completo, com https://");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Use um link http ou https.");
    if (url.username || url.password) throw new Error("Link com usuário e senha não é aceito.");
    if (isBlockedHostname(url.hostname)) throw new Error("Esse endereço não pode ser importado.");
    return { href: url.href };
  })
  .handler(async ({ data }) => {
    // Só quem tem sessão (conta ou visitante) usa recursos que gastam dinheiro ou fazem requisições de saída.
    if (!(await (await import("../auth/session.server")).getSessionUser())) return NEEDS_SESSION;
    const gate = await (await import("./quota.server")).chargeRequest();
    if (!gate.ok) return gate;
    // Um único prazo cobre redirecionamentos E a leitura do corpo. Antes o timer
    // era limpo assim que os cabeçalhos chegavam, e um servidor lento podia
    // segurar a função enquanto "pingava" o corpo.
    const deadline = AbortSignal.timeout(10_000);
    let current = new URL(data.href);
    let res: Response | null = null;
    for (let hop = 0; hop < 3; hop++) {
      try {
        await assertPublicUrl(current);
      } catch (error) {
        const reason = error instanceof BlockedUrlError ? error.message : "Esse endereço não pode ser importado.";
        return { ok: false as const, error: hop > 0 ? "O link redireciona para um endereço bloqueado." : reason };
      }
      try {
        res = await fetch(current.href, {
          redirect: "manual",
          signal: deadline,
          headers: {
            Accept: "text/plain,text/html,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document;q=0.9,*/*;q=0.1",
            "User-Agent": "LinternaBot/1.0",
          },
        });
      } catch {
        return { ok: false as const, error: deadline.aborted ? "O link demorou demais para responder." : "Não consegui acessar esse link." };
      }
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) return { ok: false as const, error: "O link redireciona sem destino." };
        try {
          current = new URL(loc, current);
        } catch {
          return { ok: false as const, error: "O link redireciona para um endereço inválido." };
        }
        await res.body?.cancel().catch(() => undefined);
        res = null;
        continue;
      }
      break;
    }
    if (!res) return { ok: false as const, error: "Muitos redirecionamentos." };
    if (!res.ok) return { ok: false as const, error: `O site respondeu ${res.status}.` };
    let bytes: Uint8Array;
    try {
      bytes = await readBody(res, 8_000_000);
    } catch (error) {
      if (deadline.aborted) return { ok: false as const, error: "O link demorou demais para responder." };
      return { ok: false as const, error: error instanceof Error ? error.message : "Falha ao ler o link." };
    }
    const type = (res.headers.get("content-type") ?? "").toLowerCase();
    const path = current.pathname.toLowerCase();
    try {
      if (type.includes("wordprocessingml") || path.endsWith(".docx")) {
        const mammoth = await import("mammoth");
        const result = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
        const text = result.value.trim();
        if (!text) return { ok: false as const, error: "O documento veio vazio." };
        return { ok: true as const, text: text.slice(0, 100_000), title: decodeURIComponent(path.split("/").pop() || "Link") };
      }
      if (type.includes("pdf") || path.endsWith(".pdf") || (bytes[0] === 0x25 && bytes[1] === 0x50)) {
        const { extractText } = await import("unpdf");
        const extracted = await extractText(bytes, { mergePages: true });
        const text = (typeof extracted.text === "string" ? extracted.text : extracted.text.join("\n")).trim();
        if (!text) return { ok: false as const, error: "Não achei texto neste PDF." };
        return { ok: true as const, text: text.slice(0, 100_000), title: "PDF importado" };
      }
      const decoded = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
      const text = type.includes("html") || decoded.trimStart().startsWith("<") ? htmlToText(decoded) : decoded.trim();
      if (!text) return { ok: false as const, error: "O link não tem texto aproveitável." };
      const heading = decoded.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim();
      return {
        ok: true as const,
        text: text.slice(0, 100_000),
        title: heading ? decodeEntities(heading).slice(0, 80) : "Texto do link",
      };
    } catch {
      return { ok: false as const, error: "Não consegui extrair texto desse link." };
    }
  });
