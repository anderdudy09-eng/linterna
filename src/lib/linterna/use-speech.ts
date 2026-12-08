import { useEffect, useRef } from "react";
import { speechTokens } from "./text";

type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type SpeechEvent = { resultIndex: number; results: ArrayLike<SpeechResult> & { length: number } };
type SpeechError = { error: string };
type SpeechRec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechEvent) => void) | null;
  onerror: ((ev: SpeechError) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type Ctor = new () => SpeechRec;

function getCtor(): Ctor | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechSupported(): boolean {
  return getCtor() !== null;
}

export function useSpeech(opts: {
  enabled: boolean;
  resetKey: number;
  /** `total`: palavras ouvidas desde o reset, sem teto (a janela `allTokens` é limitada a 80). */
  onFinal: (chunk: string, allTokens: string[], total: number) => void;
  onInterim: (allTokens: string[], total: number) => void;
  onError: (message: string) => void;
}) {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const tokensRef = useRef<string[]>([]);
  const totalRef = useRef(0);

  useEffect(() => {
    tokensRef.current = [];
    totalRef.current = 0;
  }, [opts.resetKey]);

  useEffect(() => {
    if (!opts.enabled) return;
    const Ctor = getCtor();
    if (!Ctor) {
      optsRef.current.onError("Este navegador não reconhece fala. No Android, use o Chrome.");
      return;
    }
    const rec = new Ctor();
    rec.lang = "pt-BR";
    rec.continuous = true;
    rec.interimResults = true;
    let alive = true;
    let blocked = false;
    tokensRef.current = [];
    totalRef.current = 0;

    rec.onresult = (ev) => {
      let chunk = "";
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const text = ev.results[i][0]?.transcript ?? "";
        if (ev.results[i].isFinal) chunk += `${text} `;
        else interim += `${text} `;
      }
      if (chunk.trim()) {
        const piece = speechTokens(chunk);
        tokensRef.current = [...tokensRef.current, ...piece].slice(-80);
        totalRef.current += piece.length;
        optsRef.current.onFinal(chunk.trim(), tokensRef.current, totalRef.current);
        return;
      }
      if (interim.trim()) {
        const piece = speechTokens(interim);
        const preview = [...tokensRef.current, ...piece].slice(-80);
        optsRef.current.onInterim(preview, totalRef.current + piece.length);
      }
    };
    rec.onerror = (ev) => {
      if (ev.error === "aborted" || ev.error === "no-speech") return;
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        blocked = true;
        optsRef.current.onError("Permita o microfone para a rolagem seguir a sua voz.");
        return;
      }
      optsRef.current.onError("O reconhecimento de voz foi interrompido. Ele tenta retomar sozinho.");
    };
    rec.onend = () => {
      if (!alive || blocked) return;
      window.setTimeout(() => {
        if (!alive || blocked) return;
        try {
          rec.start();
        } catch {
          /* start while already started */
        }
      }, 280);
    };
    try {
      rec.start();
    } catch {
      optsRef.current.onError("Não consegui iniciar o reconhecimento de voz.");
    }
    return () => {
      alive = false;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        try {
          rec.stop();
        } catch {
          /* already stopped */
        }
      }
    };
  }, [opts.enabled]);
}
