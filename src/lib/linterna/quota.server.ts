import { getRequestIP } from "@tanstack/react-start/server";
import { getSql } from "@/lib/db";
import { QUOTA_UPSERT, chargeOrRefuse, type QuotaStore } from "./quota";

export function sqlQuotaStore(): QuotaStore {
  return {
    async tryTake(bucket, day, limit) {
      const sql = await getSql();
      const rows = await sql.query<{ used: number }>(QUOTA_UPSERT, [bucket, day, limit]);
      if (!rows.length) return null;
      return Number(rows[0].used);
    },
  };
}

/** Conta um pedido de IA ou de importação por link. IP via `getRequestIP` (export real do pacote). */
export async function chargeRequest(): Promise<{ ok: true } | { ok: false; error: string }> {
  let ip = "desconhecido";
  try {
    ip = getRequestIP({ xForwardedFor: true }) || "desconhecido";
  } catch {
    ip = "desconhecido";
  }
  return chargeOrRefuse(sqlQuotaStore(), ip);
}