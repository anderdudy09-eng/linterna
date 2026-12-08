import { useEffect, useState } from "react";
import { Download, Share2, Trash2 } from "lucide-react";
import { idbDel, idbGet, idbSet } from "@/lib/linterna/storage";
import { useStudio } from "@/lib/linterna/store";
import { formatClock, suggestCuts, toSrt, toVtt } from "@/lib/linterna/text";
import type { CaptionCue, Take } from "@/lib/linterna/types";
import { downloadBlob, downloadText, slug } from "./ui";

export function Takes() {
  const takes = useStudio((s) => s.takes);
  const updateTake = useStudio((s) => s.updateTake);
  const deleteTake = useStudio((s) => s.deleteTake);
  const sweepOrphans = useStudio((s) => s.sweepOrphans);
  const [activeId, setActiveId] = useState<string | null>(takes[0]?.id ?? null);
  const [swept, setSwept] = useState<number | null>(null);
  const active = takes.find((take) => take.id === activeId) ?? null;

  return (
    <div className="flex w-full flex-col gap-4 px-3 py-4 md:px-5">
      <div>
        <p className="text-xs font-semibold tracking-[0.18em] text-amber uppercase">Takes</p>
        <h1 className="mt-1 text-3xl font-semibold">Suas gravações</h1>
        <p className="mt-2 text-sm text-pretty text-muted">
          A gravação fica neste aparelho. Legendas SRT e VTT saem da passagem de voz. Cortes longos aparecem como mapa — a Linterna não reencoda o vídeo.
        </p>
        <button
          type="button"
          className="btn btn-secondary mt-3"
          onClick={() => {
            void sweepOrphans().then((count) => setSwept(count));
          }}
        >
          Limpar vídeos órfãos
        </button>
        {swept !== null ? <p className="mt-2 text-sm text-muted">{swept === 0 ? "Nenhum vídeo órfão." : `${swept} vídeo(s) sem take removido(s).`}</p> : null}
      </div>
      {takes.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line px-4 py-8 text-center text-sm text-muted">
          Nenhuma gravação ainda.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
          {takes.map((take) => (
            <li key={take.id}>
              <button
                type="button"
                className={`w-full rounded-2xl border px-3 py-4 text-left ${take.id === active?.id ? "border-amber bg-amber/15" : "border-line bg-surface"}`}
                aria-current={take.id === active?.id ? "true" : undefined}
                onClick={() => setActiveId(take.id)}
              >
                {take.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {active ? <TakeDetail key={active.id} take={active} onChange={updateTake} onDelete={deleteTake} /> : null}
      <Recovery />
    </div>
  );
}

function TakeDetail({
  take,
  onChange,
  onDelete,
}: {
  take: Take;
  onChange: (id: string, patch: Partial<Pick<Take, "name" | "captions">>) => void;
  onDelete: (id: string) => Promise<void>;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const cuts = suggestCuts(take.captions);

  useEffect(() => {
    let url: string | null = null;
    let alive = true;
    void idbGet<Blob>(`blob:${take.id}`).then((blob) => {
      if (!alive) return;
      if (!blob) {
        setMissing(true);
        return;
      }
      url = URL.createObjectURL(blob);
      setSrc(url);
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [take.id]);

  const editCue = (index: number, text: string) => {
    const captions = take.captions.map((cue, i) => (i === index ? { ...cue, text } : cue));
    onChange(take.id, { captions });
  };

  const downloadVideo = async () => {
    const blob = await idbGet<Blob>(`blob:${take.id}`);
    if (!blob) return;
    const ext = blob.type.includes("mp4") ? "mp4" : "webm";
    downloadBlob(`${slug(take.name)}.${ext}`, blob);
  };

  const shareVideo = async () => {
    const blob = await idbGet<Blob>(`blob:${take.id}`);
    if (!blob) return;
    const ext = blob.type.includes("mp4") ? "mp4" : "webm";
    const file = new File([blob], `${slug(take.name)}.${ext}`, { type: blob.type || "video/webm" });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: take.name, files: [file] });
        return;
      }
    } catch {
      return;
    }
    downloadBlob(`${slug(take.name)}.${ext}`, blob);
  };

  return (
    <section className="flex flex-col gap-3">
      <input
        className="field font-semibold"
        value={take.name}
        aria-label="Nome do take"
        onChange={(e) => onChange(take.id, { name: e.target.value })}
      />
      <p className="text-sm text-muted tabular-nums">
        {formatClock(take.durationMs / 1000)} · {take.aspect} · {new Date(take.createdAt).toLocaleString("pt-BR")}
      </p>
      {src ? <video src={src} controls playsInline className="max-h-[60dvh] w-full rounded-lg bg-hc" /> : null}
      {missing ? <p className="text-sm text-rec">O arquivo de vídeo não está mais no aparelho.</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary" onClick={() => void downloadVideo()}>
          <Download className="size-4" />
          Baixar vídeo
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => void shareVideo()}>
          <Share2 className="size-4" />
          Compartilhar
        </button>
        <button type="button" className="btn btn-secondary" disabled={!take.captions.length} onClick={() => downloadText(`${slug(take.name)}.srt`, toSrt(take.captions), "application/x-subrip")}>
          SRT
        </button>
        <button type="button" className="btn btn-secondary" disabled={!take.captions.length} onClick={() => downloadText(`${slug(take.name)}.vtt`, toVtt(take.captions), "text/vtt")}>
          VTT
        </button>
        {confirm ? (
          <button type="button" className="btn btn-destructive" onClick={() => void onDelete(take.id)}>
            Confirmar exclusão
          </button>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={() => setConfirm(true)}>
            <Trash2 className="size-4" />
            Apagar
          </button>
        )}
      </div>
      {take.captions.length === 0 ? (
        <p className="text-sm text-muted">Sem legendas. Grave com «Voz no quadro» ligado para marcar o que foi dito.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {take.captions.map((cue: CaptionCue, index) => (
            <li key={`${cue.start}-${index}`} className="grid grid-cols-[5.5rem_1fr] items-start gap-2">
              <span className="pt-3 text-xs text-muted tabular-nums">{formatClock(cue.start)}</span>
              <input className="field" value={cue.text} aria-label={`Legenda ${index + 1}`} onChange={(e) => editCue(index, e.target.value)} />
            </li>
          ))}
        </ul>
      )}
      {cuts.length > 0 ? (
        <div>
          <h2 className="text-sm font-semibold">Mapa de cortes</h2>
          <ul className="mt-2 flex flex-col gap-1 text-sm text-muted">
            {cuts.map((cut, index) => (
              <li key={`${cut.start}-${cut.reason}-${index}`} className="tabular-nums">
                {formatClock(cut.start)}–{formatClock(cut.end)} · {cut.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function Recovery() {
  const [meta, setMeta] = useState<{ at: number; mime: string; name: string; aspect?: Take["aspect"]; chunks?: number } | null>(null);
  const addTake = useStudio((s) => s.addTake);
  useEffect(() => {
    void idbGet<{ at: number; mime: string; name: string; aspect?: Take["aspect"]; chunks?: number }>("partial-meta").then((value) =>
      setMeta(value ?? null),
    );
  }, []);
  if (!meta) return null;
  return (
    <button
      type="button"
      className="btn btn-secondary"
      onClick={() => {
        void (async () => {
          let blob = await idbGet<Blob>("partial-blob");
          if (!blob && meta.chunks) {
            const parts: Blob[] = [];
            for (let i = 1; i <= meta.chunks; i++) {
              const part = await idbGet<Blob>(`partial-chunk:${i}`);
              if (part) parts.push(part);
            }
            if (parts.length) blob = new Blob(parts, { type: meta.mime || "video/webm" });
          }
          if (!blob) return;
          const id = crypto.randomUUID();
          await idbSet(`blob:${id}`, blob);
          addTake({
            id,
            scriptId: null,
            name: meta.name || "Take recuperado",
            createdAt: meta.at,
            durationMs: 0,
            mime: blob.type || meta.mime,
            aspect: meta.aspect ?? "9:16",
            captions: [],
          });
          await idbDel("partial-blob");
          await idbDel("partial-meta");
          if (meta.chunks) {
            for (let i = 1; i <= meta.chunks; i++) await idbDel(`partial-chunk:${i}`);
          }
          setMeta(null);
        })();
      }}
    >
      Recuperar gravação interrompida
    </button>
  );
}
