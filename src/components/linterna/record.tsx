import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronLeft, RotateCcw, SwitchCamera } from "lucide-react";
import { idbDel, idbSet, storageRoom } from "@/lib/linterna/storage";
import { canAddTake, TAKE_LIMIT } from "@/lib/linterna/persist";
import { useActiveScript, useStudio } from "@/lib/linterna/store";
import { formatClock, scriptStats } from "@/lib/linterna/text";
import { uid, type Aspect, type CaptionCue } from "@/lib/linterna/types";
import { useVoiceFollow } from "@/lib/linterna/use-voice-follow";
import { scrollAt, wordAtLine } from "@/lib/linterna/roll";
import { downloadBlob } from "./ui";

type Preset = "480" | "720" | "1080";
type Look = "neutro" | "quente" | "frio" | "contraste";
type Caps = MediaTrackCapabilities & {
  zoom?: { min?: number; max?: number };
  exposureCompensation?: { min?: number; max?: number };
  focusDistance?: { min?: number; max?: number };
  focusMode?: string[];
};

const LOOK_FILTER: Record<Look, string> = {
  neutro: "none",
  quente: "contrast(1.05) saturate(1.12) sepia(0.16)",
  frio: "contrast(1.04) saturate(0.82)",
  contraste: "contrast(1.2) saturate(1.05)",
};

const LOOKS: { id: Look; label: string }[] = [
  { id: "neutro", label: "Neutro" },
  { id: "quente", label: "Quente" },
  { id: "frio", label: "Frio" },
  { id: "contraste", label: "Contraste" },
];

function frameSize(aspect: Aspect, preset: Preset) {
  const long = preset === "1080" ? 1280 : preset === "720" ? 960 : 640;
  const short = Math.round((long * 9) / 16);
  if (aspect === "16:9") return { w: long, h: short };
  if (aspect === "9:16") return { w: short, h: long };
  const side = preset === "1080" ? 720 : preset === "720" ? 640 : 480;
  return { w: side, h: side };
}

function pickMime() {
  const types = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

type PromptBox = { x: number; y: number; w: number; h: number };

const promptMemory: { box: PromptBox; px: number; rate: Record<Aspect, number> } = {
  box: { x: 8, y: 4, w: 84, h: 70 },
  px: 32,
  rate: { "9:16": 0.35, "16:9": 1, "1:1": 0.7 },
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function Record() {
  const script = useActiveScript();
  const setScreen = useStudio((s) => s.setScreen);
  const addTake = useStudio((s) => s.addTake);
  const settings = useStudio((s) => s.settings);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mimeRef = useRef("");
  const recordingRef = useRef(false);
  const startedAt = useRef(0);
  const discardRef = useRef(false);
  const cuesRef = useRef<CaptionCue[]>([]);
  const cueStart = useRef(0);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [preset, setPreset] = useState<Preset>("720");
  const [fps, setFps] = useState(30);
  const [aspect, setAspect] = useState<Aspect>("9:16");
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [micId, setMicId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [actual, setActual] = useState("");
  const [caps, setCaps] = useState<Caps | null>(null);
  const [level, setLevel] = useState(0);
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const elapsedHold = useRef(0);
  const [count, setCount] = useState<number | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [promptOn, setPromptOn] = useState(true);
  const [promptBox, setPromptBox] = useState<PromptBox>(promptMemory.box);
  const [promptPx, setPromptPx] = useState(promptMemory.px);
  const [rollRate, setRollRate] = useState<Record<Aspect, number>>(promptMemory.rate);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [topOpen, setTopOpen] = useState(false);
  const [promptCenter, setPromptCenter] = useState(false);
  const [promptCursor, setPromptCursor] = useState(0);
  const [mobile, setMobile] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [exposure, setExposure] = useState(0);
  const [focus, setFocus] = useState(0);
  const [look, setLook] = useState<Look>("neutro");
  const [bedName, setBedName] = useState<string | null>(null);
  const lookRef = useRef<Look>("neutro");
  const logoImg = useRef<HTMLImageElement | null>(null);
  const logoUrl = useRef<string | null>(null);
  const bedUrl = useRef<string | null>(null);
  const hasBed = useRef(false);
  const bedAudio = useRef<HTMLAudioElement | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const prompterRef = useRef<HTMLDivElement>(null);
  const rateRef = useRef(promptMemory.rate["9:16"]);
  rateRef.current = rollRate[aspect] ?? 1;
  promptMemory.box = promptBox;
  promptMemory.px = promptPx;
  promptMemory.rate = rollRate;
  const meterCtx = useRef<AudioContext | null>(null);
  const quietSamples = useRef(0);
  const loudSamples = useRef(0);
  const lineMark = useRef(-1);
  const bedCtx = useRef<AudioContext | null>(null);
  const bedDest = useRef<MediaStreamAudioDestinationNode | null>(null);
  const micNode = useRef<MediaStreamAudioSourceNode | null>(null);
  const aspectRef = useRef(aspect);
  const presetRef = useRef(preset);
  const fpsRef = useRef(fps);
  const captureRef = useRef<CanvasCaptureMediaStreamTrack | null>(null);
  const lastCapture = useRef(0);
  aspectRef.current = aspect;
  presetRef.current = preset;
  fpsRef.current = fps;
  lookRef.current = look;
  recordingRef.current = recording;

  const stats = useMemo(() => scriptStats(script?.text ?? "", script?.wpm || settings.wpm), [script?.text, script?.wpm, settings.wpm]);
  const matches = useMemo(() => stats.words.map((word) => word.match), [stats.words]);
  const speechLines = useMemo(() => {
    const lines: { start: number; end: number; text: string }[] = [];
    for (const beat of stats.beats) {
      if (beat.kind !== "speech" || beat.words.length === 0) continue;
      lines.push({
        start: beat.words[0].index,
        end: beat.words[beat.words.length - 1].index + 1,
        text: beat.words.map((word) => word.display).join(" "),
      });
    }
    return lines;
  }, [stats.beats]);
  const speechLinesRef = useRef(speechLines);
  speechLinesRef.current = speechLines;
  const follow = useVoiceFollow(voiceOn && recording, matches, script?.id ?? null);
  const promptRun = useRef(false);
  promptRun.current = Boolean(script) && promptOn && recording && !paused;
  const rollClock = useRef(0);
  const speechRef = useRef(8);
  const voiceRef = useRef(false);
  const heardRef = useRef(0);
  speechRef.current = Math.max(0.4, stats.seconds - stats.pauseSec);
  voiceRef.current = voiceOn;
  heardRef.current = follow.cursor;
  const lastFrame = useRef(0);
  const offsetsRef = useRef<number[]>([]);
  const pausesRef = useRef<{ id: string; top: number; seconds: number }[]>([]);
  const pauseUntil = useRef(0);
  const consumed = useRef<Set<string>>(new Set());

  useEffect(() => {
    setMobile(/Android|iPhone|iPad|iPod/i.test(navigator.userAgent));
  }, []);

  useEffect(() => {
    if (recording) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = frameSize(aspect, preset);
    if (canvas.width !== size.w || canvas.height !== size.h) {
      canvas.width = size.w;
      canvas.height = size.h;
    }
  }, [aspect, preset, recording]);

  useEffect(() => {
    if (recording) return;
    const scroller = prompterRef.current;
    if (scroller) scroller.scrollTop = 0;
    rollClock.current = 0;
    lastFrame.current = 0;
    pauseUntil.current = 0;
    consumed.current.clear();
    setPromptCursor(0);
  }, [recording, script?.id]);

  useEffect(() => {
    const root = prompterRef.current;
    if (!root) return;
    const measure = () => {
      const origin = root.getBoundingClientRect().top - root.scrollTop;
      const next: number[] = [];
      root.querySelectorAll<HTMLElement>("[data-i]").forEach((node) => {
        next[Number(node.dataset.i || 0)] = node.getBoundingClientRect().top - origin;
      });
      offsetsRef.current = next;
      pausesRef.current = [...root.querySelectorAll<HTMLElement>("[data-pause]")].map((node) => ({
        id: node.dataset.pause || "",
        top: node.getBoundingClientRect().top - origin,
        seconds: Number(node.dataset.seconds || 1),
      }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [script?.text, promptPx, promptOn, promptBox.w, promptBox.h, promptBox.x, promptBox.y]);

  useEffect(() => {
    let raf = 0;
    const anchor = 0.22;
    const tick = (now: number) => {
      const scroller = prompterRef.current;
      if (scroller && promptRun.current && now > pauseUntil.current) {
        const dt = lastFrame.current ? Math.min(0.25, (now - lastFrame.current) / 1000) : 0;
        rollClock.current += dt;
        const speed = Math.max(0.15, rateRef.current);
        const duration = Math.max(4, speechRef.current / speed);
        const distance = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        scroller.scrollTop = scrollAt(rollClock.current, duration, distance);
        const lineY = scroller.scrollTop + scroller.clientHeight * anchor;
        for (const pause of pausesRef.current) {
          if (!pause.id || consumed.current.has(pause.id)) continue;
          if (!Number.isFinite(pause.seconds) || pause.seconds <= 0) continue;
          if (pause.top < lineY) {
            consumed.current.add(pause.id);
            pauseUntil.current = now + pause.seconds * 1000;
          }
        }
        const heard = voiceRef.current && heardRef.current > 0 ? heardRef.current : wordAtLine(offsetsRef.current, lineY);
        setPromptCursor((prev) => (prev === heard ? prev : heard));
      }
      lastFrame.current = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [voiceOn, follow.cursor, stats.seconds, stats.pauseSec]);

  useEffect(() => {
    if (!voiceOn || !recording) return;
    const lines = speechLinesRef.current;
    const index = lines.findIndex((item) => follow.cursor >= item.start && follow.cursor < item.end);
    if (index === lineMark.current) return;
    const prev = lines[lineMark.current];
    const now = (performance.now() - startedAt.current) / 1000;
    if (prev && now > cueStart.current) {
      cuesRef.current.push({ start: cueStart.current, end: now, text: prev.text });
      cueStart.current = now;
    }
    lineMark.current = index;
  }, [follow.cursor, recording, voiceOn]);

  useEffect(() => {
    let dead = false;
    let audioCtx: AudioContext | null = null;
    let raf = 0;
    const stopTracks = () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
    const open = async () => {
      stopTracks();
      setError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: micId ? { deviceId: { exact: micId }, echoCancellation: true, noiseSuppression: true } : { echoCancellation: true, noiseSuppression: true },
          video: {
            facingMode: facing,
            width: { ideal: frameSize(aspect, preset).w },
            height: { ideal: frameSize(aspect, preset).h },
            frameRate: { ideal: fps },
          },
        });
        if (dead) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          video.muted = true;
          await video.play().catch(() => undefined);
        }
        const track = stream.getVideoTracks()[0];
        const settingsNow = track?.getSettings();
        setActual(settingsNow ? `${settingsNow.width ?? "?"}×${settingsNow.height ?? "?"} · ${Math.round(settingsNow.frameRate || 0) || "?"} fps` : "");
        const capabilities = (track?.getCapabilities?.() ?? {}) as Caps;
        setCaps(capabilities);
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (!dead) setMics(devices.filter((device) => device.kind === "audioinput"));
        const audioTrack = stream.getAudioTracks()[0];
        if (audioTrack) {
          audioCtx = new AudioContext();
          meterCtx.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(new MediaStream([audioTrack]));
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const buf = new Uint8Array(analyser.fftSize);
          let lastMeter = 0;
          const meter = (now: number) => {
            if (now - lastMeter > 120) {
              lastMeter = now;
              analyser.getByteTimeDomainData(buf);
              let sum = 0;
              for (const value of buf) {
                const x = (value - 128) / 128;
                sum += x * x;
              }
              const levelNow = Math.min(1, Math.sqrt(sum / buf.length) * 3);
              setLevel(levelNow);
              if (recordingRef.current) {
                if (levelNow < 0.02) quietSamples.current += 1;
                else loudSamples.current += 1;
              }
            }
            raf = requestAnimationFrame(meter);
          };
          meter(performance.now());
        }
      } catch {
        if (!dead) setError("Não consegui abrir câmera ou microfone. Permita o acesso e tente de novo.");
      }
    };
    void open();
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      void audioCtx?.close();
      const recorder = recorderRef.current;
      const release = () => streamRef.current?.getTracks().forEach((track) => track.stop());
      if (recorder && recorder.state !== "inactive") {
        recorder.addEventListener("stop", release, { once: true });
        recorder.stop();
      } else release();
    };
  }, [facing, micId, preset, fps, aspect]);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (canvas && video && video.readyState >= 2) {
        const size = frameSize(aspectRef.current, presetRef.current);
        if (!recordingRef.current && (canvas.width !== size.w || canvas.height !== size.h)) {
          canvas.width = size.w;
          canvas.height = size.h;
        }
        if (canvas.width === 0) {
          canvas.width = size.w;
          canvas.height = size.h;
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const vw = video.videoWidth || canvas.width;
          const vh = video.videoHeight || canvas.height;
          const scale = Math.max(canvas.width / vw, canvas.height / vh);
          const dw = vw * scale;
          const dh = vh * scale;
          ctx.save();
          ctx.filter = LOOK_FILTER[lookRef.current];
          ctx.drawImage(video, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
          ctx.restore();
          const logo = logoImg.current;
          if (logo && logo.complete && logo.naturalWidth > 0) {
            const h = Math.max(36, Math.round(canvas.height * 0.09));
            const w = Math.round((logo.naturalWidth / logo.naturalHeight) * h);
            ctx.drawImage(logo, 24, canvas.height - h - 24, w, h);
          }
        }
      }
      const track = captureRef.current;
      if (recordingRef.current && track && canvas && canvas.width > 0) {
        const now = performance.now();
        const gap = 1000 / Math.max(1, fpsRef.current);
        if (now - lastCapture.current >= gap - 1) {
          lastCapture.current = now;
          track.requestFrame();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!recording || paused) return;
    const origin = performance.now() - elapsedHold.current * 1000;
    const timer = window.setInterval(() => {
      elapsedHold.current = (performance.now() - origin) / 1000;
      setElapsed(elapsedHold.current);
    }, 200);
    return () => window.clearInterval(timer);
  }, [recording, paused]);

  useEffect(() => {
    if (count === null) return;
    if (count <= 0) {
      setCount(null);
      start();
      return;
    }
    const timer = window.setTimeout(() => setCount((value) => (value === null ? null : value - 1)), 1000);
    return () => window.clearTimeout(timer);
    // start is stable enough for the countdown tick
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  useEffect(() => {
    const flush = () => {
      if (!recordingRef.current || chunksRef.current.length === 0) return;
      const blob = new Blob(chunksRef.current, { type: mimeRef.current || "video/webm" });
      void idbSet("partial-blob", blob);
      void idbSet("partial-meta", { at: Date.now(), mime: mimeRef.current, aspect: aspectRef.current, name: script?.title || "Take interrompido" });
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") {
        flush();
        if (recordingRef.current) {
          setError("A aba foi para segundo plano. A captura do quadro pode ter congelado até você voltar.");
        }
      }
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
    };
  }, [script?.title]);

  const apply = async (advanced: object) => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [advanced] } as MediaTrackConstraints);
    } catch {
      setError("Este aparelho não aceitou esse ajuste de câmera.");
    }
  };

  const start = async () => {
    discardRef.current = false;
    const room = await storageRoom();
    if (room && room.quota > 0 && room.quota - room.used < 20 * 1024 * 1024) {
      setError("Quase sem espaço neste aparelho. Apague takes ou exporte um backup antes de gravar.");
      return;
    }
    if (!canAddTake(useStudio.getState().takes.length)) {
      setError(`Há ${TAKE_LIMIT} gravações. Apague uma em Takes antes de gravar outra.`);
      return;
    }
    void meterCtx.current?.resume();
    quietSamples.current = 0;
    loudSamples.current = 0;
    lineMark.current = -1;
    const canvas = canvasRef.current;
    const stream = streamRef.current;
    if (!canvas || !stream) {
      setError("A câmera ainda não está pronta.");
      return;
    }
    const size = frameSize(aspect, preset);
    canvas.width = size.w;
    canvas.height = size.h;
    const paint = canvas.getContext("2d");
    if (paint) {
      paint.fillStyle = "#000";
      paint.fillRect(0, 0, canvas.width, canvas.height);
    }
    const mixed = canvas.captureStream(0);
    const captured = mixed.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
    captureRef.current = captured ?? null;
    captured?.requestFrame();
    const mic = stream.getAudioTracks()[0];
    const bed = bedAudio.current;
    if (hasBed.current && bed && mic) {
      if (!bedCtx.current) {
        const ctx = new AudioContext();
        const dest = ctx.createMediaStreamDestination();
        const src = ctx.createMediaElementSource(bed);
        const gain = ctx.createGain();
        gain.gain.value = 0.18;
        src.connect(gain);
        gain.connect(dest);
        bedCtx.current = ctx;
        bedDest.current = dest;
      }
      micNode.current?.disconnect();
      const dest = bedDest.current;
      const audioCtx = bedCtx.current;
      if (!dest || !audioCtx) {
        mixed.addTrack(mic);
      } else {
        const micSrc = audioCtx.createMediaStreamSource(new MediaStream([mic]));
        micSrc.connect(dest);
        micNode.current = micSrc;
        void audioCtx.resume();
        bed.currentTime = 0;
        void bed.play().catch(() => setError("A trilha não tocou. O microfone segue na gravação."));
        const mixedAudio = dest.stream.getAudioTracks()[0];
        if (mixedAudio) mixed.addTrack(mixedAudio);
        else mixed.addTrack(mic);
      }
    } else if (mic) {
      mixed.addTrack(mic);
    }
    const mime = pickMime();
    mimeRef.current = mime;
    chunksRef.current = [];
    cuesRef.current = [];
    cueStart.current = 0;
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(mixed, mime ? { mimeType: mime } : undefined);
    } catch {
      setError("Este navegador não consegue gravar vídeo aqui.");
      return;
    }
    recorder.ondataavailable = (event) => {
      if (!event.data.size) return;
      chunksRef.current.push(event.data);
      const index = chunksRef.current.length;
      void idbSet(`partial-chunk:${index}`, event.data);
      void idbSet("partial-meta", {
        at: Date.now(),
        mime: mimeRef.current,
        aspect: aspectRef.current,
        name: script?.title || "Take interrompido",
        chunks: index,
      });
    };
    recorder.onstop = () => {
      void finish(recorder.mimeType || mime);
    };
    recorderRef.current = recorder;
    startedAt.current = performance.now();
    recorder.start(1000);
    captureRef.current?.requestFrame();
    lastCapture.current = performance.now();
    setRecording(true);
    setPaused(false);
    elapsedHold.current = 0;
    setElapsed(0);
  };

  const finish = async (mime: string) => {
    setRecording(false);
    setPaused(false);
    if (discardRef.current) {
      discardRef.current = false;
      const parts = chunksRef.current.length;
      chunksRef.current = [];
      cuesRef.current = [];
      elapsedHold.current = 0;
      setElapsed(0);
      try {
        await idbDel("partial-blob");
        await idbDel("partial-meta");
        for (let i = 1; i <= parts; i++) await idbDel(`partial-chunk:${i}`);
      } catch {
        /* sem dados parciais para limpar */
      }
      return;
    }
    const blob = new Blob(chunksRef.current, { type: mime || "video/webm" });
    if (!blob.size) return;
    const openLine = speechLinesRef.current[lineMark.current];
    if (openLine && elapsedHold.current > cueStart.current) {
      cuesRef.current.push({ start: cueStart.current, end: elapsedHold.current, text: openLine.text });
    }
    if (loudSamples.current === 0 && quietSamples.current > 4) {
      setError("O medidor ficou no zero. Confira o microfone — o vídeo pode ter saído mudo.");
    }
    const id = uid();
    const name = script ? script.title : "Take sem roteiro";
    let saved = true;
    try {
      await idbSet(`blob:${id}`, blob);
      await idbDel("partial-blob");
      await idbDel("partial-meta");
      for (let i = 1; i <= chunksRef.current.length; i++) await idbDel(`partial-chunk:${i}`);
    } catch {
      saved = false;
      setError("A gravação não coube no aparelho. O arquivo foi baixado mesmo assim.");
    }
    if (saved) {
      addTake({
        id,
        scriptId: script?.id ?? null,
        name,
        createdAt: Date.now(),
        durationMs: Math.round(elapsedHold.current * 1000),
        mime: blob.type,
        aspect,
        captions: cuesRef.current.filter((cue) => cue.text.trim()),
      });
    }
    const ext = blob.type.includes("mp4") ? "mp4" : "webm";
    downloadBlob(`${name.replace(/\s+/g, "-")}.${ext}`, blob);
    chunksRef.current = [];
  };

  const stop = () => {
    bedAudio.current?.pause();
    micNode.current?.disconnect();
    micNode.current = null;
    captureRef.current?.requestFrame();
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      if (recorder.state === "recording") recorder.requestData();
      recorder.stop();
    } else setRecording(false);
    setPaused(false);
    captureRef.current = null;
  };

  const togglePause = () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (recorder.state === "recording") {
      recorder.pause();
      bedAudio.current?.pause();
      setPaused(true);
      return;
    }
    if (recorder.state === "paused") {
      recorder.resume();
      void bedAudio.current?.play().catch(() => undefined);
      setPaused(false);
    }
  };

  /** Só com a gravação pausada. Descarta o take em andamento e deixa tudo pronto para gravar de novo. */
  const restartTake = () => {
    const recorder = recorderRef.current;
    if (!paused || !recorder || recorder.state === "inactive") return;
    if (!confirmRestart) {
      setConfirmRestart(true);
      return;
    }
    setConfirmRestart(false);
    discardRef.current = true;
    follow.setCursor(0);
    stop();
  };

  useEffect(() => {
    if (!paused) {
      setConfirmRestart(false);
      return;
    }
    if (!confirmRestart) return;
    const timer = window.setTimeout(() => setConfirmRestart(false), 4000);
    return () => window.clearTimeout(timer);
  }, [paused, confirmRestart]);

  useEffect(() => {
    const bed = bedAudio.current;
    return () => {
      bed?.pause();
      if (logoUrl.current) URL.revokeObjectURL(logoUrl.current);
      void bedCtx.current?.close();
      if (bedUrl.current) URL.revokeObjectURL(bedUrl.current);
    };
  }, []);

  const lines = stats.words.slice(follow.cursor, follow.cursor + 18);
  const locked = recording || count !== null;
  const dragRef = useRef<{ mode: "move" | "resize"; px: number; py: number; box: PromptBox } | null>(null);

  const onPromptPointerDown = (event: ReactPointerEvent<HTMLElement>, mode: "move" | "resize") => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { mode, px: event.clientX, py: event.clientY, box: promptBox };
  };

  const onPromptPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const dx = ((event.clientX - drag.px) / rect.width) * 100;
    const dy = ((event.clientY - drag.py) / rect.height) * 100;
    if (drag.mode === "move") {
      setPromptBox({
        ...drag.box,
        x: clamp(drag.box.x + dx, -40, 92),
        y: clamp(drag.box.y + dy, -40, 92),
      });
      return;
    }
    setPromptBox({
      ...drag.box,
      w: clamp(drag.box.w + dx, 8, 170),
      h: clamp(drag.box.h + dy, 6, 170),
    });
  };

  const onPromptPointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-bg">
      <div
        className="absolute inset-x-0 top-0 z-40"
        onMouseEnter={() => setTopOpen(true)}
        onMouseLeave={() => setTopOpen(false)}
      >
        <header
          className={`flex items-center gap-2 bg-bg/80 px-3 backdrop-blur-sm transition ${topOpen ? "py-3 opacity-100" : "h-8 overflow-hidden py-0 opacity-0"}`}
          onPointerDown={(event) => {
            if (event.pointerType === "touch") setTopOpen((value) => !value);
          }}
        >
          <button type="button" className="btn btn-ghost" onClick={() => setScreen(script ? "editor" : "library")}>
            <ChevronLeft className="size-4" />
            Sair
          </button>
          <span className={`text-sm tabular-nums ${recording ? "text-rec" : "text-muted"}`}>
            {paused ? "PAUSA " : recording ? "REC " : ""}
            {formatClock(elapsed)}
          </span>
          <span className="ml-auto text-xs text-muted">{actual}</span>
        </header>
      </div>
      <div ref={stageRef} className="relative min-h-0 flex-1 overflow-hidden bg-hc">
        <video ref={videoRef} className="pointer-events-none absolute h-px w-px opacity-0" muted playsInline />
        <audio ref={bedAudio} className="hidden" />
        <canvas ref={canvasRef} className="h-full w-full object-contain" />
        {script && promptOn ? (
          <div
            className="absolute z-20 cursor-grab border border-white/25 active:cursor-grabbing"
            style={{
              left: `${promptBox.x}%`,
              top: `${promptBox.y}%`,
              width: `${promptBox.w}%`,
              height: `${promptBox.h}%`,
              touchAction: "none",
            }}
            onPointerDown={(event) => onPromptPointerDown(event, "move")}
            onPointerMove={onPromptPointerMove}
            onPointerUp={onPromptPointerUp}
            onPointerCancel={onPromptPointerUp}
          >
            <div
              ref={prompterRef}
              className={`h-full overflow-y-auto text-white [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${promptCenter ? "text-center" : ""}`}
              style={{ fontSize: promptPx, lineHeight: 1.35, textShadow: "0 1px 2px rgba(0,0,0,0.9)" }}
            >
              <div className="px-[6%] pt-[18%] pb-[55%]">
                {stats.beats.map((beat) => {
                  if (beat.kind === "note") return null;
                  if (beat.kind === "scene")
                    return (
                      <p key={beat.id} className="mt-6 mb-3 text-xs font-semibold tracking-[0.16em] uppercase opacity-70">
                        {beat.title}
                      </p>
                    );
                  if (beat.kind === "pause")
                    return (
                      <p key={beat.id} data-pause={beat.id} data-seconds={beat.seconds} className="my-6 text-center text-sm opacity-70">
                        pausa {String(beat.seconds).replace(".", ",")}s
                      </p>
                    );
                  return (
                    <p key={beat.id} className="mb-[0.55em]">
                      {beat.words.map((word) => (
                        <span
                          key={word.index}
                          data-i={word.index}
                          className={word.index === promptCursor ? "rounded-md bg-amber px-[0.12em] text-ink" : ""}
                        >
                          {word.display}{" "}
                        </span>
                      ))}
                    </p>
                  );
                })}
              </div>
              <div aria-hidden="true" className="min-h-[55vh]" />
            </div>
            <div className="pointer-events-none absolute right-0 left-0 top-[28%] h-px bg-amber/80" />
            <button
              type="button"
              aria-label="Aumentar ou diminuir o quadro do roteiro"
              className="absolute right-0 bottom-0 z-10 size-8 cursor-nwse-resize rounded-tl-md bg-amber"
              style={{ touchAction: "none" }}
              onPointerDown={(event) => onPromptPointerDown(event, "resize")}
              onPointerMove={onPromptPointerMove}
              onPointerUp={onPromptPointerUp}
              onPointerCancel={onPromptPointerUp}
            />
          </div>
        ) : null}
        {script && voiceOn && !promptOn ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-bg/75 px-4 py-4 text-center text-xl leading-snug text-fg">
            {lines.map((word) => (
              <span key={word.index} className={word.index === follow.cursor ? "text-amber" : ""}>
                {word.display}{" "}
              </span>
            ))}
          </div>
        ) : null}
        {count !== null && count > 0 ? (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-bg/70 text-7xl font-semibold text-amber tabular-nums">
            {count}
          </div>
        ) : null}
      </div>
      <footer className={`shrink-0 px-3 pt-2 pb-[calc(4.25rem+env(safe-area-inset-bottom))] ${dockOpen ? "flex max-h-[44dvh] flex-col gap-3 overflow-y-auto" : ""}`}>
        {dockOpen ? (
          <>
        {error ? <p className="text-sm text-rec">{error}</p> : null}
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted">Áudio</span>
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
            <span className="block h-full bg-ok" style={{ width: `${Math.round(level * 100)}%` }} />
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(["9:16", "16:9", "1:1"] as Aspect[]).map((item) => (
            <button key={item} type="button" disabled={locked} className="btn btn-secondary" aria-current={aspect === item ? "true" : undefined} onClick={() => setAspect(item)}>
              {item}
            </button>
          ))}
          <button type="button" className="btn btn-secondary" disabled={locked} onClick={() => setFacing((value) => (value === "user" ? "environment" : "user"))}>
            <SwitchCamera className="size-4" />
            {facing === "user" ? "Frontal" : "Traseira"}
          </button>
          <button type="button" className="btn btn-secondary" aria-pressed={voiceOn} onClick={() => setVoiceOn((value) => !value)}>
            Voz no quadro
          </button>
        </div>
        {mobile ? (
          <p className="text-xs text-pretty text-muted">No celular a voz no quadro começa desligada: o reconhecimento compete com a gravação. Ligue só se for legendar.</p>
        ) : null}
        <div className="rounded-lg border border-line px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">Roteiro no vídeo</p>
            <button type="button" className="btn btn-secondary" aria-pressed={promptOn} onClick={() => setPromptOn((value) => !value)}>
              {promptOn ? "Visível" : "Oculto"}
            </button>
            <button type="button" className="btn btn-secondary" aria-expanded={speedOpen} onClick={() => setSpeedOpen((value) => !value)}>
              Velocidade
            </button>
            <button type="button" className="btn btn-secondary" aria-pressed={promptCenter} onClick={() => setPromptCenter((value) => !value)}>
              {promptCenter ? "Texto centralizado" : "Centralizar texto"}
            </button>
          </div>
          {speedOpen ? (
            <div className="mt-3 grid gap-2">
              {(["9:16", "16:9", "1:1"] as Aspect[]).map((item) => (
                <label key={item} className={`text-sm ${aspect === item ? "text-fg" : "text-muted"}`}>
                  {item} {Math.round(rollRate[item] * 100)}%{aspect === item ? " · formato atual" : ""}
                  <input
                    type="range"
                    className="w-full accent-amber"
                    min={10}
                    max={160}
                    step={5}
                    value={Math.round(rollRate[item] * 100)}
                    aria-label={`Velocidade da rolagem em ${item}`}
                    onChange={(event) => setRollRate((current) => ({ ...current, [item]: Number(event.target.value) / 100 }))}
                  />
                </label>
              ))}
              <p className="text-xs text-pretty text-muted">
                Cada formato guarda a própria velocidade. O 9:16 começa em 35% porque a coluna é estreita e, no ritmo cheio, o texto passa rápido demais.
              </p>
            </div>
          ) : null}
          <label className="mt-3 block text-sm text-muted">
            Só a letra {promptPx} px
            <input
              type="range"
              className="w-full accent-amber"
              min={18}
              max={72}
              step={1}
              value={promptPx}
              aria-label="Tamanho da letra do roteiro no vídeo"
              onChange={(e) => setPromptPx(Number(e.target.value))}
            />
          </label>
          <p className="mt-1 text-xs text-pretty text-muted">
            O fundo do quadro é transparente. Arraste qualquer parte do texto para mover. O canto âmbar diminui ou aumenta o quadro. A letra não mexe no quadro. Não entra no arquivo.
          </p>
        </div>
        <details className="rounded-lg border border-line px-3 py-2">
          <summary className="-mx-3 -my-2 cursor-pointer px-3 py-2 text-sm font-semibold">Câmera, cor e marca</summary>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <label className="text-sm text-muted">
            Resolução
            <select className="field mt-1" disabled={locked} value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
              <option value="480">360p</option>
              <option value="720">540p</option>
              <option value="1080">720p</option>
            </select>
          </label>
          <label className="text-sm text-muted">
            Quadros
            <select className="field mt-1" disabled={locked} value={fps} onChange={(e) => setFps(Number(e.target.value))}>
              <option value={24}>24 fps</option>
              <option value={30}>30 fps</option>
              <option value={60}>60 fps</option>
            </select>
          </label>
          <label className="text-sm text-muted">
            Microfone
            <select className="field mt-1" disabled={locked} value={micId} onChange={(e) => setMicId(e.target.value)}>
              <option value="">Padrão</option>
              {mics.map((mic) => (
                <option key={mic.deviceId} value={mic.deviceId}>
                  {mic.label || "Microfone"}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <label className="text-sm text-muted">
            Zoom {caps?.zoom ? "" : "(não suportado)"}
            <input
              type="range"
              className="w-full accent-amber"
              min={caps?.zoom?.min ?? 1}
              max={caps?.zoom?.max ?? 1}
              step={0.1}
              disabled={!caps?.zoom || locked}
              value={zoom}
              onChange={(e) => {
                const value = Number(e.target.value);
                setZoom(value);
                void apply({ zoom: value });
              }}
            />
          </label>
          <label className="text-sm text-muted">
            Exposição {caps?.exposureCompensation ? "" : "(não suportado)"}
            <input
              type="range"
              className="w-full accent-amber"
              min={caps?.exposureCompensation?.min ?? 0}
              max={caps?.exposureCompensation?.max ?? 0}
              step={0.1}
              disabled={!caps?.exposureCompensation || locked}
              value={exposure}
              onChange={(e) => {
                const value = Number(e.target.value);
                setExposure(value);
                void apply({ exposureCompensation: value });
              }}
            />
          </label>
          <label className="text-sm text-muted">
            Foco {caps?.focusMode?.includes("manual") ? "" : "(não suportado)"}
            <input
              type="range"
              className="w-full accent-amber"
              min={caps?.focusDistance?.min ?? 0}
              max={caps?.focusDistance?.max ?? 1}
              step={0.01}
              disabled={!caps?.focusMode?.includes("manual") || locked}
              value={focus}
              onChange={(e) => {
                const value = Number(e.target.value);
                setFocus(value);
                void apply({ focusMode: "manual", focusDistance: value });
              }}
            />
          </label>
        </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {LOOKS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="btn btn-secondary"
                aria-current={look === item.id ? "true" : undefined}
                onClick={() => setLook(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <label className="btn btn-secondary">
              Logotipo
              <input
                className="sr-only"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (logoUrl.current) URL.revokeObjectURL(logoUrl.current);
                  const url = URL.createObjectURL(file);
                  logoUrl.current = url;
                  const img = new Image();
                  img.onload = () => {
                    logoImg.current = img;
                  };
                  img.src = url;
                }}
              />
            </label>
            <label className="btn btn-secondary">
              {bedName ? "Trocar trilha" : "Trilha sua"}
              <input
                className="sr-only"
                type="file"
                accept="audio/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  const audio = bedAudio.current;
                  if (!file || !audio) return;
                  if (bedUrl.current) URL.revokeObjectURL(bedUrl.current);
                  const url = URL.createObjectURL(file);
                  bedUrl.current = url;
                  hasBed.current = true;
                  audio.src = url;
                  setBedName(file.name);
                }}
              />
            </label>
            {bedName ? <span className="self-center text-sm text-muted">{bedName}</span> : null}
          </div>
          <p className="mt-2 text-sm text-muted">A cor e o logotipo entram no arquivo. A trilha é um áudio seu, em volume baixo, misturado ao microfone.</p>
        </details>
          </>
        ) : null}
      </footer>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div
          role="toolbar"
          aria-label="Controles da gravação"
          className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-line bg-surface/90 p-2 shadow-lg shadow-black/40 backdrop-blur"
        >
          <button type="button" className="btn btn-ghost" aria-expanded={dockOpen} onClick={() => setDockOpen((value) => !value)}>
            {dockOpen ? "Ocultar" : "Mostrar"}
            <span className="max-sm:sr-only"> painel</span>
          </button>
          <button type="button" className="btn btn-secondary" disabled={!recording} onClick={togglePause}>
            {paused ? "Continuar" : "Pausar"}
          </button>
          {recording && paused ? (
            <button
              type="button"
              className={`btn max-sm:px-2 ${confirmRestart ? "btn-destructive" : "btn-secondary"}`}
              aria-label={confirmRestart ? "Descartar este take e voltar ao começo?" : "Voltar ao começo e descartar este take"}
              title="Descarta o take em andamento e volta o roteiro ao começo"
              onClick={restartTake}
            >
              <RotateCcw className="size-4" />
              <span className={confirmRestart ? "" : "max-sm:sr-only"}>{confirmRestart ? "Descartar?" : "Voltar ao começo"}</span>
            </button>
          ) : null}
          <button type="button" className="btn btn-primary" onClick={() => (recording ? stop() : setCount(settings.countdown || 3))}>
            {recording ? "Parar" : "Gravar"}
          </button>
        </div>
      </div>
    </div>
  );
}
