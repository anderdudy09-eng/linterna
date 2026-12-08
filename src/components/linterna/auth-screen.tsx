import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Eye, EyeOff, Fingerprint } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { getAuthConfig } from "@/lib/auth/config.functions";
import { authErrorMessage, oauthErrorMessage, validateCredentials } from "@/lib/auth/messages";
import { Mark } from "./ui";

type Mode = "entrar" | "criar";
type Busy = null | "form" | "passkey" | "google" | "guest";

/** Mostra o app só com sessão (conta ou visitante). Antes disso, splash e depois a tela de entrada. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { data: session, isPending } = authClient.useSession();
  if (isPending) {
    return (
      <div className="grid h-dvh place-items-center bg-bg text-fg" role="status" aria-live="polite">
        <div className="flex flex-col items-center gap-3">
          <Mark className="size-12" />
          <p className="text-sm text-muted">Carregando…</p>
        </div>
      </div>
    );
  }
  if (!session) return <AuthScreen />;
  return <>{children}</>;
}

function GoogleG() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.81z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4.01-3.1z" />
      <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0A12 12 0 0 0 1.28 6.61l4.01 3.1C6.23 6.88 8.88 4.77 12 4.77z" />
    </svg>
  );
}

function AuthScreen() {
  const [mode, setMode] = useState<Mode>("entrar");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [google, setGoogle] = useState(false);
  const [biometrics, setBiometrics] = useState<boolean | null>(null);

  useEffect(() => {
    void getAuthConfig()
      .then((config) => setGoogle(config.google))
      .catch(() => setGoogle(false));
    const supported = typeof window !== "undefined" && "PublicKeyCredential" in window;
    if (!supported) return setBiometrics(false);
    void PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
      .then(setBiometrics)
      .catch(() => setBiometrics(false));
    // Volta do Google com erro (?error=...): mostra e limpa a URL.
    const params = new URLSearchParams(window.location.search);
    const fromGoogle = oauthErrorMessage(params.get("error"));
    if (fromGoogle) {
      setError(fromGoogle);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  const run = async (kind: Exclude<Busy, null>, action: () => Promise<{ error?: { code?: string; message?: string; status?: number } | null } | void>) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try {
      const result = await action();
      if (result && result.error) setError(authErrorMessage(result.error));
    } catch (caught) {
      setError(authErrorMessage({ message: caught instanceof Error ? `${caught.name}: ${caught.message}` : "" }));
    } finally {
      setBusy(null);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const invalid = validateCredentials({ mode, name, email, password });
    if (invalid) return setError(invalid);
    void run("form", () =>
      mode === "criar"
        ? authClient.signUp.email({ name: name.trim(), email: email.trim(), password })
        : authClient.signIn.email({ email: email.trim(), password }),
    );
  };

  const creating = mode === "criar";

  return (
    <main className="flex min-h-dvh items-center justify-center overflow-y-auto bg-bg px-4 py-8 text-fg">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">
          <Mark className="size-11" />
          <div className="leading-tight">
            <h1 className="text-2xl font-semibold tracking-tight">Linterna</h1>
            <p className="text-sm text-muted">Teleprompter de estúdio</p>
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface p-5">
          <div role="group" aria-label="Escolha entre entrar e criar conta" className="mb-4 grid grid-cols-2 gap-1 rounded-lg border border-line bg-bg p-1">
            <button type="button" className="btn btn-ghost" aria-pressed={!creating} onClick={() => switchMode("entrar")}>
              Entrar
            </button>
            <button type="button" className="btn btn-ghost" aria-pressed={creating} onClick={() => switchMode("criar")}>
              Criar conta
            </button>
          </div>

          <form onSubmit={submit} noValidate className="flex flex-col gap-3">
            {creating ? (
              <div>
                <label htmlFor="auth-nome" className="mb-1 block text-sm text-muted">Nome</label>
                <input id="auth-nome" className="field" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
              </div>
            ) : null}
            <div>
              <label htmlFor="auth-email" className="mb-1 block text-sm text-muted">E-mail</label>
              <input
                id="auth-email"
                className="field"
                type="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username webauthn"
                autoCapitalize="none"
                spellCheck={false}
                required
              />
            </div>
            <div>
              <label htmlFor="auth-senha" className="mb-1 block text-sm text-muted">Senha</label>
              <div className="relative">
                <input
                  id="auth-senha"
                  className="field pr-11"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={creating ? "new-password" : "current-password"}
                  aria-describedby={creating ? "auth-senha-dica" : undefined}
                  required
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-icon btn-sm absolute top-1/2 right-1 -translate-y-1/2"
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  title={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? <EyeOff /> : <Eye />}
                </button>
              </div>
              {creating ? (
                <p id="auth-senha-dica" className="mt-1 text-xs text-muted">Mínimo de 8 caracteres.</p>
              ) : null}
            </div>

            {error ? (
              <p role="alert" className="rounded-lg border border-rec/40 bg-rec/10 px-3 py-2 text-sm text-rec-fg">
                {error}
              </p>
            ) : null}

            <button type="submit" className="btn btn-primary w-full" aria-busy={busy === "form"} disabled={busy !== null}>
              {creating ? "Criar conta" : "Entrar"}
            </button>
          </form>

          <div className="my-4 flex items-center gap-3 text-xs text-muted" aria-hidden="true">
            <span className="h-px flex-1 bg-line" />
            ou
            <span className="h-px flex-1 bg-line" />
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              className="btn btn-secondary w-full"
              disabled={busy !== null || biometrics === false}
              aria-busy={busy === "passkey"}
              title={biometrics === false ? "Este aparelho ou navegador não oferece digital ou rosto." : undefined}
              onClick={() => void run("passkey", () => authClient.signIn.passkey())}
            >
              <Fingerprint />
              Entrar com digital ou rosto
            </button>
            {biometrics === false ? (
              <p className="text-xs text-muted">Este aparelho ou navegador não oferece digital ou rosto.</p>
            ) : (
              <p className="text-xs text-muted">Vale para contas que ativaram nos Ajustes, neste aparelho.</p>
            )}

            {google ? (
              <button
                type="button"
                className="btn btn-secondary w-full"
                disabled={busy !== null}
                aria-busy={busy === "google"}
                onClick={() => void run("google", () => authClient.signIn.social({ provider: "google", callbackURL: "/", errorCallbackURL: "/" }))}
              >
                <GoogleG />
                Continuar com o Google
              </button>
            ) : null}

            <button
              type="button"
              className="btn btn-ghost w-full"
              disabled={busy !== null}
              aria-busy={busy === "guest"}
              onClick={() => void run("guest", () => authClient.signIn.anonymous())}
            >
              Entrar como visitante
            </button>
          </div>
        </div>

        <p className="mt-4 text-center text-xs text-pretty text-muted">
          Seus roteiros e gravações ficam neste aparelho. A conta identifica você no uso da IA.
        </p>
      </div>
    </main>
  );
}
