import type { CaptionCue, CutHint } from "./types";

export type Word = {
  display: string;
  match: string;
  hard: boolean;
  index: number;
};

export type Beat =
  | { kind: "scene"; id: string; title: string }
  | { kind: "note"; id: string; text: string }
  | { kind: "pause"; id: string; seconds: number }
  | { kind: "speech"; id: string; text: string; words: Word[] };

const PAUSE = /^\[pausa\s+(\d+(?:[.,]\d+)?)s?\]$/i;
const NOTE = /^\[\[(.+)\]\]$/;
const SCENE = /^##\s+(.+)$/;

const HARD = new Set([
  "psicologico",
  "extraordinariamente",
  "disponibilizar",
  "especificidade",
  "incompatibilidade",
  "responsabilidade",
  "desenvolvimento",
  "particularmente",
  "infraestrutura",
  "contemporaneo",
  "subjetividade",
  "inadvertidamente",
  "consequentemente",
  "aproximadamente",
  "simultaneamente",
  "interdisciplinar",
]);

const FILLERS = [
  "ne",
  "tipo",
  "entao",
  "ai",
  "basicamente",
  "literalmente",
  "uhm",
  "hum",
  "eee",
  "ahn",
];

export function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Tokens da fala no MESMO formato de `Word.match` do roteiro: separa por
 * espaço e normaliza cada pedaço com `normalizeToken`. Os dois lados precisam
 * usar a mesma regra; separar a fala em qualquer não-letra (como era antes)
 * quebrava "guarda-chuva", "e-mail" e "3,5" em dois tokens e desalinhava.
 */
export function speechTokens(text: string): string[] {
  return text.split(/\s+/).map(normalizeToken).filter(Boolean);
}

function syllables(word: string): number {
  const plain = word
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z]/g, "");
  const groups = plain.match(/[aeiouy]+/g);
  return Math.max(1, groups?.length ?? 1);
}

export function isHardWord(display: string): boolean {
  const match = normalizeToken(display);
  if (!match || match.length < 4) return false;
  if (HARD.has(match)) return true;
  if (syllables(display) >= 5) return true;
  const plain = display
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  return /[bcdfghjklmnpqrstvwxz]{4,}/i.test(plain);
}

function pushForced(out: Word[], phrase: string) {
  for (const part of phrase.split(/\s+/).filter(Boolean)) pushWord(out, part, true);
}

function pushWord(out: Word[], display: string, force: boolean) {
  const clean = display.replace(/^[,.;:!?]+|[,.;:!?]+$/g, "").trim();
  const match = normalizeToken(clean);
  if (!match) return;
  out.push({
    display: clean,
    match,
    hard: force || isHardWord(clean),
    index: out.length,
  });
}

export function wordsFromSpeech(text: string, indexOffset = 0): Word[] {
  const raw = text.split(/\s+/).filter(Boolean);
  const out: Word[] = [];
  let marking = false;
  let buf: string[] = [];
  for (const tok of raw) {
    if (!marking && tok.startsWith("{") && tok.endsWith("}") && tok.length > 2) {
      pushWord(out, tok.slice(1, -1), true);
      continue;
    }
    if (!marking && tok.startsWith("{")) {
      marking = true;
      buf = [tok.slice(1)];
      continue;
    }
    if (marking) {
      if (tok.endsWith("}")) {
        buf.push(tok.slice(0, -1));
        marking = false;
        pushForced(out, buf.join(" "));
        buf = [];
      } else buf.push(tok);
      continue;
    }
    pushWord(out, tok, false);
  }
  if (marking && buf.length) pushForced(out, buf.join(" "));
  return out.map((word, i) => ({ ...word, index: indexOffset + i }));
}

export function parseScript(text: string): Beat[] {
  const lines = text.split(/\n/);
  const beats: Beat[] = [];
  let buf: string[] = [];
  let seq = 0;
  const id = () => `b${seq++}`;
  const flush = () => {
    const joined = buf.join(" ").replace(/\s+/g, " ").trim();
    buf = [];
    if (!joined) return;
    const words = wordsFromSpeech(joined);
    beats.push({ kind: "speech", id: id(), text: joined, words });
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const scene = line.match(SCENE);
    if (scene) {
      flush();
      beats.push({ kind: "scene", id: id(), title: scene[1].trim() });
      continue;
    }
    const pause = line.match(PAUSE);
    if (pause) {
      flush();
      const seconds = Number(pause[1].replace(",", "."));
      beats.push({
        kind: "pause",
        id: id(),
        seconds: Number.isFinite(seconds) ? Math.min(20, Math.max(0.2, seconds)) : 1,
      });
      continue;
    }
    const note = line.match(NOTE);
    if (note) {
      flush();
      beats.push({ kind: "note", id: id(), text: note[1].trim() });
      continue;
    }
    buf.push(line);
  }
  flush();
  let offset = 0;
  return beats.map((beat) => {
    if (beat.kind !== "speech") return beat;
    const words = beat.words.map((word, i) => ({ ...word, index: offset + i }));
    offset += words.length;
    return { ...beat, words };
  });
}

export function spokenWords(beats: Beat[]): Word[] {
  return beats.flatMap((beat) => (beat.kind === "speech" ? beat.words : []));
}

export function sceneChunks(text: string): { title: string; text: string }[] {
  const groups: { title: string; lines: string[] }[] = [];
  let current: { title: string; lines: string[] } | null = null;
  for (const line of text.split("\n")) {
    const scene = line.trim().match(SCENE);
    if (scene) {
      current = { title: scene[1].trim() || "Cena", lines: [line] };
      groups.push(current);
      continue;
    }
    if (!current) {
      current = { title: "Antes", lines: [] };
      groups.push(current);
    }
    current.lines.push(line);
  }
  return groups
    .map((group) => ({ title: group.title, text: group.lines.join("\n").trim() }))
    .filter((group) => group.text.replace(/^##\s+.+$/m, "").trim().length > 0);
}

export function scriptStats(text: string, wpm: number) {
  const beats = parseScript(text);
  const words = spokenWords(beats);
  const pauses = beats.filter((b) => b.kind === "pause") as Extract<Beat, { kind: "pause" }>[];
  const scenes = beats.filter((b) => b.kind === "scene");
  const notes = beats.filter((b) => b.kind === "note");
  const pauseSec = pauses.reduce((sum, p) => sum + p.seconds, 0);
  const safeWpm = Math.max(40, wpm || 140);
  const speechSec = (words.length / safeWpm) * 60;
  const hard = words.filter((w) => w.hard);
  return {
    beats,
    words,
    wordCount: words.length,
    pauseCount: pauses.length,
    pauseSec,
    sceneCount: scenes.length,
    noteCount: notes.length,
    seconds: speechSec + pauseSec,
    hard,
  };
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function formatWhen(ts: number): string {
  const delta = Math.max(0, Date.now() - ts);
  const min = Math.floor(delta / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return new Date(ts).toLocaleDateString("pt-BR");
}

export function countFillers(tokens: string[], inScript: ReadonlySet<string> = new Set()): { word: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const token of tokens) {
    if (!FILLERS.includes(token) || inScript.has(token)) continue;
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count);
}

export function suggestCuts(cues: CaptionCue[]): CutHint[] {
  const cuts: CutHint[] = [];
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const prev = cues[i - 1];
    if (prev) {
      const gap = cue.start - prev.end;
      if (gap >= 1.2) {
        cuts.push({
          start: prev.end,
          end: cue.start,
          reason: "pausa longa",
        });
      }
      if (normalizeToken(prev.text) === normalizeToken(cue.text) && cue.text.trim().length > 8) {
        cuts.push({ start: cue.start, end: cue.end, reason: "frase repetida" });
      }
    }
  }
  return cuts;
}

export function toSrt(cues: CaptionCue[]): string {
  return cues
    .map((cue, i) => `${i + 1}\n${stamp(cue.start, ",")} --> ${stamp(cue.end, ",")}\n${cue.text.trim()}\n`)
    .join("\n");
}

export function toVtt(cues: CaptionCue[]): string {
  const body = cues
    .map((cue) => `${stamp(cue.start, ".")} --> ${stamp(cue.end, ".")}\n${cue.text.trim()}\n`)
    .join("\n");
  return `WEBVTT\n\n${body}`;
}

function stamp(seconds: number, msSep: "," | "."): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${p(h)}:${p(m)}:${p(s)}${msSep}${p(r, 3)}`;
}

export const SAMPLE_SCRIPT = `## Abertura

Olá. Este é o roteiro de demonstração da Linterna.

[[olhe para a lente, não para o texto]]

A rolagem pode seguir um ritmo fixo ou a sua voz em português do Brasil.

[pausa 1.5]

## No palco

Deslize para assumir o controle. A barra de espaço pausa. Setas e pedais de teclado mudam o ritmo.

Palavras como {psicológico} e {extraordinariamente} ficam marcadas antes da gravação.

[pausa 1]

## Fecho

Quando terminar, grave, exporte as legendas e salve uma versão. O roteiro fica neste aparelho.
`;

export function titleFromText(text: string): string {
  const line = text
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("##") && !l.startsWith("[[") && !l.startsWith("[pausa"));
  if (!line) return "Roteiro sem título";
  const clean = line.replace(/[{}]/g, "").trim();
  return clean.length > 64 ? `${clean.slice(0, 62)}…` : clean;
}

export function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/</gi, "<")
    .replace(/>/gi, ">")
    .replace(/"/gi, '"')
    .replace(/&#39;|'/gi, "'")
    .replace(/&#(\d+);/g, (_, code: string) => {
      const n = Number(code);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    })
    .replace(/&/gi, "&");
}
