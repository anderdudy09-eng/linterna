export type AlignResult = {
  cursor: number;
  confidence: number;
  advanced: boolean;
};

/** Quantas palavras ouvidas (do fim) entram na comparação. */
const TAIL = 12;
/** Quantas palavras à frente do cursor o falante pode ter avançado. */
const LOOKAHEAD = 18;
/** Teto da janela quando o cursor ficou para trás (cresce com as palavras novas ouvidas). */
const MAX_LOOKAHEAD = 60;
/** Pontuação mínima (ajustada pela distância) para mover o cursor. */
const MIN_SCORE = 2;

type Hit = "exact" | "prefix" | "miss";

function compare(script: string, heard: string): Hit {
  if (script === heard) return "exact";
  // Flexões e erros de reconhecimento: mesmo radical de 4 letras. Exige 5+
  // letras nos dois lados para não casar "para"/"parte" ou "mais"/"maio".
  if (script.length >= 5 && heard.length >= 5 && script.slice(0, 4) === heard.slice(0, 4)) return "prefix";
  return "miss";
}

type Run = { score: number; exact: number; len: number; freshHit: boolean };

/**
 * Alinha o FIM da cauda ouvida com o roteiro terminando em `end`
 * (script[end - 1] corresponde à última palavra considerada).
 * A última palavra comparada precisa casar; dentro da cauda tolera uma
 * única substituição. `trim` é quantas palavras do fim foram ignoradas e
 * `fresh` quantas palavras novas existem desde o último avanço: só palavras
 * novas contam como prova de progresso.
 */
function scoreEnd(script: string[], tail: string[], end: number, trim: number, fresh: number): Run {
  let freshHit = false;
  let score = 0;
  let exact = 0;
  let len = 0;
  let misses = 0;
  for (let j = 0; j < tail.length && end - 1 - j >= 0; j++) {
    const hit = compare(script[end - 1 - j], tail[tail.length - 1 - j]);
    if (hit === "exact") {
      score += 2;
      exact += 1;
      len = j + 1;
    } else if (hit === "prefix") {
      score += 1;
      len = j + 1;
    } else {
      // A palavra do fim precisa casar: é ela que prova que o falante chegou ali.
      if (j === 0) return { score: -Infinity, exact: 0, len: 0, freshHit: false };
      misses += 1;
      if (misses > 1) break;
      score -= 0.6;
    }
    if (hit === "exact" && j + trim < fresh) freshHit = true;
  }
  return { score, exact, len, freshHit };
}

/**
 * Descobre até onde o falante chegou no roteiro.
 *
 * O alinhamento é ancorado no FIM do que foi ouvido: a cauda rolante de
 * palavras reconhecidas é comparada com o trecho do roteiro que termina em cada
 * posição candidata à frente do cursor. (A versão anterior ancorava o INÍCIO da
 * cauda, o que só funcionava nas primeiras palavras da fala.)
 *
 * `fresh` é quantas palavras foram ouvidas DEPOIS do último avanço do cursor.
 * Sem palavra nova não há avanço: reavaliar as mesmas palavras não pode usar
 * o que já foi consumido como prova (isso quebrava roteiros com frases
 * repetidas). Por padrão, assume que toda a cauda é nova.
 *
 * O cursor nunca recua. Um trecho repetido antes do cursor não puxa o playhead
 * para trás; o toque para ressincronizar trata um recomeço real.
 */
export function alignHeard(script: string[], cursor: number, heard: string[], fresh: number = heard.length): AlignResult {
  const safeCursor = Math.min(Math.max(0, cursor), script.length);
  if (script.length === 0 || heard.length === 0 || safeCursor >= script.length) {
    return { cursor: safeCursor, confidence: 0, advanced: false };
  }
  const tailAll = heard.slice(-TAIL).filter(Boolean);
  if (tailAll.length === 0 || fresh <= 0) return { cursor: safeCursor, confidence: 0, advanced: false };

  let bestScore = -Infinity;
  let bestEnd = safeCursor;
  let bestExact = 0;
  // Quanto mais palavras novas sem avançar, mais longe o falante pode estar.
  const reach = Math.min(MAX_LOOKAHEAD, LOOKAHEAD + 2 * Math.max(0, fresh - 1));
  const last = Math.min(script.length, safeCursor + reach);

  for (let end = safeCursor + 1; end <= last; end++) {
    const d = end - safeCursor;
    // trim 1: ignora a última palavra ouvida (inserção/ruído, ex.: "né", "é").
    for (let trim = 0; trim <= 1; trim++) {
      const tail = trim ? tailAll.slice(0, -1) : tailAll;
      if (tail.length === 0) continue;
      const run = scoreEnd(script, tail, end, trim, fresh);
      if (run.exact < 1 || !run.freshHit) continue;
      // A distância só desempata candidatos próximos; não pode anular evidência forte.
      const adjusted = run.score - Math.min(d - 1, 12) * 0.25 - trim * 0.3;
      if (adjusted > bestScore || (adjusted === bestScore && end < bestEnd)) {
        bestScore = adjusted;
        bestEnd = end;
        bestExact = run.exact;
      }
    }
  }

  if (bestScore < MIN_SCORE) {
    return { cursor: safeCursor, confidence: Math.max(0, bestScore), advanced: false };
  }
  // Saltos longos exigem evidência de várias palavras seguidas.
  const jump = bestEnd - safeCursor;
  if (jump > 8 && bestExact < 3) {
    return { cursor: safeCursor, confidence: bestScore, advanced: false };
  }
  return { cursor: bestEnd, confidence: bestScore, advanced: bestEnd !== safeCursor };
}

/** Index of a phrase the speaker just repeated behind the cursor. Does not move the playhead. */
export function repeatedPhrase(script: string[], cursor: number, heard: string[]): number | null {
  const tail = heard.slice(-5).filter((token) => token.length > 2);
  if (tail.length < 4 || cursor < tail.length + 2) return null;
  const end = Math.min(script.length, cursor) - 2;
  const start = Math.max(0, end - 28);
  for (let i = start; i <= end - tail.length; i++) {
    let hits = 0;
    for (let k = 0; k < tail.length; k++) {
      if (script[i + k] === tail[k]) hits += 1;
    }
    if (hits >= tail.length - 1) return i;
  }
  return null;
}
