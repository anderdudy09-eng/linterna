import { Clapperboard, FilePlus2, FolderOpen, Sparkles, Video } from "lucide-react";
import { useStudio } from "@/lib/linterna/store";

export function Home() {
  const projects = useStudio((s) => s.projects);
  const scripts = useStudio((s) => s.scripts);
  const takes = useStudio((s) => s.takes);
  const createScript = useStudio((s) => s.createScript);
  const setScreen = useStudio((s) => s.setScreen);
  const setActive = useStudio((s) => s.setActive);
  const recent = [...scripts].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3);

  return (
    <div className="flex flex-col gap-4 px-3 py-4 md:px-5">
      <section className="overflow-hidden rounded-2xl border border-amber/40 bg-[radial-gradient(circle_at_top_right,#3a2a12,transparent_42%),linear-gradient(160deg,#141820,#0c0e13)] p-5 md:p-7">
        <p className="text-xs font-semibold tracking-[0.16em] text-amber uppercase">Dashboard</p>
        <h1 className="mt-2 max-w-xl text-3xl font-semibold text-balance md:text-4xl">
          Transforme suas ideias em vídeos incríveis!
        </h1>
        <p className="mt-2 max-w-lg text-sm text-pretty text-muted">
          Roteiros, teleprompter, gravação e IA, tudo neste aparelho.
        </p>
        <button type="button" className="btn btn-primary mt-5" onClick={() => createScript()}>
          Começar agora
        </button>
      </section>

      <section className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label="Projetos" value={String(projects.length)} />
        <Stat label="Roteiros" value={String(scripts.length)} />
        <Stat label="Gravações" value={String(takes.length)} />
        <Stat label="Onde fica" value="Aqui" />
      </section>

      <section>
        <h2 className="text-sm font-semibold">Acesso rápido</h2>
        <div className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Quick tone="bg-[#1d4ed8]" icon={FilePlus2} title="Novo roteiro" text="Comece do zero" onClick={() => createScript()} />
          <Quick tone="bg-[#0f766e]" icon={Sparkles} title="Assistente de IA" text="Crie, resuma e melhore" onClick={() => setScreen("studio")} />
          <Quick tone="bg-[#5b21b6]" icon={Video} title="Gravar vídeo" text="Com teleprompter" onClick={() => setScreen("record")} />
          <Quick tone="bg-[#a16207]" icon={Clapperboard} title="Meus takes" text="Gerencie as gravações" onClick={() => setScreen("takes")} />
        </div>
      </section>

      <section>
        <h2 className="text-sm font-semibold">Recentes</h2>
        <div className="mt-2 grid gap-2 md:grid-cols-3">
          {recent.map((script) => (
            <button
              key={script.id}
              type="button"
              className="rounded-2xl border border-line bg-surface p-4 text-left hover:border-amber/60"
              onClick={() => {
                setActive(script.id);
                setScreen("editor");
              }}
            >
              <FolderOpen className="size-4 text-amber" />
              <span className="mt-3 block font-semibold">{script.title}</span>
              <span className="mt-1 block text-xs text-muted">{script.folder || "Sem pasta"}</span>
            </button>
          ))}
          {recent.length === 0 ? <p className="text-sm text-muted">Nenhum roteiro ainda.</p> : null}
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-3 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function Quick({
  tone,
  icon: Icon,
  title,
  text,
  onClick,
}: {
  tone: string;
  icon: typeof FilePlus2;
  title: string;
  text: string;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className={`rounded-2xl ${tone} px-3 py-4 text-left text-white`}>
      <Icon className="size-5" />
      <span className="mt-3 block text-sm font-semibold">{title}</span>
      <span className="mt-1 block text-xs text-white/80">{text}</span>
    </button>
  );
}
