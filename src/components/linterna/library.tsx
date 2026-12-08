import { useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Copy, FileUp, Link2, Plus, Search, Share2, Trash2 } from "lucide-react";
import { importFromLink } from "@/lib/linterna/ai.functions";
import { useStudio } from "@/lib/linterna/store";
import { formatClock, formatWhen, scriptStats, titleFromText } from "@/lib/linterna/text";
import { SCRIPT_TEMPLATES } from "@/lib/linterna/templates";
import type { Script } from "@/lib/linterna/types";
import { downloadText, slug } from "./ui";

async function readFile(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".docx")) {
    const mammoth = await import("mammoth");
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return result.value.trim();
  }
  if (name.endsWith(".pdf")) {
    const { extractText } = await import("unpdf");
    const extracted = await extractText(new Uint8Array(await file.arrayBuffer()), { mergePages: true });
    const text = typeof extracted.text === "string" ? extracted.text : extracted.text.join("\n");
    return text.trim();
  }
  if (/\.(txt|md|srt|vtt|csv)$/.test(name) || file.type.startsWith("text/") || !file.type) {
    return (await file.text()).trim();
  }
  throw new Error("Use TXT, MD, DOCX, PDF, SRT ou VTT.");
}

const BUSY_FILE = "Lendo arquivo…";
const BUSY_LINK = "Buscando link…";

export function Library() {
  const projects = useStudio((s) => s.projects);
  const scripts = useStudio((s) => s.scripts);
  const projectId = useStudio((s) => s.activeProjectId);
  const settings = useStudio((s) => s.settings);
  const createProject = useStudio((s) => s.createProject);
  const deleteProject = useStudio((s) => s.deleteProject);
  const selectProject = useStudio((s) => s.selectProject);
  const createScript = useStudio((s) => s.createScript);
  const setActive = useStudio((s) => s.setActive);
  const setScreen = useStudio((s) => s.setScreen);
  const duplicateScript = useStudio((s) => s.duplicateScript);
  const deleteScript = useStudio((s) => s.deleteScript);
  const [query, setQuery] = useState("");
  const [folder, setFolder] = useState("todas");
  const [projectName, setProjectName] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pull = useServerFn(importFromLink);

  const mine = scripts.filter((script) => script.projectId === projectId);
  const folders = useMemo(() => {
    const names = new Set(mine.map((script) => script.folder).filter(Boolean));
    return [...names].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [mine]);

  const visible = mine.filter((script) => {
    if (folder !== "todas" && (script.folder || "Sem pasta") !== folder) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${script.title}\n${script.folder}\n${script.text}`.toLowerCase().includes(q);
  });

  const open = (script: Script) => {
    setActive(script.id);
    setScreen("editor");
  };

  const onFiles = async (list: FileList | null) => {
    const file = list?.[0];
    if (!file) return;
    setBusy(BUSY_FILE);
    setError(null);
    try {
      const text = await readFile(file);
      if (!text) throw new Error("Arquivo sem texto.");
      createScript({ title: titleFromText(text), text, folder: "" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao importar.");
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const onLink = async () => {
    setBusy(BUSY_LINK);
    setError(null);
    try {
      const result = await pull({ data: { url: link } });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      createScript({ title: titleFromText(result.text) || result.title, text: result.text });
      setLink("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao importar o link.");
    } finally {
      setBusy(null);
    }
  };

  const share = async (script: Script) => {
    const file = new File([script.text], `${slug(script.title)}.txt`, { type: "text/plain" });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: script.title, files: [file] });
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: script.title, text: script.text });
        return;
      }
    } catch {
      return;
    }
    await navigator.clipboard.writeText(script.text);
    downloadText(`${slug(script.title)}.txt`, script.text);
  };

  return (
    <div className="flex w-full flex-col gap-4 px-3 py-4 md:px-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-[0.18em] text-amber uppercase">Biblioteca</p>
          <h1 className="mt-1 text-3xl font-semibold text-balance">Seus roteiros</h1>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => createScript()}>
          <Plus className="size-4" />
          Novo roteiro
        </button>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {projects.map((project) => (
          <button
            key={project.id}
            type="button"
            className="btn btn-secondary max-w-56 shrink-0"
            aria-current={project.id === projectId ? "true" : undefined}
            onClick={() => {
              selectProject(project.id);
              setFolder("todas");
            }}
          >
            <span className="min-w-0 truncate">{project.name}</span>
          </button>
        ))}
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          createProject(projectName);
          setProjectName("");
        }}
      >
        <input
          className="field"
          value={projectName}
          placeholder="Novo projeto"
          onChange={(e) => setProjectName(e.target.value)}
          aria-label="Nome do projeto"
        />
        <button type="submit" className="btn btn-secondary" disabled={!projectName.trim()}>
          Criar
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={projects.length < 2 || scripts.some((script) => script.projectId === projectId)}
          onClick={() => deleteProject(projectId)}
        >
          Apagar vazio
        </button>
      </form>

      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <input
            className="field pl-10"
            value={query}
            placeholder="Buscar no título ou no texto"
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Buscar roteiros"
          />
        </label>
        <div className="flex gap-2">
          <button type="button" className="btn btn-secondary" onClick={() => fileRef.current?.click()} disabled={!!busy} aria-busy={busy === BUSY_FILE}>
            <FileUp className="size-4" />
            Arquivo
          </button>
          <input
            ref={fileRef}
            type="file"
            hidden
            accept=".txt,.md,.docx,.pdf,.srt,.vtt,text/plain"
            onChange={(e) => void onFiles(e.target.files)}
          />
        </div>
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void onLink();
        }}
      >
        <input
          className="field"
          value={link}
          placeholder="Importar de um link (artigo, txt, pdf, docx)"
          onChange={(e) => setLink(e.target.value)}
          aria-label="Link para importar"
          inputMode="url"
        />
        <button type="submit" className="btn btn-secondary" disabled={!link.trim() || !!busy} aria-busy={busy === BUSY_LINK}>
          <Link2 className="size-4" />
          Trazer
        </button>
      </form>
      {busy ? <p className="text-sm text-muted">{busy}</p> : null}
      {error ? <p className="text-sm text-rec">{error}</p> : null}

      <section>
        <h2 className="text-sm font-semibold">Modelos</h2>
        <p className="mt-1 text-sm text-muted">Estruturas prontas. O texto entra como roteiro seu e pode ser reescrito.</p>
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {SCRIPT_TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              className="btn btn-secondary shrink-0"
              onClick={() =>
                createScript({ title: template.title, text: template.text, folder: template.folder })
              }
            >
              {template.name}
            </button>
          ))}
        </div>
      </section>

      <div className="flex gap-2 overflow-x-auto">
        {["todas", ...folders, ...(mine.some((s) => !s.folder) ? ["Sem pasta"] : [])].map((name) => (
          <button
            key={name}
            type="button"
            className="btn btn-ghost max-w-56 shrink-0"
            aria-current={folder === name ? "true" : undefined}
            onClick={() => setFolder(name)}
          >
            <span className="min-w-0 truncate">{name === "todas" ? "Todas as pastas" : name}</span>
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line px-5 py-10 text-center">
          <p className="text-lg font-medium">Nada nesta pasta</p>
          <p className="mt-2 text-sm text-pretty text-muted">
            Crie um roteiro, importe um arquivo ou comece pelo exemplo que já está no estúdio.
          </p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((script) => {
            const stats = scriptStats(script.text, script.wpm || settings.wpm);
            return (
              <li key={script.id} className="overflow-hidden rounded-2xl border border-line bg-surface">
                <button type="button" className="block w-full px-4 py-4 text-left" onClick={() => open(script)}>
                  <span className="mb-3 block h-16 rounded-xl bg-[linear-gradient(135deg,#3a2a12,#1a1208_55%,#0e7490)]" />
                  <span className="block text-lg font-semibold text-balance">{script.title}</span>
                  <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted tabular-nums">
                    <span>{stats.wordCount} palavras</span>
                    <span>{formatClock(stats.seconds)}</span>
                    <span>{script.folder || "Sem pasta"}</span>
                    <span>{formatWhen(script.updatedAt)}</span>
                  </span>
                </button>
                <div className="flex flex-wrap gap-1 border-t border-line px-2 py-2">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      setActive(script.id);
                      setScreen("stage");
                    }}
                  >
                    Palco
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => duplicateScript(script.id)}>
                    <Copy className="size-4" />
                    Duplicar
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => void share(script)}>
                    <Share2 className="size-4" />
                    Compartilhar
                  </button>
                  {confirmId === script.id ? (
                    <button
                      type="button"
                      className="btn btn-destructive"
                      onClick={() => {
                        deleteScript(script.id);
                        setConfirmId(null);
                      }}
                    >
                      Confirmar
                    </button>
                  ) : (
                    <button type="button" className="btn btn-ghost" onClick={() => setConfirmId(script.id)}>
                      <Trash2 className="size-4" />
                      Apagar
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
