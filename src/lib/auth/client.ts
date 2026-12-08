import { passkeyClient } from "@better-auth/passkey/client";
import { anonymousClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/** Cliente de autenticação (navegador). Mesma origem: não precisa de baseURL. */
export const authClient = createAuthClient({ plugins: [anonymousClient(), passkeyClient()] });
