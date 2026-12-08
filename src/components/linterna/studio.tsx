import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Sparkles } from "lucide-react";
import { assistScript } from "@/lib/linterna/ai.functions";
import { useActiveScript, useStudio } from "@/lib/linterna/store";
import { formatClock, scriptStats } from "@/lib/linterna/text";

const ACTIONS: { id: string; label: string; needs?: "tone" | "minutes" | "lang" }[] = [
  { id: "generate", label: "Gerar roteiro" },
  { id: "natural", label: "Fala natural" },
  { id: "youtube", label: "YouTube" },
  { id: "tiktok", label: "TikTok" },
  { id: "instagram", label: "Instagram" },
  { id: "talk", label: "Apresentação" },
  { id: "tone", label: "Mudar tom", needs: "tone" },
  { id: "summary", label: "Resumir" },
  { id: "grammar", label: "Gramática" },
  { id: "duration", label: "Caber no tempo", needs: "minutes" },
  { id: "translate", label: "Traduzir", needs: "lang" },
  { id: "pauses", label: "Sugerir pausas" },
];

const TONES = ["conversa", "autoridade", "didático", "íntimo", "urgente", "institucional"];

function localPauses(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const current = lines[i].trim();
    const next = lines[i + 1]?.trim() ?? "";
    if (current.length > 48 && /[.!?…]$/.test(current) && !next.startsWith("[pausa")) {
      out.push("[pausa 0.8]");
    }
  }
  return out.join("\n");
}

export function Studio() {
  const script = useActiveScript();
  const setScreen = useStudio((s) => s.setScreen);
  const setText = useStudio((s) => s.setText);
  const saveVersion = useStudio((s) => s.saveVersion);
  const report = useStudio((s) => s.lastReport);
  const settings = useStudio((s) => s.settings);
  const ask = useServerFn(assistScript);
  const [tone, setTone] = useState(TONES[0]);
  const [minutes, setMinutes] = useState(1);
  const [lang, setLang] = useState("inglês");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [target, setTarget] = useState(60);

  const stats = scriptStats(script?.text ?? "", script?.wpm || settings.wpm);
  const budget = Math.round(((script?.wpm || settings.wpm) * target) / 60);
  const delta = stats.wordCount - budget;

  const run = async (action: string) => {
    if (!script?.text.trim()) {
      setError("Escreva o material no roteiro antes.");
      setScreen("editor");
      return;
    }
    setBusy(action);
    setError(null);
    try {
      const result = await ask({
        data: { action, text: script.text, tone, minutes, lang },
      });
      if (!result.ok) setError(result.error);
      else setDraft(result.text);
    } catch {
      setError("A IA não respondeu. Tente de novo em instantes.");
    } finally {
      setBusy(null);
    }
  };

  const applyDraft = () => {
    if (!script || !draft.trim()) return;
    saveVersion(script.id, "Antes da IA");
    setText(script.id, draft.trim());
    setDraft("");
    setScreen("editor");
  };

  return (
    <div className="flex w-full flex-col gap-5 px-3 py-4 md:px-5">
      <div>
        <p className="text-xs font-semibold tracking-[0.18em] text-amber uppercase">IA Studio</p>
        <h1 className="mt-1 text-3xl font-semibold text-balance">Assistente de IA</h1>
        <p className="mt-2 text-sm text-pretty text-muted">
          {script ? `Material ativo: ${script.title}.` : "Abra um roteiro para a IA trabalhar em cima dele."} Nada é aplicado sem você confirmar. A versão atual vira histórico.
        </p>
      </div>

      <section className="rounded-lg border border-line bg-surface p-4">
        <h2 className="text-sm font-semibold">Leitura local</h2>
        <p className="mt-2 text-sm tabular-nums text-muted">
          {stats.wordCount} palavras · {formatClock(stats.seconds)} em {script?.wpm || settings.wpm} wpm · {stats.hard.length} palavras difíceis
        </p>
        <label className="mt-3 flex items-center gap-3 text-sm">
          <span className="text-muted">Meta</span>
          <input
            type="range"
            min={15}
            max={600}
            value={target}
            onChange={(e) => setTarget(Number(e.target.value))}
            className="w-full accent-amber"
            aria-label="Duração alvo em segundos"
          />
          <span className="w-16 tabular-nums">{target}s</span>
        </label>
        <p className="mt-2 text-sm text-pretty">
          {delta > 0
            ? `${delta} palavras acima da meta. Corte ou peça para a IA encurtar.`
            : `${Math.abs(delta)} palavras de folga na meta.`}
        </p>
        {script ? (
          <button
            type="button"
            className="btn btn-secondary mt-3"
            onClick={() => {
              saveVersion(script.id, "Antes das pausas");
              setText(script.id, localPauses(script.text));
            }}
          >
            Inserir pausas nos pontos finais
          </button>
        ) : null}
      </section>

      {report && report.scriptId === script?.id ? (
        <section className="rounded-lg border border-line bg-surface p-4">
          <h2 className="text-sm font-semibold">Última passagem de voz</h2>
          <p className="mt-2 text-sm tabular-nums text-muted">
            {report.wpm} wpm · clareza {Math.round(report.clarity * 100)}% · {report.stalls} travadas · {report.heard} tokens ouvidos
          </p>
          <p className="mt-2 text-sm text-pretty">{report.note}</p>
        </section>
      ) : (
        <p className="text-sm text-muted">Grave uma passagem no modo Voz do palco para ver ritmo, clareza e vícios de fala.</p>
      )}

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {ACTIONS.map((action) => (
          <button
            key={action.id}
            type="button"
            className="rounded-2xl border border-line bg-surface px-3 py-4 text-left text-sm font-semibold hover:border-amber/70 disabled:cursor-not-allowed disabled:opacity-45"
            disabled={!!busy || !script}
            aria-busy={busy === action.id}
            onClick={() => void run(action.id)}
          >
            <Sparkles className={`mb-3 size-4 text-amber ${busy === action.id ? "animate-spin" : ""}`} />
            {action.label}
          </button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-sm text-muted">
          Tom
          <select className="field mt-1" value={tone} onChange={(e) => setTone(e.target.value)}>
            {TONES.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <label className="text-sm text-muted">
          Minutos
          <input
            className="field mt-1"
            type="number"
            min={0.5}
            max={10}
            step={0.5}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
          />
        </label>
        <label className="text-sm text-muted">
          Traduzir para
          <input className="field mt-1" value={lang} onChange={(e) => setLang(e.target.value)} />
        </label>
      </div>
      {error ? <p className="text-sm text-rec">{error}</p> : null}
      {draft ? (
        <section className="rounded-lg border border-amber bg-surface p-4">
          <h2 className="text-sm font-semibold">Proposta</h2>
          <pre className="mt-3 max-h-80 overflow-auto font-sans text-sm leading-relaxed whitespace-pre-wrap">{draft}</pre>
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn btn-secondary" onClick={applyDraft}>
              Aplicar como nova versão
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setDraft("")}>
              Descartar
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
