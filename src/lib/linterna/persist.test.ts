import assert from "node:assert/strict";
import test from "node:test";
import { SCHEMA } from "./types.ts";
import { canAddTake, isNewerSchema, orphanBlobKeys, planSave, protectDisk, TAKE_LIMIT } from "./persist.ts";

test("boot com schema novo não grava por cima do disco", async () => {
  const disk = { schema: SCHEMA + 1, scripts: [{ id: "keep" }] };
  let written: unknown = "intocado";
  const outcome = await protectDisk(disk, async (next) => {
    written = next;
  });
  assert.equal(outcome, "locked");
  assert.equal(written, "intocado");
  assert.equal(isNewerSchema(disk), true);
});

test("rev de outra aba recarrega; a mesma rev grava a seguinte", () => {
  assert.deepEqual(planSave(true, 1, 1), { action: "skip" });
  assert.deepEqual(planSave(false, 4, 2), { action: "reload" });
  assert.deepEqual(planSave(false, null, 0), { action: "write", rev: 1 });
  assert.deepEqual(planSave(false, 3, 3), { action: "write", rev: 4 });
});

test("o 41º take é recusado e blobs sem take são órfãos", () => {
  assert.equal(canAddTake(TAKE_LIMIT - 1), true);
  assert.equal(canAddTake(TAKE_LIMIT), false);
  assert.deepEqual(orphanBlobKeys(["doc", "blob:a", "blob:b", "blob:partial"], ["a"]), ["blob:b"]);
});
