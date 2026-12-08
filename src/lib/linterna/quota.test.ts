import assert from "node:assert/strict";
import test from "node:test";
import { chargeQuota, clientIp, IP_DAILY_LIMIT, type QuotaStore } from "./quota.ts";

function memoryStore(): QuotaStore & { counts: Map<string, number> } {
  const counts = new Map<string, number>();
  return {
    counts,
    async tryTake(bucket, day, limit) {
      const key = `${bucket}|${day}`;
      const used = counts.get(key) ?? 0;
      if (used >= limit) return null;
      counts.set(key, used + 1);
      return used + 1;
    },
  };
}

test("a chamada N+1 do mesmo IP é bloqueada", async () => {
  const store = memoryStore();
  const now = new Date("2026-11-20T12:00:00Z");
  for (let i = 0; i < IP_DAILY_LIMIT; i++) {
    const result = await chargeQuota(store, "203.0.113.8", now);
    assert.equal(result.ok, true, `chamada ${i + 1}`);
  }
  const blocked = await chargeQuota(store, "203.0.113.8", now);
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.match(blocked.error, /hoje/);
  const other = await chargeQuota(store, "198.51.100.4", now);
  assert.equal(other.ok, true);
});

test("o teto global bloqueia mesmo com IPs novos", async () => {
  const store = memoryStore();
  const now = new Date("2026-11-20T12:00:00Z");
  store.counts.set("global|2026-11-20", 200);
  const blocked = await chargeQuota(store, "203.0.113.9", now);
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.match(blocked.error, /diário/);
});

test("IP sai do primeiro x-forwarded-for", () => {
  const headers = new Headers({ "x-forwarded-for": "203.0.113.8, 10.0.0.1", "x-real-ip": "198.51.100.1" });
  assert.equal(clientIp(headers), "203.0.113.8");
  assert.equal(clientIp(new Headers({ "x-real-ip": "198.51.100.1" })), "198.51.100.1");
  assert.equal(clientIp(new Headers()), "desconhecido");
});
