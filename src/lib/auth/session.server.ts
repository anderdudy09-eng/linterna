import { getRequestHeaders } from "@tanstack/react-start/server";

export type SessionUser = { id: string; name: string; email: string; anonymous: boolean };

/** Usuário da requisição atual (conta ou visitante) ou null. Só no servidor. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const { auth } = await import("./server");
  const session = await auth.api.getSession({ headers: getRequestHeaders() });
  if (!session?.user) return null;
  const user = session.user as typeof session.user & { isAnonymous?: boolean | null };
  return { id: user.id, name: user.name, email: user.email, anonymous: user.isAnonymous === true };
}
