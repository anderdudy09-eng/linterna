/** Limites diários (UTC) dos endpoints públicos de IA e de importação por link. */
export const IP_DAILY_LIMIT = 30;
export const GLOBAL_DAILY_LIMIT = 200;

export type QuotaStore = {
  /** Devolve a nova contagem, ou null se o balde já estava no teto (sem incrementar). */
  tryTake(bucket: string, day: string, limit: number): Promise<number | null>;
};

export function quotaDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Primeiro IP de x-forwarded-for (o que a Vercel coloca), senão x-real-ip. */
export function clientIp(headers: { get(name: string): string | null }): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 80);
  }
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 80);
  return "desconhecido";
}

/** FNV-1a. Não grava o IP cru no banco (as linhas não têm dono). */
export function bucketForIp(ip: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < ip.length; i++) {
    hash ^= ip.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `ip:${(hash >>> 0).toString(16)}`;
}

export const QUOTA_UPSERT = `insert into linterna_quota (bucket, day, used)
 values ($1, $2, 1)
 on conflict (bucket, day)
 do update set used = linterna_quota.used + 1
 where linterna_quota.used < $3
 returning used`;

export async function chargeQuota(
  store: QuotaStore,
  ip: string,
  now = new Date(),
): Promise<{ ok: true } | { ok: false; error: string }> {
  const day = quotaDay(now);
  const global = await store.tryTake("global", day, GLOBAL_DAILY_LIMIT);
  if (global === null) {
    return {
      ok: false,
      error: "O limite diário de IA e de importação deste app foi atingido. Tente amanhã.",
    };
  }
  const mine = await store.tryTake(bucketForIp(ip || "desconhecido"), day, IP_DAILY_LIMIT);
  if (mine === null) {
    return { ok: false, error: "Muitos pedidos a partir deste acesso hoje. Tente amanhã." };
  }
  return { ok: true };
}

/** Se o banco falha, recusa. Nunca chama a IA sem ter debitado a cota. */
export async function chargeOrRefuse(
  store: QuotaStore,
  ip: string,
  now = new Date(),
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    return await chargeQuota(store, ip, now);
  } catch {
    return { ok: false, error: "A cota de IA não pôde ser conferida. Tente de novo em instantes." };
  }
}
