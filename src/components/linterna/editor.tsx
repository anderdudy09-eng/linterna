import { useMemo, useRef, useState } from "react";
import { ChevronLeft, Clapperboard, History, ScrollText } from "lucide-react";
import { useActiveScript, useStudio } from "@/lib/linterna/store";
import { formatClock, scriptStats } from "@/lib/linterna/text";
import { downloadText, slug } from "./ui";

function insertAt(source: string, start: number, end: number, snippet: string) {
  const next = `${source.slice(0, start)}${snippet}${source.slice(end)}`;
  const cursor = start + snippet.length;
  return { next, cursor };
}

export function Editor() {
  const script = useActiveScript();
  const setText = useStudio((s) => s.setText);
  const patchScript = useStudio((s) => s.patchScript);
  const saveVersion = useStudio((s) => s.saveVersion);
  const restoreVersion = useStudio((s) => s.restoreVersion);
  const setScreen = useStudio((s) => s.setScreen);
  const settings = useStudio((s) => s.settings);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const [tab, setTab] = useState<"texto" | "leitura">("texto");
  const [find, setFind] = useState("");
  const [label, setLabel] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const stats = useMemo(
    () => scriptStats(script?.text ?? "", script?.wpm || settings.wpm),
    [script?.text, script?.wpm, settings.wpm],
  );

  if (!script) {
    return (
      <div className="px-4 py-10">
        <button type="button" className="btn btn-secondary" onClick={() => setScreen("library")}>
          <ChevronLeft className="size-4" />
          Roteiros
        </button>
        <p className="mt-6 text-muted">Escolha um roteiro para editar.</p>
      </div>
    );
  }

  const put = (snippet: string) => {
    const area = areaRef.current;
    const start = area?.selectionStart ?? script.text.length;
    const end = area?.selectionEnd ?? start;
    const prefix = start > 0 && script.text[start - 1] !== "\n" ? "\n" : "";
    const { next, cursor } = insertAt(script.text, start, end, `${prefix}${snippet}\n`);
    setText(script.id, next);
    requestAnimationFrame(() => {
      area?.focus();
      area?.setSelectionRange(cursor, cursor);
    });
  };

  const hits = find.trim()
    ? script.text.toLowerCase().split(find.trim().toLowerCase()).length - 1
    : 0;

  return (
    <div className="flex w-full flex-col gap-3 px-3 py-3 md:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-ghost" onClick={() => setScreen("library")}>
          <ChevronLeft className="size-4" />
          Roteiros
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => setScreen("stage")}>
          <ScrollText className="size-4" />
          Palco
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => setScreen("record")}>
          <Clapperboard className="size-4" />
          Gravar
        </button>
      </div>

      <input
        className="field min-h-11 text-lg font-semibold"
        value={script.title}
        aria-label="Título"
        onChange={(e) => patchScript(script.id, { title: e.target.value })}
      />
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          className="field"
          value={script.folder}
          placeholder="Pasta"
          aria-label="Pasta"
          onChange={(e) => patchScript(script.id, { folder: e.target.value })}
        />
        <label className="flex items-center gap-3 rounded-lg border border-line bg-surface px-3">
          <span className="text-sm text-muted">WPM</span>
          <input
            type="range"
            min={80}
            max={220}
            value={script.wpm}
            aria-label="Palavras por minuto deste roteiro"
            onChange={(e) => patchScript(script.id, { wpm: Number(e.target.value) })}
            className="w-full accent-amber"
          />
          <span className="w-10 text-right text-sm tabular-nums">{script.wpm}</span>
        </label>
      </div>

      <p className="text-sm text-muted tabular-nums">
        {stats.wordCount} palavras · {formatClock(stats.seconds)} · {stats.sceneCount} cenas · {stats.pauseCount}{" "}
        pausas · {stats.noteCount} instruções ocultas · {stats.hard.length} palavras difíceis
      </p>

      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-line bg-surface px-2 py-1.5">
        <button type="button" className="btn btn-ghost btn-icon font-serif font-bold" onClick={() => put("## Nova cena")} title="Nova cena" aria-label="Nova cena">
          B
        </button>
        <button type="button" className="btn btn-ghost btn-icon italic" onClick={() => put("[[instrução que não é falada]]")} title="Instrução que não é falada" aria-label="Instrução que não é falada">
          I
        </button>
        <button type="button" className="btn btn-ghost btn-icon underline" onClick={() => put("{palavra difícil}")} title="Marcar palavra difícil" aria-label="Marcar palavra difícil">
          U
        </button>
        <span className="mx-1 h-5 w-px bg-line" />
        <button type="button" className="btn btn-ghost" aria-current={tab === "texto" ? "true" : undefined} onClick={() => setTab("texto")}>
          Texto
        </button>
        <button type="button" className="btn btn-ghost" aria-current={tab === "leitura" ? "true" : undefined} onClick={() => setTab("leitura")}>
          Leitura
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => put("[pausa 1]")}>
          Pausa
        </button>
        {stats.sceneCount >= 2 ? (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              const count = useStudio.getState().splitByScene(script.id);
              if (!count) return;
              setNotice(`${count} cenas viraram roteiros na mesma pasta. O original ficou intacto.`);
            }}
          >
            Separar cenas
          </button>
        ) : null}
        <span className="ml-auto flex items-center gap-3 px-2 text-xs text-muted tabular-nums">
          <span>{stats.wordCount} palavras</span>
          <span>≈ {formatClock(stats.seconds)}</span>
        </span>
      </div>
      {notice ? <p className="text-sm text-muted">{notice}</p> : null}

      <label className="flex items-center gap-3 text-sm text-muted">
        Busca no texto
        <input className="field" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Buscar no roteiro" />
        <span className="tabular-nums">{find.trim() ? `${hits} ocorrência(s)` : ""}</span>
      </label>

      {tab === "texto" ? (
        <textarea
          ref={areaRef}
          value={script.text}
          onChange={(e) => setText(script.id, e.target.value)}
          spellCheck
          className="field min-h-[46dvh] resize-y rounded-xl border-line bg-[#f7f4ee] py-4 text-lg leading-relaxed text-[#1c1612]"
          aria-label="Texto do roteiro"
          placeholder="Escreva como você fala. Uma ideia por linha."
        />
      ) : (
        <article className="min-h-64 rounded-lg border border-line bg-surface px-4 py-4 leading-relaxed">
          {stats.beats.length === 0 ? <p className="text-muted">O roteiro ainda está vazio.</p> : null}
          {stats.beats.map((beat) => {
            if (beat.kind === "scene")
              return (
                <h3 key={beat.id} className="mt-6 mb-2 text-xs font-semibold tracking-[0.16em] text-amber uppercase">
                  {beat.title}
                </h3>
              );
            if (beat.kind === "pause")
              return (
                <p key={beat.id} className="my-3 text-center text-sm text-muted">
                  pausa {String(beat.seconds).replace(".", ",")}s
                </p>
              );
            if (beat.kind === "note")
              return (
                <p key={beat.id} className="my-3 rounded-lg bg-surface-2 px-3 py-2 text-sm text-amber-fg">
                  Não aparece no palco: {beat.text}
                </p>
              );
            return (
              <p key={beat.id} className="mb-3 text-pretty">
                {beat.words.map((word) => (
                  <span
                    key={word.index}
                    className={
                      word.index < 18
                        ? "rounded bg-amber px-0.5 text-ink"
                        : word.hard
                          ? "underline decoration-amber decoration-2 underline-offset-4"
                          : ""
                    }
                  >
                    {word.display}{" "}
                  </span>
                ))}
              </p>
            );
          })}
        </article>
      )}

      {stats.hard.length > 0 ? (
        <p className="text-sm text-pretty text-muted">
          Difíceis: {stats.hard.slice(0, 12).map((word) => word.display).join(", ")}
          {stats.hard.length > 12 ? "…" : ""}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <input
          className="field max-w-48"
          value={label}
          placeholder="Nome da versão"
          onChange={(e) => setLabel(e.target.value)}
          aria-label="Nome da versão"
        />
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            saveVersion(script.id, label);
            setLabel("");
          }}
        >
          <History className="size-4" />
          Salvar versão
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => downloadText(`${slug(script.title)}.txt`, script.text)}
        >
          Exportar TXT
        </button>
        <button type="button" className="btn btn-ghost" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
          Histórico ({script.versions.length})
        </button>
      </div>

      {showHistory ? (
        <ul className="flex max-h-72 flex-col gap-2 overflow-auto">
          {[...script.versions].reverse().map((version) => (
            <li key={version.id} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2">
              <span className="text-sm">
                <span className="font-medium">{version.label}</span>
                <span className="ml-2 text-muted tabular-nums">
                  {new Date(version.at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                  {version.manual ? "" : " · auto"}
                </span>
              </span>
              <button type="button" className="btn btn-secondary" onClick={() => restoreVersion(script.id, version.id)}>
                Restaurar
              </button>
            </li>
          ))}
          {script.versions.length === 0 ? <li className="text-sm text-muted">Nenhuma versão ainda. A edição também gera um automático a cada 8 minutos.</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
