import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, FlipHorizontal, FlipVertical, Pause, Play, RotateCcw } from "lucide-react";
import { useActiveScript, useStudio } from "@/lib/linterna/store";
import { formatClock, scriptStats, spokenWords } from "@/lib/linterna/text";
import { advanceScroll, pixelsPerSecond, wordAtLine } from "@/lib/linterna/roll";
import type { ReadMode, RollMode } from "@/lib/linterna/types";
import { useVoiceFollow } from "@/lib/linterna/use-voice-follow";
import { speechSupported } from "@/lib/linterna/use-speech";

const READ: Record<ReadMode, string> = {
  ink: "bg-bg text-fg",
  paper:
    "bg-paper text-paper-ink [--btn-ghost-fg:#5c5348] [--btn-ghost-hover-bg:rgb(28_22_18/0.08)] [--btn-ghost-hover-fg:var(--color-paper-ink)] [--color-focus:var(--color-paper-ink)]",
  amber: "bg-amber-dim text-amber-fg",
  hc: "bg-hc text-hc-fg",
};

const MODES: { id: RollMode; label: string }[] = [
  { id: "manual", label: "Manual" },
  { id: "roll", label: "Ritmo" },
  { id: "voice", label: "Voz" },
];

const ORDER: ReadMode[] = ["ink", "paper", "amber", "hc"];

export function Stage() {
  const script = useActiveScript();
  const settings = useStudio((s) => s.settings);
  const updateSettings = useStudio((s) => s.updateSettings);
  const setScreen = useStudio((s) => s.setScreen);
  const setReport = useStudio((s) => s.setReport);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const playingRef = useRef(false);
  const holdRef = useRef(0);
  const pauseUntil = useRef(0);
  const consumed = useRef<Set<string>>(new Set());
  const pxRef = useRef(40);
  const lastUi = useRef(0);
  const carryRef = useRef(0);
  const lastFrame = useRef(0);
  const offsetsRef = useRef<number[]>([]);
  const pausesRef = useRef<{ id: string; top: number; seconds: number }[]>([]);
  const [playing, setPlaying] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [looksOpen, setLooksOpen] = useState(false);
  const [stageWidth, setStageWidth] = useState(58);
  const [stageCenter, setStageCenter] = useState(false);
  const elapsedRef = useRef(0);
  const [guideTop, setGuideTop] = useState("30%");
  const [anchorCursor, setAnchorCursor] = useState(0);
  const mode = settings.rollMode;

  const stats = useMemo(() => scriptStats(script?.text ?? "", script?.wpm || settings.wpm), [script?.text, script?.wpm, settings.wpm]);
  const words = stats.words;
  const matches = useMemo(() => words.map((word) => word.match), [words]);
  const follow = useVoiceFollow(mode === "voice" && playing, matches, script?.id ?? null);
  const cursor = mode === "voice" ? follow.cursor : anchorCursor;

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    if (!script) return;
    const saved = Number(sessionStorage.getItem(`linterna:cursor:${script.id}`) || 0);
    if (Number.isFinite(saved) && saved > 0) {
      setAnchorCursor(saved);
      follow.setCursor(saved);
    }
    // only when the script changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script?.id]);

  useEffect(() => {
    if (!script) return;
    sessionStorage.setItem(`linterna:cursor:${script.id}`, String(cursor));
  }, [cursor, script]);

  useEffect(() => {
    if (count === null) return;
    if (count <= 0) {
      setCount(null);
      setPlaying(true);
      return;
    }
    const timer = window.setTimeout(() => setCount((value) => (value === null ? null : value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [count]);

  useEffect(() => {
    if (!playing) return;
    const origin = performance.now() - elapsedRef.current * 1000;
    let raf = 0;
    const tick = (now: number) => {
      elapsedRef.current = (now - origin) / 1000;
      if (now - lastUi.current > 250) {
        lastUi.current = now;
        setElapsed(elapsedRef.current);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  useEffect(() => {
    if (!playing) return;
    let lock: WakeLockSentinel | null = null;
    let alive = true;
    const acquire = () => {
      if (!navigator.wakeLock || !alive) return;
      void navigator.wakeLock.request("screen").then((sent) => {
        lock = sent;
      }).catch(() => undefined);
    };
    acquire();
    const onVis = () => {
      if (document.visibilityState === "visible") acquire();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVis);
      void lock?.release();
    };
  }, [playing]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const measure = () => {
      const origin = scroller.getBoundingClientRect().top - scroller.scrollTop;
      const next: number[] = [];
      scroller.querySelectorAll<HTMLElement>("[data-i]").forEach((node) => {
        next[Number(node.dataset.i || 0)] = node.getBoundingClientRect().top - origin;
      });
      offsetsRef.current = next;
      pausesRef.current = [...scroller.querySelectorAll<HTMLElement>("[data-pause]")].map((node) => ({
        id: node.dataset.pause || "",
        top: node.getBoundingClientRect().top - origin,
        seconds: Number(node.dataset.seconds || 1),
      }));
      const host = scroller.parentElement;
      if (host) {
        const y = scroller.getBoundingClientRect().top - host.getBoundingClientRect().top + scroller.clientHeight * settings.anchor;
        const nextTop = `${Math.round(y)}px`;
        setGuideTop((prev) => (prev === nextTop ? prev : nextTop));
      }
    };
    measure();
    const observer = new ResizeObserver(() => measure());
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [script?.text, settings.fontPx, settings.leading, settings.tracking, settings.margin, settings.font, settings.mirrorY, settings.anchor, words.length]);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    lastFrame.current = 0;
    const tick = (now: number) => {
      const dt = lastFrame.current ? (now - lastFrame.current) / 1000 : 0;
      lastFrame.current = now;
      const scroller = scrollerRef.current;
      if (scroller && script) {
        if (mode === "roll" && playingRef.current && now > holdRef.current && now > pauseUntil.current) {
          const speech = Math.max(0.4, stats.seconds - stats.pauseSec);
          pxRef.current = pixelsPerSecond(scroller.scrollTop, scroller.scrollHeight, scroller.clientHeight, speech);
          const step = advanceScroll(scroller.scrollTop, pxRef.current, dt, carryRef.current);
          carryRef.current = step.carry;
          scroller.scrollTop = step.top;
          const lineY = scroller.scrollTop + scroller.clientHeight * settings.anchor;
          for (const pause of pausesRef.current) {
            if (!pause.id || consumed.current.has(pause.id)) continue;
            if (pause.top < lineY) {
              consumed.current.add(pause.id);
              pauseUntil.current = performance.now() + pause.seconds * 1000;
            }
          }
        }
        if (mode !== "voice") {
          const lineY = scroller.scrollTop + scroller.clientHeight * settings.anchor;
          const best = wordAtLine(offsetsRef.current, lineY);
          setAnchorCursor((prev) => (prev === best ? prev : best));
        } else {
          const top = offsetsRef.current[follow.cursor];
          if (top !== undefined && now > holdRef.current) {
            const delta = top - scroller.clientHeight * settings.anchor - scroller.scrollTop;
            if (Math.abs(delta) > 6) scroller.scrollTop += reduced ? delta : delta * 0.35;
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mode, script, settings.anchor, stats.seconds, stats.pauseSec, follow.cursor]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (event.code === "Space") {
        event.preventDefault();
        setPlaying((value) => !value);
      } else if (event.code === "ArrowDown" || event.code === "PageDown") {
        event.preventDefault();
        if (mode === "manual" && scrollerRef.current) scrollerRef.current.scrollTop += 80;
        else {
          const current = useStudio.getState();
          const active = current.scripts.find((item) => item.id === current.activeScriptId);
          if (active) current.patchScript(active.id, { wpm: Math.min(220, (active.wpm || current.settings.wpm) + 5) });
        }
      } else if (event.code === "ArrowUp" || event.code === "PageUp") {
        event.preventDefault();
        if (mode === "manual" && scrollerRef.current) scrollerRef.current.scrollTop -= 80;
        else {
          const current = useStudio.getState();
          const active = current.scripts.find((item) => item.id === current.activeScriptId);
          if (active) current.patchScript(active.id, { wpm: Math.max(80, (active.wpm || current.settings.wpm) - 5) });
        }
      } else if (event.code === "Home") {
        scrollerRef.current?.scrollTo({ top: 0 });
        follow.setCursor(0);
        setAnchorCursor(0);
        consumed.current.clear();
      } else if (event.code === "Escape") {
        setScreen("editor");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, setScreen, follow]);

  useEffect(() => {
    return () => {
      const report = follow.report();
      if (report) setReport(report);
    };
    // persist the latest reading when leaving the stage
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scenes = useMemo(() => {
    const marks: { title: string; at: number }[] = [];
    let next = 0;
    for (const beat of stats.beats) {
      if (beat.kind === "scene") marks.push({ title: beat.title, at: next });
      if (beat.kind === "speech") next += beat.words.length;
    }
    return marks;
  }, [stats.beats]);

  if (!script) {
    return (
      <div className="px-4 py-10">
        <button type="button" className="btn btn-secondary" onClick={() => setScreen("library")}>
          Escolher roteiro
        </button>
      </div>
    );
  }

  const wpm = script.wpm || settings.wpm;
  const progress = words.length ? Math.min(1, cursor / words.length) : 0;
  const font =
    settings.font === "lexend"
      ? "var(--font-prompt)"
      : settings.font === "instrument"
        ? "var(--font-sans)"
        : "system-ui, sans-serif";

  const restart = () => {
    setPlaying(false);
    elapsedRef.current = 0;
    setElapsed(0);
    consumed.current.clear();
    pauseUntil.current = 0;
    follow.setCursor(0);
    setAnchorCursor(0);
    scrollerRef.current?.scrollTo({ top: 0 });
  };

  const jumpTo = (index: number) => {
    follow.setCursor(index);
    setAnchorCursor(index);
    const node = scrollerRef.current?.querySelector<HTMLElement>(`[data-i="${index}"]`);
    node?.scrollIntoView({ block: "center" });
  };

  return (
    <div className={`relative flex h-full min-h-0 flex-col ${READ[settings.readMode]}`}>
      <div className="absolute top-0 right-0 left-0 z-20 h-1 bg-line">
        <div className="h-full origin-left bg-amber" style={{ transform: `scaleX(${progress})` }} />
      </div>
      <header className="z-20 flex flex-col gap-2 px-3 pt-3 pb-2">
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => setScreen("editor")}>
            <ChevronLeft className="size-4" />
            Sair
          </button>
          <span className="ml-auto text-sm tabular-nums">
            {formatClock(elapsed)} / {formatClock(stats.seconds)}
          </span>
          <button type="button" className="btn btn-primary" onClick={() => (playing ? setPlaying(false) : setCount(settings.countdown))}>
            {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            {playing ? "Pausa" : "Iniciar"}
          </button>
        </div>
        <div className="grid grid-cols-3 rounded-lg border border-line p-1">
          {MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              className="btn btn-ghost px-2"
              aria-current={mode === item.id ? "true" : undefined}
              onClick={() => updateSettings({ rollMode: item.id })}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>
      {scenes.length > 1 ? (
        <div className="z-20 flex gap-2 overflow-x-auto px-3 pb-2">
          {scenes.map((scene) => (
            <button key={`${scene.title}-${scene.at}`} type="button" className="btn btn-ghost max-w-56 shrink-0" onClick={() => jumpTo(scene.at)}>
              <span className="min-w-0 truncate">{scene.title}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div
        ref={scrollerRef}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
        onPointerDown={() => {
          holdRef.current = performance.now() + 1400;
        }}
      >
        <div
          className="pt-[18dvh] pb-[55dvh]"
          style={{
            transform: `scaleX(${settings.mirrorX ? -1 : 1}) scaleY(${settings.mirrorY ? -1 : 1})`,
            fontFamily: font,
            fontSize: `${settings.fontPx}px`,
            lineHeight: settings.leading,
            letterSpacing: `${settings.tracking}em`,
            paddingInline: `${settings.margin}%`,
            maxWidth: `${stageWidth}%`,
            marginInline: "auto",
            textAlign: stageCenter ? "center" : "start",
          }}
        >
          <p className="mb-8 text-sm opacity-70">{script.title}</p>
          {stats.beats.map((beat) => {
            if (beat.kind === "note") return null;
            if (beat.kind === "scene")
              return (
                <p key={beat.id} className="mt-10 mb-4 text-xs font-semibold tracking-[0.18em] uppercase opacity-70">
                  {beat.title}
                </p>
              );
            if (beat.kind === "pause")
              return (
                <p
                  key={beat.id}
                  data-pause={beat.id}
                  data-seconds={beat.seconds}
                  className="my-8 text-center text-sm opacity-60"
                >
                  pausa {String(beat.seconds).replace(".", ",")}s
                </p>
              );
            return (
              <p key={beat.id} className="mb-[0.65em]">
                {beat.words.map((word) => {
                  const active = word.index === Math.min(cursor, Math.max(0, words.length - 1)) && cursor < words.length;
                  return (
                    <button
                      key={word.index}
                      type="button"
                      data-i={word.index}
                      className={`prompt-word ${
                        active ? "bg-amber text-ink" : word.hard ? "underline decoration-amber decoration-2 underline-offset-[0.18em]" : ""
                      }`}
                      onClick={() => {
                        follow.setCursor(word.index);
                        setAnchorCursor(word.index);
                      }}
                    >
                      {word.display}
                    </button>
                  );
                })}
              </p>
            );
          })}
          {words.length === 0 ? <p className="opacity-70">Este roteiro não tem fala. As instruções entre [[ ]] ficam de fora.</p> : null}
          {cursor >= words.length && words.length > 0 ? <p className="mt-10 text-sm opacity-70">Fim do roteiro.</p> : null}
        </div>
      </div>

      <div
        className="pointer-events-none absolute right-0 left-0 z-10 h-px bg-amber opacity-80"
        style={{ top: guideTop }}
      />

      {count !== null && count > 0 ? (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-bg/80">
          <span className="text-7xl font-semibold text-amber tabular-nums">{count}</span>
        </div>
      ) : null}

      <footer className="z-20 flex flex-col gap-3 border-t border-line bg-bg/95 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-fg">
        {follow.error ? <p className="text-sm text-rec">{follow.error}</p> : null}
        {mode === "voice" && !speechSupported() ? (
          <p className="text-sm text-muted">Reconhecimento de voz pede Chrome no Android. O ritmo manual continua disponível.</p>
        ) : null}
        {mode === "voice" && follow.repeatAt !== null ? (
          <p className="text-sm text-amber-fg">
            Frase repetida.{" "}
            <button type="button" className="underline" onClick={() => jumpTo(follow.repeatAt ?? 0)}>
              Voltar ao trecho
            </button>
          </p>
        ) : null}
        <label className="block text-sm text-muted">
          Letra {settings.fontPx} px
          <input
            type="range"
            className="w-full accent-amber"
            min={14}
            max={96}
            step={1}
            value={settings.fontPx}
            aria-label="Tamanho da letra no palco"
            onChange={(event) => updateSettings({ fontPx: Number(event.target.value) })}
          />
        </label>
        <label className="block text-sm text-muted">
          Largura do texto {stageWidth}%
          <input
            type="range"
            className="w-full accent-amber"
            min={28}
            max={100}
            step={1}
            value={stageWidth}
            aria-label="Largura do texto no palco"
            onChange={(event) => setStageWidth(Number(event.target.value))}
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-w-48 flex-1 items-center gap-3 text-sm">
            <span className="text-muted">WPM</span>
            <input
              type="range"
              min={80}
              max={220}
              value={wpm}
              aria-label="Velocidade em palavras por minuto"
              className="w-full accent-amber"
              onChange={(e) => useStudio.getState().patchScript(script.id, { wpm: Number(e.target.value) })}
            />
            <span className="w-8 tabular-nums">{wpm}</span>
          </label>
          <button type="button" className="btn btn-secondary" onClick={() => updateSettings({ fontPx: Math.max(14, settings.fontPx - 2) })}>
            A−
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => updateSettings({ fontPx: Math.min(96, settings.fontPx + 2) })}>
            A+
          </button>
          <button type="button" className="btn btn-secondary" aria-pressed={stageCenter} onClick={() => setStageCenter((value) => !value)}>
            {stageCenter ? "Centralizado" : "Centralizar"}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={() => updateSettings({ mirrorX: !settings.mirrorX })}
            aria-pressed={settings.mirrorX}
            aria-label="Espelhar na horizontal"
            title="Espelhar na horizontal"
          >
            <FlipHorizontal className="size-4" />
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={() => updateSettings({ mirrorY: !settings.mirrorY })}
            aria-pressed={settings.mirrorY}
            aria-label="Espelhar na vertical"
            title="Espelhar na vertical"
          >
            <FlipVertical className="size-4" />
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => updateSettings({ readMode: ORDER[(ORDER.indexOf(settings.readMode) + 1) % ORDER.length] })}
          >
            Contraste
          </button>
          <button type="button" className="btn btn-secondary btn-icon" onClick={restart} aria-label="Reiniciar do começo" title="Reiniciar do começo">
            <RotateCcw className="size-4" />
          </button>
          <button type="button" className="btn btn-ghost" aria-expanded={looksOpen} onClick={() => setLooksOpen((value) => !value)}>
            {looksOpen ? "Menos" : "Aparência"}
          </button>
        </div>
        {looksOpen ? (
        <div className="flex flex-wrap gap-2">
          <label className="flex items-center gap-2 text-sm text-muted">
            Entrelinha
            <input
              type="range"
              min={1.15}
              max={1.9}
              step={0.05}
              value={settings.leading}
              aria-label="Espaçamento entre linhas"
              className="accent-amber"
              onChange={(e) => updateSettings({ leading: Number(e.target.value) })}
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-muted">
            Espaço
            <input
              type="range"
              min={-0.03}
              max={0.12}
              step={0.01}
              value={settings.tracking}
              aria-label="Espaçamento entre letras"
              className="accent-amber"
              onChange={(e) => updateSettings({ tracking: Number(e.target.value) })}
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-muted">
            Fonte
            <select
              className="field w-auto"
              value={settings.font}
              aria-label="Fonte do palco"
              onChange={(e) => updateSettings({ font: e.target.value as typeof settings.font })}
            >
              <option value="lexend">Lexend</option>
              <option value="instrument">Instrument</option>
              <option value="system">Sistema</option>
            </select>
          </label>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              const next = settings.countdown === 0 ? 3 : settings.countdown === 3 ? 5 : 0;
              updateSettings({ countdown: next });
            }}
          >
            Contagem {settings.countdown ? `${settings.countdown}s` : "off"}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              const el = document.documentElement;
              if (document.fullscreenElement) void document.exitFullscreen();
              else void el.requestFullscreen?.().catch(() => undefined);
              const orientation = screen.orientation as ScreenOrientation & { lock?: (mode: string) => Promise<void> };
              void orientation.lock?.("landscape").catch(() => undefined);
            }}
          >
            Tela cheia
          </button>
        </div>
        ) : null}
      </footer>
      <span className="sr-only">{spokenWords(stats.beats).length} palavras faladas</span>
    </div>
  );
}
