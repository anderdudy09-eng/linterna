import assert from "node:assert/strict";
import test from "node:test";
import { countFillers, speechTokens, wordsFromSpeech } from "./text.ts";

const scriptTokens = (t: string) => wordsFromSpeech(t).map((w) => w.match);

test("roteiro e fala geram os mesmos tokens (hífen, decimal, acento, pontuação)", () => {
  const frases = [
    "Abra o guarda-chuva",
    "Mande um e-mail agora",
    "Custa 3,5 reais, sem pressa!",
    "Uma pré-venda rápida; não perca.",
    "Ação, emoção e coração.",
  ];
  for (const frase of frases) assert.deepEqual(speechTokens(frase), scriptTokens(frase), frase);
});

test("grupo {dois mil} vira palavras separadas e todas contam como difíceis", () => {
  const words = wordsFromSpeech("Fale {dois mil} vezes");
  assert.deepEqual(words.map((w) => w.match), ["fale", "dois", "mil", "vezes"]);
  assert.deepEqual(words.map((w) => w.index), [0, 1, 2, 3]);
  assert.deepEqual(words.map((w) => w.hard), [false, true, true, false]);
  assert.deepEqual(speechTokens("Fale dois mil vezes"), words.map((w) => w.match));
});

test("grupo {…} sem fechar no fim do texto não se perde", () => {
  const words = wordsFromSpeech("Diga {pré venda");
  assert.deepEqual(words.map((w) => w.match), ["diga", "pre", "venda"]);
});

test("palavra única entre chaves continua igual", () => {
  const words = wordsFromSpeech("{psicológico}");
  assert.equal(words.length, 1);
  assert.equal(words[0].hard, true);
});

test("tokens vazios (travessão, símbolos soltos) são descartados dos dois lados", () => {
  assert.deepEqual(speechTokens("sim — não ..."), ["sim", "nao"]);
  assert.deepEqual(scriptTokens("sim — não ..."), ["sim", "nao"]);
});

test("vício que está no trecho ensaiado não conta", () => {
  const heard = ["entao", "a", "porta", "entao"];
  assert.deepEqual(countFillers(heard, new Set(["entao"])), []);
  assert.deepEqual(countFillers(heard), [{ word: "entao", count: 2 }]);
});
