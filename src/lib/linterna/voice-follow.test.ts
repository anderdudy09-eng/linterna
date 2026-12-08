import assert from "node:assert/strict";
import test from "node:test";
import { alignHeard } from "./voice.ts";

const L = "abcdefghijklmnopqrstuvwxyz";
/** Palavras distintas, sem prefixo de 4 letras em comum (evita casamento parcial acidental). */
const word = (i: number) => L[i % 26] + L[Math.floor(i / 26) % 26] + L[Math.floor(i / 676) % 26] + "zxo";
const distinct = (n: number) => Array.from({ length: n }, (_, i) => word(i));

/** Simula o hook: um evento por palavra falada, com a cauda rolante de 80 palavras. */
function followPerfectly(script: string[], maxJump = 3) {
  let cursor = 0;
  let fresh = 0;
  const heard: string[] = [];
  const trace: number[] = [];
  for (const spoken of script) {
    heard.push(spoken);
    fresh += 1;
    const r = alignHeard(script, cursor, heard.slice(-80), fresh);
    if (r.advanced && r.cursor - cursor <= maxJump) {
      cursor = r.cursor;
      fresh = 0;
    }
    trace.push(cursor);
  }
  return trace;
}

test("regressão: acompanha fala contínua além das primeiras palavras", () => {
  // A versão anterior travava na 4ª palavra no caminho em tempo real.
  const script = distinct(120);
  const trace = followPerfectly(script);
  assert.equal(trace[4], 5);
  assert.equal(trace[30], 31);
  assert.equal(trace[119], 120);
});

test("o cursor acompanha palavra a palavra, sem atraso nem adiantamento", () => {
  const script = distinct(60);
  const trace = followPerfectly(script);
  trace.forEach((cursor, i) => assert.equal(cursor, i + 1, `após a palavra ${i + 1}`));
});

test("sem palavra nova não há avanço, mesmo em frase repetida no roteiro", () => {
  // "serve para ser lido, serve para ser falado": reavaliar a mesma fala não
  // pode usar o que já foi consumido para saltar para a segunda ocorrência.
  const script = ["a", "regra", "nao", "serve", "para", "ser", "lido", "serve", "para", "ser", "falado", "com", "calma"];
  const heard = ["a", "regra", "nao", "serve", "para", "ser", "lido", "serve"];
  const first = alignHeard(script, 7, heard, 1);
  assert.equal(first.cursor, 8);
  const again = alignHeard(script, first.cursor, heard, 0);
  assert.equal(again.advanced, false);
  assert.equal(again.cursor, 8);
});

test("uma substituição do reconhecedor no meio da fala não derruba o alinhamento", () => {
  const script = distinct(40);
  const heard = script.slice(10, 24);
  heard[8] = "xqwzzz"; // palavra mal reconhecida
  const r = alignHeard(script, 22, heard, 2);
  assert.equal(r.cursor, 24);
});

test("palavra extra no fim (filler) é ignorada", () => {
  const script = distinct(30);
  const heard = [...script.slice(0, 12), "ne"];
  const r = alignHeard(script, 11, heard, 2);
  assert.equal(r.cursor, 12);
});

test("fala fora do roteiro não move o cursor", () => {
  const script = distinct(50);
  const r = alignHeard(script, 20, ["qqqqqq", "wwwwww", "eeeeee", "rrrrrr"], 4);
  assert.equal(r.advanced, false);
  assert.equal(r.cursor, 20);
});

test("uma palavra curta e comum à frente não puxa o cursor", () => {
  const script = ["isso", "e", "um", "teste", "de", "voz", "para", "gravar", "a", "demonstracao"];
  // cursor em 1; o falante diz só "a", que existe bem à frente (índice 8)
  const r = alignHeard(script, 1, ["a"], 1);
  assert.equal(r.advanced, false);
});

test("salto longo exige várias palavras seguidas", () => {
  const script = distinct(60);
  const one = alignHeard(script, 0, [script[15]], 1);
  assert.equal(one.advanced, false);
  const run = alignHeard(script, 0, script.slice(13, 17), 4);
  assert.equal(run.cursor, 17);
});

test("a janela de busca cresce quando o cursor ficou para trás", () => {
  const script = distinct(100);
  // falante já está na palavra 40; o cursor parou em 5 após muitas palavras novas
  const heard = script.slice(36, 41);
  const stale = alignHeard(script, 5, heard, 1);
  assert.equal(stale.advanced, false);
  const stalled = alignHeard(script, 5, heard, 30);
  assert.equal(stalled.cursor, 41);
});

test("o cursor nunca recua", () => {
  const script = distinct(50);
  for (const cursor of [0, 7, 25, 49, 50]) {
    const r = alignHeard(script, cursor, script.slice(0, 6), 6);
    assert.ok(r.cursor >= cursor);
  }
});

test("entradas vazias ou fora do intervalo são seguras", () => {
  assert.deepEqual(alignHeard([], 0, ["a"]), { cursor: 0, confidence: 0, advanced: false });
  assert.equal(alignHeard(["a", "b"], 99, ["a"]).cursor, 2);
  assert.equal(alignHeard(["a", "b"], -5, []).cursor, 0);
});
