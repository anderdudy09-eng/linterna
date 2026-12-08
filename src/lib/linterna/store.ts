import { create } from "zustand";
import { parseBackup, serializeBackup } from "./backup";
import { canAddTake, diskRevOf, isNewerSchema, orphanBlobKeys, planSave, TAKE_LIMIT } from "./persist";
import { idbCas, idbDel, idbGet, idbKeys, isMemoryOnly, markMemoryOnly, requestKeep } from "./storage";
import { SAMPLE_SCRIPT, sceneChunks } from "./text";
import {
  DEFAULT_SETTINGS,
  SCHEMA,
  uid,
  type Doc,
  type Project,
  type Screen,
  type Script,
  type Settings,
  type Take,
  type Version,
  type VoiceReport,
} from "./types";

type Persist = "idle" | "saving" | "saved" | "error";

type State = Doc & {
  ready: boolean;
  screen: Screen;
  persist: Persist;
  storageWarning: string | null;
  persistLocked: boolean;
  lockedExport: string | null;
  playhead: number;
  boot: () => Promise<void>;
  setScreen: (screen: Screen) => void;
  setPlayhead: (playhead: number) => void;
  selectProject: (id: string) => void;
  createProject: (name: string) => void;
  deleteProject: (id: string) => void;
  createScript: (partial?: Partial<Pick<Script, "title" | "text" | "folder">>) => string;
  setActive: (id: string | null) => void;
  setText: (id: string, text: string) => void;
  patchScript: (id: string, patch: Partial<Pick<Script, "title" | "folder" | "wpm" | "projectId">>) => void;
  saveVersion: (id: string, label?: string) => void;
  restoreVersion: (scriptId: string, versionId: string) => void;
  duplicateScript: (id: string) => string | null;
  splitByScene: (id: string) => number;
  deleteScript: (id: string) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  addTake: (take: Take) => boolean;
  updateTake: (id: string, patch: Partial<Pick<Take, "name" | "captions">>) => void;
  deleteTake: (id: string) => Promise<void>;
  sweepOrphans: () => Promise<number>;
  setReport: (report: VoiceReport) => void;
  exportBackup: () => string;
  importBackup: (raw: string, mode: "merge" | "replace") => void;
};

const AUTOSAVE_GAP = 8 * 60 * 1000;
let baseRev = 0;

function trimVersions(versions: Version[]): Version[] {
  const sorted = [...versions].sort((a, b) => a.at - b.at);
  if (sorted.length <= 40) return sorted;
  const manuals = sorted.filter((v) => v.manual);
  const autos = sorted.filter((v) => !v.manual);
  while (autos.length + manuals.length > 40 && autos.length > 0) autos.shift();
  while (autos.length + manuals.length > 40 && manuals.length > 0) manuals.shift();
  return [...autos, ...manuals].sort((a, b) => a.at - b.at);
}

function emptyDoc(): Doc {
  const project: Project = { id: uid(), name: "Estúdio", createdAt: Date.now() };
  const now = Date.now();
  const script: Script = {
    id: uid(),
    projectId: project.id,
    folder: "Demonstração",
    title: "Como usar a Linterna",
    text: SAMPLE_SCRIPT,
    createdAt: now,
    updatedAt: now,
    versions: [],
    wpm: 140,
  };
  return {
    schema: SCHEMA,
    seeded: true,
    projects: [project],
    scripts: [script],
    takes: [],
    settings: { ...DEFAULT_SETTINGS },
    activeScriptId: script.id,
    activeProjectId: project.id,
    lastReport: null,
    rev: 0,
  };
}

function asDoc(raw: unknown): Doc {
  if (!raw || typeof raw !== "object") return emptyDoc();
  const src = raw as Partial<Doc>;
  if (isNewerSchema(raw)) return emptyDoc();
  const base = emptyDoc();
  const projects = Array.isArray(src.projects) && src.projects.length ? src.projects : base.projects;
  const incoming = Array.isArray(src.scripts) ? src.scripts : [];
  const seeded = Boolean(src.seeded) || incoming.length > 0;
  const scripts = (seeded ? incoming : base.scripts).map((script) => ({
    ...script,
    folder: typeof script.folder === "string" ? script.folder : "",
    versions: Array.isArray(script.versions) ? script.versions : [],
    wpm: typeof script.wpm === "number" ? script.wpm : 140,
    updatedAt: typeof script.updatedAt === "number" ? script.updatedAt : script.createdAt,
  }));
  const doc: Doc = {
    schema: SCHEMA,
    seeded,
    projects,
    scripts,
    takes: Array.isArray(src.takes) ? src.takes : [],
    settings: { ...DEFAULT_SETTINGS, ...(src.settings ?? {}) },
    activeScriptId: src.activeScriptId ?? scripts[0]?.id ?? null,
    activeProjectId: src.activeProjectId ?? projects[0].id,
    lastReport: src.lastReport ?? null,
    rev: typeof src.rev === "number" ? src.rev : 0,
  };
  if (!doc.projects.some((p) => p.id === doc.activeProjectId)) doc.activeProjectId = doc.projects[0].id;
  return doc;
}

function snapshot(s: State): Doc {
  return {
    schema: SCHEMA,
    seeded: s.seeded,
    projects: s.projects,
    scripts: s.scripts,
    takes: s.takes,
    settings: s.settings,
    activeScriptId: s.activeScriptId,
    activeProjectId: s.activeProjectId,
    lastReport: s.lastReport,
    rev: baseRev,
  };
}

export const useStudio = create<State>((set, get) => ({
  ...emptyDoc(),
  ready: false,
  screen: "home",
  persist: "idle",
  storageWarning: null,
  persistLocked: false,
  lockedExport: null,
  playhead: 0,
  boot: async () => {
    if (get().ready) return;
    try {
      const saved = await idbGet<unknown>("doc");
      if (isNewerSchema(saved)) {
        set({
          ready: true,
          persistLocked: true,
          lockedExport: JSON.stringify(saved),
          storageWarning:
            "Este aparelho tem dados de uma versão mais nova da Linterna. Não vou sobrescrever. Exporte o backup antes de continuar.",
        });
        return;
      }
      const doc = saved ? asDoc(saved) : get();
      baseRev = doc.rev;
      set({
        ...doc,
        ready: true,
        persistLocked: false,
        lockedExport: null,
        storageWarning: isMemoryOnly() ? "Este navegador não guardou os dados no disco. Exporte um backup antes de sair." : null,
      });
    } catch {
      markMemoryOnly();
      set({
        ...emptyDoc(),
        ready: true,
        storageWarning: "Não consegui abrir o armazenamento local. O trabalho desta sessão pode se perder.",
      });
    }
  },
  setScreen: (screen) => set({ screen }),
  setPlayhead: (playhead) => set({ playhead }),
  selectProject: (id) => set({ activeProjectId: id }),
  createProject: (name) => {
    const clean = name.trim().slice(0, 60);
    if (!clean) return;
    const project: Project = { id: uid(), name: clean, createdAt: Date.now() };
    set((s) => ({ projects: [...s.projects, project], activeProjectId: project.id }));
  },
  deleteProject: (id) =>
    set((s) => {
      if (s.projects.length < 2) return s;
      if (s.scripts.some((script) => script.projectId === id)) return s;
      const projects = s.projects.filter((p) => p.id !== id);
      return { projects, activeProjectId: s.activeProjectId === id ? projects[0].id : s.activeProjectId };
    }),
  createScript: (partial) => {
    const id = uid();
    const now = Date.now();
    const script: Script = {
      id,
      projectId: get().activeProjectId,
      folder: partial?.folder?.trim().slice(0, 80) ?? "",
      title: partial?.title?.trim().slice(0, 120) || "Novo roteiro",
      text: partial?.text ?? "",
      createdAt: now,
      updatedAt: now,
      versions: [],
      wpm: get().settings.wpm,
    };
    set((s) => ({ scripts: [script, ...s.scripts], activeScriptId: id, screen: "editor" }));
    void requestKeep();
    return id;
  },
  setActive: (id) => set({ activeScriptId: id }),
  setText: (id, text) =>
    set((s) => ({
      scripts: s.scripts.map((script) => {
        if (script.id !== id || script.text === text) return script;
        const now = Date.now();
        const lastAuto = [...script.versions].reverse().find((v) => !v.manual);
        const shouldSnap = script.text.trim().length > 0 && (!lastAuto || now - lastAuto.at > AUTOSAVE_GAP);
        const versions = shouldSnap
          ? trimVersions([
              ...script.versions,
              { id: uid(), at: now, label: "Automático", text: script.text, manual: false },
            ])
          : script.versions;
        return { ...script, text, versions, updatedAt: now };
      }),
    })),
  patchScript: (id, patch) =>
    set((s) => ({
      scripts: s.scripts.map((script) =>
        script.id === id
          ? {
              ...script,
              ...patch,
              title: patch.title !== undefined ? patch.title.trim().slice(0, 120) || "Sem título" : script.title,
              folder: patch.folder !== undefined ? patch.folder.trim().slice(0, 80) : script.folder,
              updatedAt: Date.now(),
            }
          : script,
      ),
    })),
  saveVersion: (id, label) =>
    set((s) => ({
      scripts: s.scripts.map((script) => {
        if (script.id !== id) return script;
        const version: Version = {
          id: uid(),
          at: Date.now(),
          label: (label?.trim() || "Versão manual").slice(0, 60),
          text: script.text,
          manual: true,
        };
        return { ...script, versions: trimVersions([...script.versions, version]), updatedAt: Date.now() };
      }),
    })),
  restoreVersion: (scriptId, versionId) =>
    set((s) => ({
      scripts: s.scripts.map((script) => {
        if (script.id !== scriptId) return script;
        const version = script.versions.find((v) => v.id === versionId);
        if (!version || version.text === script.text) return script;
        const backup: Version = {
          id: uid(),
          at: Date.now(),
          label: "Antes de restaurar",
          text: script.text,
          manual: true,
        };
        return {
          ...script,
          text: version.text,
          versions: trimVersions([...script.versions, backup]),
          updatedAt: Date.now(),
        };
      }),
    })),
  duplicateScript: (id) => {
    const script = get().scripts.find((item) => item.id === id);
    if (!script) return null;
    const copyId = uid();
    const now = Date.now();
    const copy: Script = {
      ...script,
      id: copyId,
      title: `${script.title} (cópia)`.slice(0, 120),
      createdAt: now,
      updatedAt: now,
      versions: [],
    };
    set((s) => ({ scripts: [copy, ...s.scripts], activeScriptId: copyId }));
    return copyId;
  },
  splitByScene: (id) => {
    const script = get().scripts.find((item) => item.id === id);
    if (!script) return 0;
    const chunks = sceneChunks(script.text);
    if (chunks.length < 2) return 0;
    const now = Date.now();
    const created: Script[] = chunks.map((chunk) => ({
      id: uid(),
      projectId: script.projectId,
      folder: script.folder || "Cenas",
      title: `${script.title} · ${chunk.title}`.slice(0, 120),
      text: chunk.text,
      createdAt: now,
      updatedAt: now,
      versions: [],
      wpm: script.wpm,
    }));
    set((s) => ({ scripts: [...created, ...s.scripts] }));
    return created.length;
  },
  deleteScript: (id) =>
    set((s) => {
      const scripts = s.scripts.filter((script) => script.id !== id);
      return { scripts, activeScriptId: s.activeScriptId === id ? scripts[0]?.id ?? null : s.activeScriptId };
    }),
  updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
  addTake: (take) => {
    if (!canAddTake(get().takes.length)) {
      set({
        storageWarning: `Há ${TAKE_LIMIT} gravações. Apague uma antes de gravar outra. Nada foi descartado.`,
      });
      return false;
    }
    set((s) => ({ takes: [take, ...s.takes] }));
    void requestKeep();
    return true;
  },
  updateTake: (id, patch) =>
    set((s) => ({
      takes: s.takes.map((take) => (take.id === id ? { ...take, ...patch } : take)),
    })),
  deleteTake: async (id) => {
    set((s) => ({ takes: s.takes.filter((take) => take.id !== id) }));
    await idbDel(`blob:${id}`);
  },
  setReport: (report) => set({ lastReport: report }),
  sweepOrphans: async () => {
    const keys = await idbKeys();
    const orphans = orphanBlobKeys(keys, get().takes.map((take) => take.id));
    for (const key of orphans) await idbDel(key);
    return orphans.length;
  },
  exportBackup: () => get().lockedExport ?? serializeBackup(get().projects, get().scripts),
  importBackup: (raw, mode) => {
    const parsed = parseBackup(raw);
    set((s) => {
      if (mode === "replace") {
        const projects = parsed.projects.length ? parsed.projects : s.projects;
        return {
          projects,
          scripts: parsed.scripts,
          activeProjectId: projects[0]?.id ?? s.activeProjectId,
          activeScriptId: parsed.scripts[0]?.id ?? null,
          seeded: true,
        };
      }
      const knownProjects = new Set(s.projects.map((p) => p.id));
      const projects = [...s.projects];
      for (const project of parsed.projects) {
        if (!knownProjects.has(project.id)) projects.push(project);
      }
      const knownScripts = new Set(s.scripts.map((script) => script.id));
      const scripts = [...parsed.scripts.filter((script) => !knownScripts.has(script.id)), ...s.scripts].slice(0, 200);
      return { projects, scripts, seeded: true };
    });
  },
}));

if (typeof window !== "undefined") {
  let timer = 0;
  const tabId = Math.random().toString(36).slice(2);
  const channel = "BroadcastChannel" in window ? new BroadcastChannel("linterna-doc") : null;

  const reloadFrom = (raw: unknown, warning: string) => {
    if (isNewerSchema(raw)) return;
    const doc = asDoc(raw);
    baseRev = doc.rev;
    useStudio.setState({
      ...doc,
      persistLocked: false,
      lockedExport: null,
      storageWarning: warning,
    });
  };

  channel?.addEventListener("message", (event: MessageEvent<{ rev?: number; tabId?: string }>) => {
    const data = event.data;
    if (!data || data.tabId === tabId || typeof data.rev !== "number" || data.rev === baseRev) return;
    void idbGet<unknown>("doc").then((raw) => {
      if (raw) reloadFrom(raw, "Outra aba atualizou os roteiros. Recarreguei o que estava salvo neste aparelho.");
    });
  });

  useStudio.subscribe((state, prev) => {
    if (!state.ready || state.persistLocked) return;
    const changed =
      state.scripts !== prev.scripts ||
      state.projects !== prev.projects ||
      state.takes !== prev.takes ||
      state.settings !== prev.settings ||
      state.activeScriptId !== prev.activeScriptId ||
      state.activeProjectId !== prev.activeProjectId ||
      state.lastReport !== prev.lastReport;
    if (!changed) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      useStudio.setState({ persist: "saving" });
      void (async () => {
        const current = useStudio.getState();
        if (current.persistLocked) return;
        const disk = await idbGet<unknown>("doc");
        if (isNewerSchema(disk)) {
          useStudio.setState({
            persistLocked: true,
            lockedExport: JSON.stringify(disk),
            persist: "idle",
            storageWarning:
              "Este aparelho tem dados de uma versão mais nova da Linterna. Não vou sobrescrever. Exporte o backup antes de continuar.",
          });
          return;
        }
        const plan = planSave(false, disk === undefined ? null : diskRevOf(disk), baseRev);
        if (plan.action === "reload" && disk) {
          reloadFrom(disk, "Outra aba salvou neste meio tempo. Recarreguei o que estava no aparelho.");
          useStudio.setState({ persist: "saved" });
          return;
        }
        if (plan.action !== "write") return;
        const doc = { ...snapshot(current), rev: plan.rev };
        const result = await idbCas("doc", baseRev, doc);
        if (result === "conflict") {
          const again = await idbGet<unknown>("doc");
          if (again) reloadFrom(again, "Outra aba salvou neste meio tempo. Recarreguei o que estava no aparelho.");
          return;
        }
        baseRev = plan.rev;
        channel?.postMessage({ rev: plan.rev, tabId });
        if (useStudio.getState().persist === "saving") useStudio.setState({ persist: "saved" });
      })().catch(() =>
        useStudio.setState({
          persist: "error",
          storageWarning: "Não coube no armazenamento do aparelho. Apague takes antigos ou exporte um backup.",
        }),
      );
    }, 350);
  });
}

export function useActiveScript(): Script | null {
  return useStudio((s) => s.scripts.find((script) => script.id === s.activeScriptId) ?? null);
}
