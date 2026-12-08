/**
 * Autenticação da Linterna (somente servidor): Better Auth em /api/auth/*.
 *
 * Formas de entrar:
 *  - e-mail + senha (hash scrypt do Better Auth, mínimo 8 caracteres)
 *  - passkey / WebAuthn: é o que o aparelho chama de digital (Touch ID, leitor do Android)
 *    ou rosto (Face ID, Windows Hello). O navegador decide qual, não o app.
 *  - Google (só aparece quando GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET existem)
 *  - visitante (sessão anônima; vira conta real se a pessoa criar uma depois)
 *
 * NUNCA importe isto no código do navegador. O cliente usa `@/lib/auth/client`.
 */
import { betterAuth } from "better-auth";
import { anonymous } from "better-auth/plugins";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { passkey } from "@better-auth/passkey";
import { Pool } from "pg";
import { dbSource, getPglite } from "../db";
import { pgliteDialect } from "./pglite-dialect";

const env = (key: string): string | undefined => process.env[key]?.trim() || undefined;
const isProd = process.env.NODE_ENV === "production";

const DEV_URL = "http://localhost:8080";
const vercelHost = env("VERCEL_PROJECT_PRODUCTION_URL");
const baseURL = env("BETTER_AUTH_URL") ?? (vercelHost ? `https://${vercelHost}` : DEV_URL);
if (isProd && baseURL === DEV_URL) {
  throw new Error("BETTER_AUTH_URL é obrigatório em produção (ex.: https://seu-dominio.com).");
}
const site = new URL(baseURL);
// Na Vercel o banco embutido (PGlite) é descartado a cada execução: as contas sumiriam em silêncio.
if (isProd && env("VERCEL") && !env("DATABASE_URL")) {
  throw new Error("DATABASE_URL é obrigatório na Vercel: sem um Postgres as contas não são salvas.");
}

const secret =
  env("BETTER_AUTH_SECRET") ?? (isProd ? undefined : "linterna-dev-secret-somente-para-desenvolvimento-local");
if (!secret) throw new Error("BETTER_AUTH_SECRET é obrigatório em produção (openssl rand -base64 32).");

const googleId = env("GOOGLE_CLIENT_ID");
const googleSecret = env("GOOGLE_CLIENT_SECRET");
/** Mostrado ao cliente por `getAuthConfig`: o botão do Google só funciona com as duas variáveis. */
export const googleEnabled = Boolean(googleId && googleSecret);

const database =
  dbSource === "neon"
    ? new Pool({ connectionString: env("DATABASE_URL"), max: 5 })
    : { dialect: pgliteDialect(() => getPglite()), type: "postgres" as const };

export const auth = betterAuth({
  baseURL,
  secret,
  database,
  trustedOrigins: [site.origin, ...(isProd ? [] : ["http://localhost:8080", "http://127.0.0.1:8080"])],

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    autoSignIn: true,
    // Sem provedor de e-mail configurado não há como verificar nem recuperar senha.
    requireEmailVerification: false,
  },

  ...(googleEnabled ? { socialProviders: { google: { clientId: googleId as string, clientSecret: googleSecret as string } } } : {}),

  // Ligar contas por e-mail igual permitiria "pré-sequestro": alguém cria conta com o e-mail da
  // vítima (sem verificação) e depois a vítima entra com o Google e herda a senha do atacante.
  account: { accountLinking: { enabled: false } },

  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    cookieCache: { enabled: true, maxAge: 300 },
  },

  // Em produção o limite fica no banco (a memória de um servidor serverless não é compartilhada).
  rateLimit: {
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 3 },
      "/sign-in/anonymous": { window: 60, max: 10 },
    },
  },

  plugins: [
    anonymous({ emailDomainName: "visitante.linterna.invalid", generateName: () => "Visitante" }),
    passkey({
      rpID: site.hostname,
      rpName: "Linterna",
      origin: site.origin,
      // Biometria do próprio aparelho, exigida, e credencial "descobrível" (entra sem digitar e-mail).
      authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "required", userVerification: "required" },
    }),
    // Precisa ser o último: leva os cookies do Better Auth para as respostas do TanStack Start.
    tanstackStartCookies(),
  ],
});
