import assert from "node:assert/strict";
import test from "node:test";
import { advanceScroll, pixelsPerSecond, scrollAt, wordAtLine } from "./roll.ts";

test("um segundo de scroll não depende do intervalo entre frames", () => {
  const px = pixelsPerSecond(0, 1000, 100, 9);
  let fine = { top: 0, carry: 0 };
  for (let i = 0; i < 120; i++) fine = advanceScroll(fine.top, px, 1 / 120, fine.carry);
  let coarse = { top: 0, carry: 0 };
  for (let i = 0; i < 30; i++) coarse = advanceScroll(coarse.top, px, 1 / 30, coarse.carry);
  assert.equal(fine.top, coarse.top);
  assert.ok(Math.abs(fine.top - px) <= 1);
});

test("a rolagem da gravação acompanha o tempo e não fica parada", () => {
  assert.equal(scrollAt(0, 10, 200), 0);
  assert.equal(scrollAt(5, 10, 200), 100);
  assert.equal(scrollAt(30, 10, 200), 200);
  assert.equal(scrollAt(1, Number.NaN, 80), 80);
});
test("espelho vertical: a palavra na linha não é a primeira só porque a ordem inverteu", () => {
  const offsets = [500, 400, 200, 80, 40];
  assert.equal(wordAtLine(offsets, 90), 3);
  assert.equal(wordAtLine(offsets, 10), 4);
});

test("a palavra na linha é a que ainda não passou do traço", () => {
  const offsets = [0, 40, 80, 120, 200];
  assert.equal(wordAtLine(offsets, 0), 0);
  assert.equal(wordAtLine(offsets, 80), 2);
  assert.equal(wordAtLine(offsets, 119), 2);
  assert.equal(wordAtLine(offsets, 500), 4);
  assert.equal(wordAtLine([], 10), 0);
});

