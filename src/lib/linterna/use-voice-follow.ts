import { useRef, useState } from "react";
import type { VoiceReport } from "./types";
import { countFillers, speechTokens } from "./text";
import { useSpeech } from "./use-speech";
import { alignHeard, repeatedPhrase } from "./voice";

/** Palavras finais guardadas para contar vícios na sessão inteira. */
const FINALS_KEEP = 5000;

export function useVoiceFollow(enabled: boolean, matches: string[], scriptId: string | null) {
  const [cursor, setCursorState] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [repeatAt, setRepeatAt] = useState<number | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const cursorRef = useRef(0);
  const startCursor = useRef(0);
  const stalls = useRef(0);
  const heardTotal = useRef(0);
  const advancedAt = useRef(0);
  const stallMark = useRef(0);
  const started = useRef(0);
  const finals = useRef<string[]>([]);
  const matchesRef = useRef(matches);
  matchesRef.current = matches;

  /** `total` é a contagem cumulativa de palavras ouvidas; `all` é só a janela recente. */
  const apply = (all: string[], total: number, allowBigJump: boolean) => {
    heardTotal.current = total;
    if (!started.current) started.current = performance.now();
    const before = cursorRef.current;
    // Só palavras ouvidas DEPOIS do último avanço contam como prova de progresso.
    const fresh = Math.max(0, total - advancedAt.current);
    const aligned = alignHeard(matchesRef.current, before, all, fresh);
    const jump = aligned.cursor - before;
    if (!allowBigJump && jump > 3) return;
    if (aligned.advanced) {
      cursorRef.current = aligned.cursor;
      advancedAt.current = total;
      stallMark.current = total;
      setCursorState(aligned.cursor);
      setRepeatAt(null);
      return;
    }
    const echo = repeatedPhrase(matchesRef.current, before, all);
    setRepeatAt((prev) => (prev === echo ? prev : echo));
    if (total - stallMark.current >= 8) {
      stalls.current += 1;
      stallMark.current = total;
    }
  };

  useSpeech({
    enabled,
    resetKey,
    onFinal: (chunk, all, total) => {
      finals.current = [...finals.current, ...speechTokens(chunk)].slice(-FINALS_KEEP);
      apply(all, total, true);
    },
    onInterim: (all, total) => apply(all, total, false),
    onError: setError,
  });

  const setCursor = (next: number) => {
    const clamped = Math.max(0, Math.min(matchesRef.current.length, next));
    cursorRef.current = clamped;
    startCursor.current = clamped;
    setCursorState(clamped);
    setResetKey((n) => n + 1);
    setRepeatAt(null);
    stalls.current = 0;
    heardTotal.current = 0;
    advancedAt.current = 0;
    stallMark.current = 0;
    finals.current = [];
    started.current = performance.now();
  };

  const report = (): VoiceReport | null => {
    if (!scriptId || heardTotal.current < 4) return null;
    const minutes = Math.max(1 / 60, (performance.now() - (started.current || performance.now())) / 60000);
    // Palavras do roteiro percorridas NESTA sessão (não desde o início do texto).
    const matched = Math.max(0, cursorRef.current - startCursor.current);
    const wpm = Math.round(matched / minutes);
    const clarity = Math.max(0, Math.min(1, matched / Math.max(1, heardTotal.current)));
    const rehearsed = new Set(matchesRef.current.slice(startCursor.current, cursorRef.current));
    const fillers = countFillers(finals.current, rehearsed);
    let note = "Ritmo confortável para câmera.";
    if (wpm > 180) note = "Fala acelerada. Vale uma pausa a mais entre blocos.";
    else if (wpm < 110) note = "Fala lenta. Se for proposital, tudo bem; se não, enxugue o texto.";
    if (clarity < 0.45) note = "A voz desviou do roteiro. Toque na palavra para reancorar.";
    if (fillers.length) note = `${note} Vícios: ${fillers.map((f) => f.word).slice(0, 3).join(", ")}.`;
    if (rehearsed.size && [...rehearsed].some((word) => /\d/.test(word))) {
      note = `${note} Números em dígitos no roteiro não casam com a fala por extenso — escreva-os por extenso.`;
    }
    return {
      at: Date.now(),
      scriptId,
      wpm,
      matched,
      heard: heardTotal.current,
      stalls: stalls.current,
      fillers,
      clarity,
      note,
    };
  };

  return { cursor, setCursor, error, report, setError, repeatAt };
}
