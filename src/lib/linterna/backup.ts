import { SCHEMA, type Project, type Script, type Version } from "./types.ts";

export type BackupFile = {
  schema: number;
  exportedAt: number;
  app: "linterna";
  projects: Project[];
  scripts: Script[];
};

const TEXT_MAX = 200_000;
const SCRIPT_MAX = 200;

function isProject(value: unknown): value is Project {
  if (!value || typeof value !== "object") return false;
  const v = value as Project;
  return typeof v.id === "string" && typeof v.name === "string" && typeof v.createdAt === "number";
}

function isScript(value: unknown): value is Script {
  if (!value || typeof value !== "object") return false;
  const v = value as Script;
  return (
    typeof v.id === "string" &&
    typeof v.projectId === "string" &&
    typeof v.title === "string" &&
    typeof v.text === "string" &&
    typeof v.createdAt === "number"
  );
}

export function serializeBackup(projects: Project[], scripts: Script[]): string {
  const file: BackupFile = {
    schema: SCHEMA,
    exportedAt: Date.now(),
    app: "linterna",
    projects,
    scripts: scripts.map((script) => ({
      ...script,
      text: script.text.slice(0, TEXT_MAX),
      versions: script.versions.slice(-40),
    })),
  };
  return JSON.stringify(file);
}

function isVersion(value: unknown): value is Version {
  if (!value || typeof value !== "object") return false;
  const v = value as Version;
  return (
    typeof v.id === "string" &&
    typeof v.at === "number" &&
    typeof v.label === "string" &&
    typeof v.text === "string" &&
    typeof v.manual === "boolean"
  );
}

export function parseBackup(raw: string): { projects: Project[]; scripts: Script[] } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("O arquivo não é um backup da Linterna.");
  }
  if (!data || typeof data !== "object") throw new Error("Backup inválido.");
  const file = data as Partial<BackupFile>;
  if (file.app !== "linterna") throw new Error("Este JSON não é um backup da Linterna.");
  if (typeof file.schema === "number" && file.schema > SCHEMA) {
    throw new Error("Este backup foi feito numa versão mais nova. Atualize a Linterna antes de importar.");
  }
  const projects = (Array.isArray(file.projects) ? file.projects : []).filter(isProject).slice(0, 50);
  const scripts = (Array.isArray(file.scripts) ? file.scripts : [])
    .filter(isScript)
    .slice(0, SCRIPT_MAX)
    .map((script) => ({
      ...script,
      folder: typeof script.folder === "string" ? script.folder.slice(0, 80) : "",
      text: script.text.slice(0, TEXT_MAX),
      updatedAt: typeof script.updatedAt === "number" ? script.updatedAt : script.createdAt,
      versions: Array.isArray(script.versions) ? script.versions.filter(isVersion).slice(-40) : [],
      wpm: typeof script.wpm === "number" ? script.wpm : 140,
    }));
  if (!scripts.length && !projects.length) throw new Error("O backup não tem roteiros.");
  return { projects, scripts };
}
