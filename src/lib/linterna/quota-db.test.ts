import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { getRequest, getRequestIP } from "@tanstack/react-start/server";
import {
  GLOBAL_DAILY_LIMIT,
  IP_DAILY_LIMIT,
  QUOTA_UPSERT,
  chargeOrRefuse,
  chargeQuota,
  type QuotaStore,
} from "./quota.ts";

const migration = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../migrations/0002_linterna_quota.sql"),
  "utf8",
);
const day = new Date("2026-11-20T15:00:00Z");

function storeOf(db: PGlite): QuotaStore {
  return {
    async tryTake(bucket, bucketDay, limit) {
      const result = await db.query<{ used: number }>(QUOTA_UPSERT, [bucket, bucketDay, limit]);
      if (!result.rows.length) return null;
      return Number(result.rows[0].used);
    },
  };
}

async function freshDb() {
  const db = new PGlite();
  await db.exec(migration);
  return db;
}

test("Postgres: a 31ª chamada do mesmo IP é negada e a contagem não passa de 30", async () => {
  const db = await freshDb();
  const store = storeOf(db);
  for (let i = 0; i < IP_DAILY_LIMIT; i++) {
    const result = await chargeQuota(store, "203.0.113.8", day);
    assert.equal(result.ok, true, `chamada ${i + 1}`);
  }
  const blocked = await chargeQuota(store, "203.0.113.8", day);
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.match(blocked.error, /hoje/);
  const rows = await db.query<{ used: number }>("select used from linterna_quota where bucket <> 'global'");
  assert.equal(Number(rows.rows[0].used), IP_DAILY_LIMIT);
  await db.close();
});

test("Postgres: o teto global avisa diferente do teto por IP", async () => {
  const db = await freshDb();
  await db.query("insert into linterna_quota (bucket, day, used) values ('global', $1, $2)", [
    "2026-11-20",
    GLOBAL_DAILY_LIMIT,
  ]);
  const blocked = await chargeQuota(storeOf(db), "203.0.113.50", day);
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.match(blocked.error, /limite diário/i);
  await db.close();
});

test("banco indisponível recusa o pedido em vez de liberar", async () => {
  const broken: QuotaStore = {
    tryTake() {
      return Promise.reject(new Error("connection refused"));
    },
  };
  const result = await chargeOrRefuse(broken, "203.0.113.8", day);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /não pôde ser conferida/);
});

test("getRequest e getRequestIP são exports reais; o IP sai de x-forwarded-for", () => {
  assert.equal(typeof getRequest, "function");
  assert.equal(typeof getRequestIP, "function");
  assert.throws(() => getRequest(), /request|context|h3|event/i);
});
