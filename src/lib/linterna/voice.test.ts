import assert from "node:assert/strict";
import test from "node:test";
import { decodeEntities, parseScript, sceneChunks, scriptStats, suggestCuts, toSrt } from "./text.ts";
import { alignHeard, repeatedPhrase } from "./voice.ts";

test("repeated phrase does not rewind the cursor", () => {
  const script = ["a", "porta", "abre", "e", "a", "porta", "fecha"];
  const first = alignHeard(script, 0, ["a", "porta"]);
  assert.equal(first.cursor, 2);
  const stuck = alignHeard(script, 4, ["a", "porta"]);
  assert.ok(stuck.cursor >= 4);
  assert.notEqual(stuck.cursor, 2);
});

test("low confidence does not jump across the script", () => {
  const script = ["um", "dois", "tres", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze"];
  const weak = alignHeard(script, 0, ["doze"]);
  assert.equal(weak.cursor, 0);
});

test("markers are not spoken and pauses add time", () => {
  const text = "## Cena\n\nOlá mundo\n\n[[não falar]]\n\n[pausa 2]\n\n{psicológico}";
  const stats = scriptStats(text, 120);
  assert.equal(stats.sceneCount, 1);
  assert.equal(stats.noteCount, 1);
  assert.equal(stats.pauseSec, 2);
  assert.equal(stats.wordCount, 3);
  assert.equal(stats.hard.length, 1);
  const beats = parseScript(text);
  assert.equal(beats.some((b) => b.kind === "note"), true);
});

test("scene split keeps each heading and drops empty lead-in", () => {
  const chunks = sceneChunks("## Abertura\n\nOlá mundo\n\n## Fecho\n\nAté logo");
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0]?.title, "Abertura");
  assert.match(chunks[1]?.text ?? "", /Até logo/);
});

test("html entities survive import cleanup", () => {
  assert.equal(decodeEntities("A & B <não>"), "A & B <não>");
});

test("a repeated tail behind the cursor is reported without moving it", () => {
  const script = ["porta", "abre", "devagar", "mesmo", "depois", "porta", "abre", "devagar", "mesmo"];
  const at = repeatedPhrase(script, 8, ["porta", "abre", "devagar", "mesmo"]);
  assert.equal(at, 0);
  assert.equal(repeatedPhrase(script, 2, ["porta", "abre"]), null);
});

test("srt stamp and cut hints", () => {
  const cues = [
    { start: 0, end: 1.2, text: "primeira frase aqui" },
    { start: 3, end: 4, text: "primeira frase aqui" },
  ];
  const srt = toSrt(cues);
  assert.match(srt, /00:00:00,000 --> 00:00:01,200/);
  const cuts = suggestCuts(cues);
  assert.ok(cuts.some((c) => c.reason === "pausa longa"));
  assert.ok(cuts.some((c) => c.reason === "frase repetida"));
});
