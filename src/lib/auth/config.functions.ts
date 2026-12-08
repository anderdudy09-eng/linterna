import { createServerFn } from "@tanstack/react-start";

/** O que a tela de login pode oferecer neste ambiente (sem expor nenhum segredo). */
export const getAuthConfig = createServerFn({ method: "GET" }).handler(async () => {
  const { googleEnabled } = await import("./server");
  return { google: googleEnabled };
});
