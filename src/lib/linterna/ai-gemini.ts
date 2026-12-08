/**
 * Cliente mínimo da API Gemini (Google AI Studio), método generateContent.
 *
 * Só lógica pura: monta a requisição, lê a resposta e traduz erros para português.
 * O `fetch` é injetável para testar sem rede e sem chave.
 * Docs: https://ai.google.dev/gemini-api/docs
 *
 * Decisões que vêm da documentação atual do Google:
 *  - Nos modelos 3.6 em diante `temperature`, `topP` e `topK` são ignorados (e podem virar erro
 *    HTTP 400 em gerações futuras): por isso NÃO são enviados.
 *  - A chave vai no cabeçalho `x-goog-api-key`, nunca na URL (URLs aparecem em logs).
 */

export const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
/** Recomendado pelo Google para projetos novos: o mais barato da família 3.5. Troque com GEMINI_MODEL. */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
/** O raciocínio do modelo pode consumir o limite de saída; esta folga evita respostas cortadas. */
export const THINKING_HEADROOM = 2048;

const MODEL_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export type GeminiCallInput = {
  apiKey: string;
  model?: string;
  system: string;
  user: string;
  maxTokens: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

export type GeminiResult = { ok: true; text: string } | { ok: false; error: string; debug?: string };

/** Modelo vindo de variável de ambiente: só aceita um id simples, nunca algo que mude o caminho da URL. */
export function resolveModel(model: string | undefined): string {
  const clean = model?.trim();
  return clean && MODEL_ID.test(clean) ? clean : DEFAULT_GEMINI_MODEL;
}

export function buildGeminiRequest(input: Omit<GeminiCallInput, "timeoutMs" | "fetchImpl">) {
  const model = resolveModel(input.model);
  return {
    url: `${GEMINI_BASE}/models/${model}:generateContent`,
    init: {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": input.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: input.system }] },
        contents: [{ role: "user", parts: [{ text: input.user }] }],
        generationConfig: { maxOutputTokens: input.maxTokens + THINKING_HEADROOM },
      }),
    },
  };
}

type Part = { text?: string; thought?: boolean };
type ReplyBody = {
  candidates?: { content?: { parts?: Part[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
};

const REFUSED = new Set(["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "IMAGE_SAFETY"]);

/** Texto cortado ou bloqueado nunca é devolvido como se estivesse completo. */
export function readGeminiReply(body: unknown): GeminiResult {
  const data = (body && typeof body === "object" ? body : {}) as ReplyBody;
  const refusal = "A IA não pôde atender a este pedido. Reformule o texto e tente de novo.";
  if (data.promptFeedback?.blockReason) return { ok: false, error: refusal, debug: `block:${data.promptFeedback.blockReason}` };
  const candidate = Array.isArray(data.candidates) ? data.candidates[0] : undefined;
  const reason = candidate?.finishReason;
  if (reason === "MAX_TOKENS") {
    return { ok: false, error: "A resposta da IA foi cortada por ser longa demais. Use um trecho menor.", debug: "finish:MAX_TOKENS" };
  }
  if (reason && REFUSED.has(reason)) return { ok: false, error: refusal, debug: `finish:${reason}` };
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  const text = parts
    .filter((p) => p && typeof p.text === "string" && p.thought !== true)
    .map((p) => p.text)
    .join("")
    .trim();
  if (!text) return { ok: false, error: "A IA não devolveu texto.", debug: `finish:${reason ?? "none"}` };
  return { ok: true, text };
}

type ErrorBody = { error?: { code?: number; status?: string; message?: string } };

/**
 * O Google responde HTTP 400 (não 401) para chave inválida, então o corpo também conta.
 * As mensagens ao usuário nunca repassam o texto do provedor (pode citar projeto e cota).
 */
export function geminiHttpError(status: number, body?: ErrorBody | null): { error: string; debug: string } {
  const apiStatus = body?.error?.status ?? "";
  const message = body?.error?.message ?? "";
  const debug = `HTTP ${status}${apiStatus ? ` ${apiStatus}` : ""}`;
  if (status === 401 || status === 403 || (status === 400 && /api key|api_key/i.test(message))) {
    return { error: "A IA não está configurada corretamente neste ambiente.", debug };
  }
  if (status === 404) return { error: "O modelo de IA configurado não existe. Revise GEMINI_MODEL.", debug };
  if (status === 429) return { error: "Muitos pedidos à IA agora. Espere um pouco e tente de novo.", debug };
  if (status === 503 || status === 504 || status >= 500) {
    return { error: "A IA está sobrecarregada no momento. Tente de novo em instantes.", debug };
  }
  if (status === 400 || status === 413 || status === 422) {
    return { error: "A IA recusou este pedido. Tente um trecho menor.", debug };
  }
  return { error: `A IA respondeu com erro ${status}. Tente de novo.`, debug };
}

export async function callGemini(input: GeminiCallInput): Promise<GeminiResult> {
  const doFetch = input.fetchImpl ?? fetch;
  const req = buildGeminiRequest(input);
  const res = await doFetch(req.url, { ...req.init, signal: AbortSignal.timeout(input.timeoutMs ?? 45_000) }).catch(() => null);
  if (!res) return { ok: false, error: "A IA demorou demais para responder. Tente de novo.", debug: "network" };
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ErrorBody | null;
    return { ok: false, ...geminiHttpError(res.status, body) };
  }
  return readGeminiReply(await res.json().catch(() => null));
}
