import { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  Bell,
  CircleHelp,
  Crown,
  FileText,
  FlipHorizontal2,
  Mic,
  Monitor,
  Plus,
  Settings,
  Sparkles,
  SunMedium,
  UserRound,
  Video,
  X,
  Zap,
} from "lucide-react";
import { useActiveScript, useStudio } from "@/lib/linterna/store";
import { AccountSection } from "./account-section";
import { AuthGate } from "./auth-screen";
import { storageRoom } from "@/lib/linterna/storage";
import type { ReadMode, RollMode, Screen } from "@/lib/linterna/types";
import { Editor } from "./editor";
import { Home } from "./home";
import { Library as LibraryView } from "./library";
import { Record } from "./record";
import { Stage } from "./stage";
import { Studio } from "./studio";
import { Takes } from "./takes";
import { downloadText, Mark } from "./ui";

const NAV: { id: Screen; label: string; icon: typeof FileText }[] = [
  { id: "home", label: "Início", icon: SunMedium },
  { id: "library", label: "Biblioteca", icon: FileText },
  { id: "editor", label: "Editor", icon: Monitor },
  { id: "stage", label: "Palco", icon: Monitor },
  { id: "record", label: "Gravação", icon: Mic },
  { id: "studio", label: "IA Studio", icon: Sparkles },
  { id: "takes", label: "Takes", icon: BarChart3 },
];

const CONTRAST: { id: ReadMode; label: string }[] = [
  { id: "ink", label: "Normal" },
  { id: "hc", label: "Alto" },
  { id: "paper", label: "Papel" },
  { id: "amber", label: "Âmbar" },
];

const ROLL: { id: RollMode; label: string }[] = [
  { id: "manual", label: "Manual" },
  { id: "roll", label: "Ritmo" },
  { id: "voice", label: "Voz" },
];

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

/** Portão de autenticação: o estúdio só aparece com sessão (conta ou visitante). */
export function LinternaApp() {
  return (
    <AuthGate>
      <LinternaShell />
    </AuthGate>
  );
}

function LinternaShell() {
  const ready = useStudio((s) => s.ready);
  const boot = useStudio((s) => s.boot);
  const screen = useStudio((s) => s.screen);
  const setScreen = useStudio((s) => s.setScreen);
  const warning = useStudio((s) => s.storageWarning);
  const persist = useStudio((s) => s.persist);
  const scripts = useStudio((s) => s.scripts);
  const activeId = useStudio((s) => s.activeScriptId);
  const setActive = useStudio((s) => s.setActive);
  const createScript = useStudio((s) => s.createScript);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [openIds, setOpenIds] = useState<string[]>([]);

  useEffect(() => {
    void boot();
  }, [boot]);

  useEffect(() => {
    if (!activeId) return;
    setOpenIds((current) => (current.includes(activeId) ? current : [activeId, ...current].slice(0, 6)));
  }, [activeId]);

  const immersive = screen === "stage" || screen === "record";
  const studioHome = screen === "library" || screen === "editor";
  const tabs = openIds.map((id) => scripts.find((script) => script.id === id)).filter((script) => script != null);
  const persistLabel = persist === "error" ? "Falha ao salvar" : persist === "saving" ? "Salvando neste aparelho…" : "Sistema pronto para gravar";

  const openScript = (id: string) => {
    setActive(id);
    setScreen("editor");
  };

  return (
    <div className="flex h-dvh flex-col bg-bg text-fg">
      {immersive ? null : (
        <header className="flex items-center gap-3 border-b border-line bg-bg px-3 py-2.5 md:px-4">
          <Mark className="size-9" />
          <div className="hidden leading-tight sm:block">
            <p className="text-sm font-semibold tracking-tight">Linterna</p>
            <p className="text-[11px] text-muted">Teleprompter Pro</p>
          </div>
          <span className="mx-1 hidden h-7 w-px bg-amber md:block" />
          <div className="min-w-0">
            <p className="text-xl font-semibold tracking-tight md:text-2xl">Estúdio</p>
            <p className="hidden items-center gap-1.5 text-xs text-muted sm:flex">
              <SunMedium className="size-3.5 text-amber" />
              {greeting()}, vamos gravar?
            </p>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Avisos" title="Avisos" aria-expanded={note === "avisos"} onClick={() => setNote(note === "avisos" ? null : "avisos")}>
              <Bell className="size-4" />
            </button>
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Ajuda" title="Ajuda" aria-expanded={note === "ajuda"} onClick={() => setNote(note === "ajuda" ? null : "ajuda")}>
              <CircleHelp className="size-4" />
            </button>
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Ajustes e backup" title="Ajustes e backup" aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}>
              <Settings className="size-4" />
            </button>
            <button type="button" className="btn btn-secondary btn-icon ml-1 rounded-full text-amber ring-2 ring-amber/70" aria-label="Minha conta" title="Minha conta" aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}>
              <UserRound className="size-4" />
            </button>
            <button type="button" className="btn btn-primary ml-1 hidden sm:inline-flex" onClick={() => createScript()}>
              <Plus className="size-4" />
              Novo roteiro
            </button>
          </div>
        </header>
      )}
      {note && !immersive ? (
        <p className="border-b border-line bg-surface px-4 py-2 text-sm text-muted">
          {note === "avisos"
            ? "Nenhum aviso. O roteiro fica salvo neste aparelho."
            : "Escreva no centro, ajuste o palco à direita e use Palco ou Iniciar gravação. O texto no vídeo não entra no arquivo."}
        </p>
      ) : null}
      {!ready ? (
        <main className="flex flex-1 items-center justify-center px-6">
          <div>
            <Mark className="size-12" />
            <h1 className="mt-4 text-2xl font-semibold">Linterna</h1>
            <p className="mt-2 text-sm text-muted">Abrindo o estúdio…</p>
          </div>
        </main>
      ) : immersive ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          {screen === "stage" ? <Stage /> : <Record />}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <aside className="hidden w-[112px] shrink-0 flex-col items-center gap-2 border-r border-line py-3 md:flex">
            {NAV.map((item) => {
              const Icon = item.icon;
              const on = screen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={item.id === "record" ? "Gravar" : item.label}
                  aria-current={on ? "page" : undefined}
                  onClick={() => setScreen(item.id)}
                  className={`flex w-[96px] flex-col items-center gap-1 rounded-2xl px-2 py-2.5 text-[11px] ${on ? "bg-surface-2 text-amber" : "text-muted hover:bg-surface hover:text-fg"}`}
                >
                  <Icon className="size-5" />
                  {item.label}
                </button>
              );
            })}
            <div className="mt-auto w-[96px] rounded-2xl border border-amber/40 bg-surface px-2 py-3 text-center">
              <Crown className="mx-auto size-4 text-amber" />
              <p className="mt-1 text-[11px] font-semibold">Upgrade</p>
              <p className="mt-1 text-[10px] leading-snug text-muted">Tudo deste aparelho continua seu.</p>
              <button type="button" className="btn btn-secondary btn-sm mt-2 w-full whitespace-nowrap px-1" onClick={() => setSettingsOpen(true)}>
                Saiba mais
              </button>
            </div>
          </aside>
          <div className="flex min-w-0 flex-1 flex-col">
            {studioHome ? (
              <div className="flex items-end gap-1 overflow-x-auto border-b border-line px-2 pt-2">
                {tabs.map((script) => {
                  const on = script.id === activeId && screen === "editor";
                  return (
                    <div key={script.id} className={`flex items-center rounded-t-lg border border-b-0 ${on ? "border-line bg-surface text-fg" : "border-transparent text-muted"}`}>
                      <button type="button" className="max-w-40 truncate px-3 py-2 text-sm" aria-current={on ? "page" : undefined} onClick={() => openScript(script.id)}>
                        {script.title || "Sem título"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon btn-sm mr-1"
                        aria-label={`Fechar aba ${script.title}`}
                        title="Fechar aba"
                        onClick={() => setOpenIds((current) => current.filter((id) => id !== script.id))}
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  );
                })}
                <button type="button" className="btn btn-ghost btn-icon btn-sm mb-1" aria-label="Novo roteiro" title="Novo roteiro" onClick={() => createScript()}>
                  <Plus className="size-4" />
                </button>
              </div>
            ) : null}
            <main className={`min-h-0 flex-1 overflow-y-auto ${studioHome ? "pb-4 md:pb-4" : "pb-24 md:pb-4"}`}>
              {warning ? <p className="px-4 pt-3 text-sm text-amber-fg">{warning}</p> : null}
              {screen === "home" ? <Home /> : null}
              {screen === "library" ? <LibraryView /> : null}
              {screen === "editor" ? <Editor /> : null}
              {screen === "studio" ? <Studio /> : null}
              {screen === "takes" ? <Takes /> : null}
            </main>
          </div>
          {studioHome ? (
            <aside className="hidden w-[300px] shrink-0 overflow-y-auto border-l border-line p-3 xl:block">
              <StageConfig onRecord={() => setScreen("record")} />
            </aside>
          ) : null}
        </div>
      )}
      {ready && !immersive ? (
        <footer className="hidden items-center gap-4 border-t border-line px-4 py-2 text-xs text-muted md:flex">
          <span className="inline-flex items-center gap-1.5 text-ok">
            <span className="size-2 rounded-full bg-ok" />
            {persistLabel}
          </span>
          <span className="ml-auto inline-flex items-center gap-1.5">
            <Monitor className="size-3.5" />
            Local
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Mic className="size-3.5" />
            Microfone: Padrão
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Video className="size-3.5" />
            Áudio: Padrão
          </span>
        </footer>
      ) : null}
      {ready && !immersive ? (
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur-sm md:hidden">
          <ul className="grid grid-cols-7">
            {NAV.map((item) => {
              const Icon = item.icon;
              const on = screen === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`flex min-h-16 w-full flex-col items-center justify-center gap-1 text-[10px] ${on ? "text-amber" : "text-muted"}`}
                    aria-label={item.id === "record" ? "Gravar" : item.label}
                    aria-current={on ? "page" : undefined}
                    onClick={() => setScreen(item.id)}
                  >
                    <Icon className="size-5" />
                    {item.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}
      {settingsOpen ? <SettingsSheet onClose={() => setSettingsOpen(false)} /> : null}
    </div>
  );
}

function StageConfig({ onRecord }: { onRecord: () => void }) {
  const settings = useStudio((s) => s.settings);
  const updateSettings = useStudio((s) => s.updateSettings);
  const script = useActiveScript();
  const patchScript = useStudio((s) => s.patchScript);
  const wpm = script?.wpm || settings.wpm;

  return (
    <section className="rounded-2xl border border-line bg-surface p-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Settings className="size-4 text-amber" />
        Configuração do palco
      </h2>
      <label className="mt-4 block text-xs text-muted">
        <span className="mb-1 flex items-center justify-between">
          <span className="inline-flex items-center gap-1 text-fg">
            <Zap className="size-3.5 text-amber" />
            Velocidade (WPM)
          </span>
          <span className="rounded-md bg-bg px-2 py-0.5 tabular-nums text-fg">{wpm}</span>
        </span>
        <input
          type="range"
          min={80}
          max={220}
          value={wpm}
          aria-label="Palavras por minuto"
          className="w-full accent-amber"
          onChange={(event) => {
            const value = Number(event.target.value);
            updateSettings({ wpm: value });
            if (script) patchScript(script.id, { wpm: value });
          }}
        />
      </label>
      <label className="mt-3 block text-xs text-muted">
        <span className="mb-1 flex items-center justify-between">
          <span className="inline-flex items-center gap-1 text-fg">Tamanho do texto</span>
          <span className="rounded-md bg-bg px-2 py-0.5 tabular-nums text-fg">{settings.fontPx}px</span>
        </span>
        <input
          type="range"
          min={24}
          max={96}
          value={settings.fontPx}
          aria-label="Tamanho do texto no palco"
          className="w-full accent-amber"
          onChange={(event) => updateSettings({ fontPx: Number(event.target.value) })}
        />
      </label>
      <div className="mt-3 flex items-center justify-between text-sm">
        <span className="inline-flex items-center gap-2">
          <FlipHorizontal2 className="size-4 text-muted" />
          Espelhamento
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={settings.mirrorX}
          aria-label="Espelhar o palco na horizontal"
          className={`relative h-6 w-11 shrink-0 rounded-full before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-[''] ${settings.mirrorX ? "bg-amber" : "bg-surface-2"}`}
          onClick={() => updateSettings({ mirrorX: !settings.mirrorX })}
        >
          <span className={`absolute top-0.5 size-5 rounded-full bg-white transition-all ${settings.mirrorX ? "left-5" : "left-0.5"}`} />
        </button>
      </div>
      <label className="mt-3 block text-sm">
        <span className="mb-1 block text-muted">Contraste</span>
        <select
          className="field mt-1"
          value={settings.readMode}
          aria-label="Contraste do palco"
          onChange={(event) => updateSettings({ readMode: event.target.value as ReadMode })}
        >
          {CONTRAST.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <p className="mt-3 text-sm text-muted">Modo de rolagem</p>
      <div className="mt-1 grid grid-cols-3 gap-1">
        {ROLL.map((item) => (
          <button
            key={item.id}
            type="button"
            className="btn btn-secondary px-2"
            aria-current={settings.rollMode === item.id ? "true" : undefined}
            onClick={() => updateSettings({ rollMode: item.id })}
          >
            {item.label}
          </button>
        ))}
      </div>
      <CameraPeek />
      <button type="button" className="btn btn-primary mt-3 w-full" onClick={onRecord}>
        <span className="size-2 rounded-full bg-rec" />
        Iniciar gravação
      </button>
    </section>
  );
}

function CameraPeek() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let dead = false;
    const devices = navigator.mediaDevices;
    if (!devices?.getUserMedia) return;
    void devices
      .getUserMedia({ video: { facingMode: "user" }, audio: false })
      .then((next) => {
        if (dead) {
          next.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = next;
        const video = videoRef.current;
        if (video) {
          video.srcObject = next;
          void video.play().catch(() => undefined);
        }
        setOn(true);
      })
      .catch(() => setOn(false));
    return () => {
      dead = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <div className="relative mt-3 aspect-video overflow-hidden rounded-xl bg-black">
      <video ref={videoRef} muted playsInline className="h-full w-full object-cover" />
      <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[11px]">
        <span className={`size-2 rounded-full ${on ? "bg-ok" : "bg-muted"}`} />
        {on ? "Câmera ativa" : "Câmera inativa"}
      </span>
    </div>
  );
}

function SettingsSheet({ onClose }: { onClose: () => void }) {
  const exportBackup = useStudio((s) => s.exportBackup);
  const importBackup = useStudio((s) => s.importBackup);
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [room, setRoom] = useState<string | null>(null);
  const [install, setInstall] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    void storageRoom().then((value) => {
      if (!value?.quota) return;
      const mb = (n: number) => Math.round(n / (1024 * 1024));
      setRoom(`Espaço neste aparelho: ${mb(value.used)} de ${mb(value.quota)} MB.`);
    });
  }, []);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstall(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-bg/80 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="ajustes-titulo">
      <div className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-t-lg border border-line bg-surface p-5 sm:rounded-lg">
        <h2 id="ajustes-titulo" className="text-xl font-semibold">Ajustes</h2>
        <AccountSection />
        <p className="mt-2 text-sm text-pretty text-muted">
          O backup inclui projetos, roteiros, pastas e versões de texto. Não inclui gravações nem os ajustes do palco. O vídeo continua só neste aparelho.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => downloadText(`linterna-backup-${new Date().toISOString().slice(0, 10)}.json`, exportBackup(), "application/json")}
          >
            Exportar backup
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => fileRef.current?.click()}>
            Importar backup
          </button>
          <input
            ref={fileRef}
            hidden
            type="file"
            accept="application/json,.json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void file.text().then((raw) => {
                try {
                  importBackup(raw, "merge");
                  setMessage("Backup incorporado. Roteiros com o mesmo identificador foram mantidos.");
                } catch (err) {
                  setMessage(err instanceof Error ? err.message : "Falha ao importar.");
                }
              });
            }}
          />
        </div>
        {room ? <p className="mt-3 text-sm text-muted">{room}</p> : null}
        {message ? <p className="mt-3 text-sm">{message}</p> : null}
        <div className="mt-5 border-t border-line pt-4 text-sm text-pretty text-muted">
          <p>No Android, o Chrome instala a Linterna na tela inicial. Pedais que imitam teclado (setas, Page Up/Down, espaço) funcionam no palco. Bluetooth proprietário não.</p>
          {install ? (
            <button
              type="button"
              className="btn btn-secondary mt-3"
              onClick={() => {
                void install.prompt();
                setInstall(null);
              }}
            >
              Instalar
            </button>
          ) : null}
          <p className="mt-3">Equipe, permissões e nuvem exigem conta. Sem isso, um banco compartilhado vazaria roteiro de todo mundo. Não entra nesta versão.</p>
        </div>
        <button type="button" className="btn btn-ghost mt-4" onClick={onClose}>
          Fechar
        </button>
      </div>
    </div>
  );
}

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
};
