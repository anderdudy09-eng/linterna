import { createFileRoute } from "@tanstack/react-router";

// O import é dinâmico para o código de servidor (pg, segredos) nunca entrar no bundle do navegador.
const handle = async ({ request }: { request: Request }) => {
  const { auth } = await import("@/lib/auth/server");
  return auth.handler(request);
};

export const Route = createFileRoute("/api/auth/$")({
  server: { handlers: { GET: handle, POST: handle } },
});
