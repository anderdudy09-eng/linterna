import assert from "node:assert/strict";
import test from "node:test";
import { authErrorMessage, oauthErrorMessage, validateCredentials } from "./messages.ts";

test("erros conhecidos viram português", () => {
  assert.equal(authErrorMessage({ code: "INVALID_EMAIL_OR_PASSWORD" }), "E-mail ou senha incorretos.");
  assert.match(authErrorMessage({ code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" }), /Já existe uma conta/);
  assert.match(authErrorMessage({ code: "PASSWORD_TOO_SHORT" }), /8 caracteres/);
  assert.match(authErrorMessage({ code: "AUTH_CANCELLED" }), /Cancelado/);
});

test("limite de tentativas e cancelamento da biometria", () => {
  assert.match(authErrorMessage({ status: 429 }), /Muitas tentativas/);
  assert.match(authErrorMessage({ code: "TOO_MANY_REQUESTS" }), /Muitas tentativas/);
  assert.match(authErrorMessage({ message: "NotAllowedError: The operation either timed out or was not allowed" }), /Cancelado/);
});

test("erro desconhecido nunca repassa texto cru do servidor", () => {
  const out = authErrorMessage({ code: "ALGO_NOVO", message: "SQL error at table user" });
  assert.equal(out.includes("SQL"), false);
  assert.match(out, /Tente de novo/);
  assert.match(authErrorMessage(null), /Tente de novo/);
});

test("erros do Google na URL", () => {
  assert.match(oauthErrorMessage("account_not_linked") ?? "", /conta com senha/);
  assert.match(oauthErrorMessage("access_denied") ?? "", /cancelado/);
  assert.match(oauthErrorMessage("qualquer_outro") ?? "", /Google/);
  assert.equal(oauthErrorMessage(null), null);
  assert.equal(oauthErrorMessage(""), null);
});

test("validação do formulário", () => {
  const ok = { mode: "criar" as const, name: "Ana", email: "ana@exemplo.com", password: "12345678" };
  assert.equal(validateCredentials(ok), null);
  assert.match(validateCredentials({ ...ok, name: " " }) ?? "", /nome/);
  assert.match(validateCredentials({ ...ok, email: "ana@" }) ?? "", /e-mail/);
  assert.match(validateCredentials({ ...ok, password: "1234567" }) ?? "", /8 caracteres/);
  assert.match(validateCredentials({ ...ok, password: "" }) ?? "", /senha/);
  assert.match(validateCredentials({ ...ok, password: "x".repeat(129) }) ?? "", /longa demais/);
  // Entrar não exige nome nem tamanho mínimo (contas antigas podem ter outra regra).
  assert.equal(validateCredentials({ mode: "entrar", name: "", email: "ana@exemplo.com", password: "curta" }), null);
});
