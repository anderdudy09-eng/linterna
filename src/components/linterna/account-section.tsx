import { useEffect, useState } from "react";
import { Fingerprint, LogOut } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage } from "@/lib/auth/messages";

type Notice = { kind: "ok" | "erro"; text: string } | null;
type Pending = null | "passkey" | "sair";

/** Conta, digital/rosto e saída. Fica no topo dos Ajustes. */
export function AccountSection() {
  const { data: session } = authClient.useSession();
  const user = session?.user;
  const guest = user?.isAnonymous === true;
  const [notice, setNotice] = useState<Notice>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [passkeys, setPasskeys] = useState<number | null>(null);

  const userId = user?.id;

  const refreshPasskeys = () =>
    authClient.passkey
      .listUserPasskeys()
      .then((res) => setPasskeys(res.data?.length ?? 0))
      .catch(() => setPasskeys(null));

  useEffect(() => {
    if (!userId || guest) return;
    void authClient.passkey
      .listUserPasskeys()
      .then((res) => setPasskeys(res.data?.length ?? 0))
      .catch(() => setPasskeys(null));
  }, [userId, guest]);

  const enableBiometrics = async () => {
    if (pending) return;
    setPending("passkey");
    setNotice(null);
    try {
      const res = await authClient.passkey.addPasskey({ name: "Este aparelho" });
      if (res?.error) setNotice({ kind: "erro", text: authErrorMessage(res.error) });
      else {
        setNotice({ kind: "ok", text: "Pronto. Na próxima vez, entre com digital ou rosto neste aparelho." });
        void refreshPasskeys();
      }
    } catch (caught) {
      setNotice({ kind: "erro", text: authErrorMessage({ message: caught instanceof Error ? `${caught.name}: ${caught.message}` : "" }) });
    } finally {
      setPending(null);
    }
  };

  const leave = async () => {
    if (pending) return;
    setPending("sair");
    try {
      await authClient.signOut();
    } finally {
      setPending(null);
    }
  };

  if (!user) return null;

  return (
    <section aria-labelledby="conta-titulo" className="mt-4 rounded-lg border border-line bg-bg p-4">
      <h3 id="conta-titulo" className="text-sm font-semibold">Conta</h3>
      {guest ? (
        <p className="mt-1 text-sm text-pretty text-muted">
          Você está como visitante. Crie uma conta para entrar com senha, Google ou digital e rosto.
        </p>
      ) : (
        <p className="mt-1 text-sm break-words text-muted">
          {user.name} · {user.email}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {guest ? null : (
          <button type="button" className="btn btn-secondary" aria-busy={pending === "passkey"} disabled={pending !== null} onClick={() => void enableBiometrics()}>
            <Fingerprint />
            Ativar digital ou rosto
          </button>
        )}
        <button type="button" className="btn btn-ghost" aria-busy={pending === "sair"} disabled={pending !== null} onClick={() => void leave()}>
          <LogOut />
          {guest ? "Criar conta ou entrar" : "Sair"}
        </button>
      </div>
      {!guest && passkeys !== null ? (
        <p className="mt-2 text-xs text-muted">
          {passkeys === 0 ? "Digital ou rosto ainda não ativado." : `Digital ou rosto ativado em ${passkeys} ${passkeys === 1 ? "aparelho" : "aparelhos"}.`}
        </p>
      ) : null}
      {notice ? (
        <p role={notice.kind === "erro" ? "alert" : "status"} className={`mt-2 text-sm ${notice.kind === "erro" ? "text-rec-fg" : "text-ok"}`}>
          {notice.text}
        </p>
      ) : null}
    </section>
  );
}
