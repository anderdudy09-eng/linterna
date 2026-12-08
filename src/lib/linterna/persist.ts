import { SCHEMA } from "./types.ts";

export const TAKE_LIMIT = 40;

export function isNewerSchema(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const schema = (raw as { schema?: unknown }).schema;
  return typeof schema === "number" && schema > SCHEMA;
}

export type SavePlan = { action: "skip" } | { action: "reload" } | { action: "write"; rev: number };

/**
 * `diskRev === null` significa que ainda não há documento no disco.
 * Rev diferente da base desta aba: não sobrescrever, recarregar.
 */
export function planSave(locked: boolean, diskRev: number | null, baseRev: number): SavePlan {
  if (locked) return { action: "skip" };
  if (diskRev !== null && diskRev !== baseRev) return { action: "reload" };
  return { action: "write", rev: baseRev + 1 };
}

export function canAddTake(count: number): boolean {
  return count < TAKE_LIMIT;
}

export function orphanBlobKeys(keys: string[], takeIds: Iterable<string>): string[] {
  const ids = new Set(takeIds);
  return keys.filter((key) => key.startsWith("blob:") && !ids.has(key.slice("blob:".length)) && !key.startsWith("blob:partial"));
}

export function diskRevOf(raw: unknown): number | null {
  if (!raw || typeof raw !== "object") return null;
  const rev = (raw as { rev?: unknown }).rev;
  return typeof rev === "number" ? rev : 0;
}

/** Não grava se o disco é de uma versão mais nova. O writer nem é chamado. */
export async function protectDisk(
  disk: unknown,
  write: (next: unknown) => Promise<void>,
): Promise<"locked" | "open"> {
  if (isNewerSchema(disk)) return "locked";
  await write(disk);
  return "open";
}
