/** Gera um segredo aleatório (32 bytes, base64) para o BETTER_AUTH_SECRET. Funciona no Windows, Mac e Linux. */
import { randomBytes } from "node:crypto";

console.log(randomBytes(32).toString("base64"));
