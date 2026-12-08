export const SCHEMA = 1;

export type ReadMode = "ink" | "paper" | "amber" | "hc";
export type PromptFont = "lexend" | "instrument" | "system";
export type RollMode = "manual" | "roll" | "voice";
export type Aspect = "9:16" | "16:9" | "1:1";
export type Screen = "home" | "library" | "editor" | "stage" | "record" | "studio" | "takes";

export type Project = {
  id: string;
  name: string;
  createdAt: number;
};

export type Version = {
  id: string;
  at: number;
  label: string;
  text: string;
  manual: boolean;
};

export type Script = {
  id: string;
  projectId: string;
  folder: string;
  title: string;
  text: string;
  createdAt: number;
  updatedAt: number;
  versions: Version[];
  wpm: number;
};

export type CaptionCue = {
  start: number;
  end: number;
  text: string;
};

export type CutHint = {
  start: number;
  end: number;
  reason: string;
};

export type Take = {
  id: string;
  scriptId: string | null;
  name: string;
  createdAt: number;
  durationMs: number;
  mime: string;
  aspect: Aspect;
  captions: CaptionCue[];
};

export type VoiceReport = {
  at: number;
  scriptId: string;
  wpm: number;
  matched: number;
  heard: number;
  stalls: number;
  fillers: { word: string; count: number }[];
  clarity: number;
  note: string;
};

export type Settings = {
  wpm: number;
  fontPx: number;
  leading: number;
  tracking: number;
  margin: number;
  mirrorX: boolean;
  mirrorY: boolean;
  readMode: ReadMode;
  font: PromptFont;
  countdown: number;
  anchor: number;
  rollMode: RollMode;
};

export type Doc = {
  schema: number;
  seeded: boolean;
  projects: Project[];
  scripts: Script[];
  takes: Take[];
  settings: Settings;
  activeScriptId: string | null;
  activeProjectId: string;
  lastReport: VoiceReport | null;
  rev: number;
};

export const DEFAULT_SETTINGS: Settings = {
  wpm: 140,
  fontPx: 40,
  leading: 1.45,
  tracking: 0,
  margin: 7,
  mirrorX: false,
  mirrorY: false,
  readMode: "ink",
  font: "lexend",
  countdown: 3,
  anchor: 0.28,
  rollMode: "roll",
};

export function uid(): string {
  return crypto.randomUUID();
}
