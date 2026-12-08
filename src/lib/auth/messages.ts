/** Mensagens de autenticação em português e validação do formulário. Sem dependências: testável sem navegador. */

export type AuthErrorLike = { code?: string; message?: string; status?: number } | null | undefined;

const BY_CODE: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "E-mail ou senha incorretos.",
  INVALID_PASSWORD: "E-mail ou senha incorretos.",
  INVALID_EMAIL: "Digite um e-mail válido.",
  USER_ALREADY_EXISTS: "Já existe uma conta com este e-mail. Use a aba Entrar.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Já existe uma conta com este e-mail. Use a aba Entrar.",
  PASSWORD_TOO_SHORT: "A senha precisa ter pelo menos 8 caracteres.",
  PASSWORD_TOO_LONG: "A senha é longa demais (máximo de 128 caracteres).",
  EMAIL_NOT_VERIFIED: "Confirme seu e-mail antes de entrar.",
  AUTH_CANCELLED: "Cancelado. Tente de novo ou use outra forma de entrar.",
  PASSKEY_NOT_FOUND: "Nenhuma digital ou rosto ativado para esta conta neste aparelho. Entre de outra forma e ative nos Ajustes.",
  CHALLENGE_NOT_FOUND: "A verificação expirou. Tente de novo.",
  AUTHENTICATION_FAILED: "Não foi possível confirmar sua digital ou rosto. Tente de novo.",
  FAILED_TO_VERIFY_REGISTRATION: "Não foi possível ativar a digital ou o rosto neste aparelho.",
  PREVIOUSLY_REGISTERED: "Esta digital ou rosto já está ativada neste aparelho.",
};

const FALLBACK = "Não foi possível concluir. Tente de novo.";

export function authErrorMessage(error: AuthErrorLike, fallback = FALLBACK): string {
  if (!error) return fallback;
  if (error.status === 429 || error.code === "TOO_MANY_REQUESTS") {
    return "Muitas tentativas. Espere um minuto e tente de novo.";
  }
  if (error.code && BY_CODE[error.code]) return BY_CODE[error.code];
  // O navegador cancela o diálogo de biometria lançando NotAllowedError.
  if (/NotAllowedError|cancel/i.test(error.message ?? "")) return BY_CODE.AUTH_CANCELLED;
  return fallback;
}

/** Erros que voltam do Google pela URL (?error=...). */
export function oauthErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  const key = code.toLowerCase();
  if (key === "account_not_linked") return "Este e-mail já tem uma conta com senha. Entre com e-mail e senha.";
  if (key === "access_denied") return "Login com o Google cancelado.";
  return "Não foi possível entrar com o Google. Tente de novo.";
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type Credentials = { mode: "entrar" | "criar"; name: string; email: string; password: string };

/** Validação antes de ir ao servidor. Devolve a mensagem ou null. */
export function validateCredentials({ mode, name, email, password }: Credentials): string | null {
  if (mode === "criar" && name.trim().length < 2) return "Digite seu nome.";
  if (!EMAIL.test(email.trim())) return "Digite um e-mail válido.";
  if (!password) return "Digite a senha.";
  if (mode === "criar" && password.length < 8) return "A senha precisa ter pelo menos 8 caracteres.";
  if (password.length > 128) return "A senha é longa demais (máximo de 128 caracteres).";
  return null;
}
