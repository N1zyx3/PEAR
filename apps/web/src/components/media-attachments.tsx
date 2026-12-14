"use client";

import { attachmentDisplayName, formatMediaSize, type MessageAttachmentDto } from "@pear/shared";
import { decode as decodeBlurhash } from "blurhash";
import { useEffect, useRef, useState } from "react";

function BlurhashCanvas({ hash, className }: { hash: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) {
      return;
    }

    try {
      const pixels = decodeBlurhash(hash, 32, 32);
      canvas.width = 32;
      canvas.height = 32;
      const context = canvas.getContext("2d");
      if (!context) {
        return;
      }
      context.putImageData(new ImageData(new Uint8ClampedArray(pixels), 32, 32), 0, 0);
    } catch {
      // A malformed hash only costs us the placeholder.
    }
  }, [hash]);

  return <canvas aria-hidden="true" className={className} ref={ref} />;
}

function ImageAttachment({
  attachment,
  onOpen,
}: {
  attachment: MessageAttachmentDto;
  onOpen: (url: string) => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const src = attachment.thumbnailUrl ?? attachment.url;

  return (
    <button
      className="group relative block max-w-full overflow-hidden border border-olive-700/70 bg-olive-900/60 text-left"
      onClick={() => onOpen(attachment.url)}
      type="button"
    >
      {!loaded && attachment.blurhash ? (
        <BlurhashCanvas
          className="absolute inset-0 h-full w-full scale-110 blur-sm"
          hash={attachment.blurhash}
        />
      ) : null}
      <img
        alt={attachment.fileName ?? "Изображение"}
        className="relative max-h-80 w-auto max-w-full object-contain transition-opacity group-hover:opacity-90"
        loading="lazy"
        onLoad={() => setLoaded(true)}
        src={src}
      />
      <span className="absolute right-1 bottom-1 border border-black/40 bg-black/60 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-paper">
        {formatMediaSize(attachment.size)}
      </span>
    </button>
  );
}

function WaveformPlayer({ attachment }: { attachment: MessageAttachmentDto }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    if (!attachment.waveformUrl) {
      return;
    }

    let cancelled = false;
    fetch(attachment.waveformUrl, { credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { peaks?: unknown } | null) => {
        if (cancelled || !Array.isArray(data?.peaks)) {
          return;
        }
        setPeaks(
          data.peaks.filter((value): value is number => typeof value === "number").slice(0, 96),
        );
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [attachment.waveformUrl]);

  const duration = attachment.durationMs ? attachment.durationMs / 1000 : 0;

  function toggle() {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }

    if (audio.paused) {
      void audio.play();
    } else {
      audio.pause();
    }
  }

  function seek(index: number) {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) {
      return;
    }
    audio.currentTime = (index / Math.max(peaks.length, 1)) * audio.duration;
  }

  const bars =
    peaks.length > 0 ? peaks : Array.from({ length: 48 }, (_, index) => (index % 5) / 6 + 0.18);

  return (
    <div className="flex max-w-md items-center gap-2 border border-olive-700/70 bg-olive-900/50 px-2 py-2">
      <audio
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
        }}
        onPause={() => setPlaying(false)}
        onPlay={() => setPlaying(true)}
        onTimeUpdate={(event) => {
          const audio = event.currentTarget;
          setCurrent(audio.currentTime);
          setProgress(audio.duration > 0 ? audio.currentTime / audio.duration : 0);
        }}
        preload="metadata"
        ref={audioRef}
        src={attachment.url}
      />
      <button
        aria-label={playing ? "Пауза" : "Воспроизвести"}
        className="grid size-8 shrink-0 place-items-center border border-phosphor/50 bg-phosphor/10 font-mono text-sm text-phosphor"
        onClick={toggle}
        type="button"
      >
        {playing ? "❚❚" : "▶"}
      </button>
      <div
        className="flex h-9 flex-1 items-center gap-px"
        onDoubleClick={() => seek(0)}
        role="presentation"
      >
        {bars.map((peak, index) => {
          const reached = index / bars.length < progress;
          return (
            <button
              aria-label={`Перейти к ${Math.round((index / bars.length) * 100)}%`}
              className="flex h-full flex-1 items-center"
              key={index}
              onClick={() => seek(index)}
              type="button"
            >
              <span
                className={
                  reached
                    ? "w-full bg-phosphor"
                    : "w-full bg-paper-dim/40 transition-colors hover:bg-phosphor/60"
                }
                style={{ height: `${Math.max(8, Math.min(100, Math.round(peak * 100)))}%` }}
              />
            </button>
          );
        })}
      </div>
      <span className="shrink-0 font-mono text-[10px] text-paper-dim">
        {Math.floor(current)}/{Math.round(duration)} с
      </span>
    </div>
  );
}

function FileAttachment({ attachment }: { attachment: MessageAttachmentDto }) {
  return (
    <a
      className="flex max-w-md items-center gap-2 border border-olive-700/70 bg-olive-900/50 px-2 py-2 transition-colors hover:border-phosphor/50"
      download={attachment.fileName ?? undefined}
      href={attachment.downloadUrl}
    >
      <span className="grid size-8 shrink-0 place-items-center border border-olive-700 font-mono text-[10px] text-phosphor">
        FILE
      </span>
      <span className="min-w-0">
        <span className="block truncate text-xs text-paper">
          {attachmentDisplayName(attachment)}
        </span>
        <span className="block font-mono text-[10px] text-paper-dim">
          {formatMediaSize(attachment.size)} · скачать
        </span>
      </span>
    </a>
  );
}

export function MessageAttachments({ attachments }: { attachments: MessageAttachmentDto[] }) {
  const [lightbox, setLightbox] = useState<string | null>(null);

  useEffect(() => {
    if (!lightbox) {
      return;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setLightbox(null);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightbox]);

  if (attachments.length === 0) {
    return null;
  }

  const images = attachments.filter((attachment) => attachment.kind === "IMAGE");
  const others = attachments.filter((attachment) => attachment.kind !== "IMAGE");

  return (
    <div className="mt-1 flex flex-col gap-2">
      {images.length > 0 ? (
        <div className={images.length > 1 ? "grid grid-cols-2 gap-1 sm:max-w-md" : "flex"}>
          {images.map((attachment) => (
            <ImageAttachment
              attachment={attachment}
              key={attachment.id}
              onOpen={(url) => setLightbox(url)}
            />
          ))}
        </div>
      ) : null}

      {others.map((attachment) => {
        if (attachment.kind === "VIDEO") {
          return (
            <video
              className="max-h-80 max-w-full border border-olive-700/70 bg-black"
              controls
              key={attachment.id}
              playsInline
              poster={attachment.thumbnailUrl ?? undefined}
              preload="metadata"
              src={attachment.url}
            />
          );
        }

        if (attachment.kind === "AUDIO" || attachment.kind === "VOICE") {
          return <WaveformPlayer attachment={attachment} key={attachment.id} />;
        }

        return <FileAttachment attachment={attachment} key={attachment.id} />;
      })}

      {lightbox ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Просмотр изображения"
        >
          <img
            alt="Полноразмерное изображение"
            className="max-h-full max-w-full object-contain"
            src={lightbox}
          />
        </div>
      ) : null}
    </div>
  );
}
