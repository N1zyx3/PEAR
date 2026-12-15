"use client";

import {
  formatDateTimeInZone,
  isPollClosed,
  pollOptionPercent,
  type LinkPreviewDto,
  type PollDto,
  type SlideDeckDto,
} from "@pear/shared";
import { useEffect, useMemo, useState } from "react";

const buttonClass =
  "border border-phosphor/60 bg-phosphor/10 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-phosphor transition-colors hover:bg-phosphor/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor disabled:cursor-not-allowed disabled:opacity-50";
const ghostButtonClass =
  "border border-olive-700 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-paper-dim transition-colors hover:border-phosphor/60 hover:text-phosphor focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor disabled:cursor-not-allowed disabled:opacity-50";

export function PollCard({
  poll,
  currentUserId,
  timezone,
  canClose,
  onVote,
  onClose,
}: {
  poll: PollDto;
  currentUserId: string;
  timezone: string;
  canClose: boolean;
  onVote: (optionIds: string[]) => void;
  onClose: () => void;
}) {
  const closed = isPollClosed(poll);
  const selected = useMemo(
    () =>
      poll.options
        .filter((option) => option.voterIds.includes(currentUserId))
        .map((option) => option.id),
    [poll.options, currentUserId],
  );
  const selectedKey = selected.join(",");
  const [draftState, setDraftState] = useState({ key: selectedKey, value: selected });
  const draft = draftState.key === selectedKey ? draftState.value : selected;

  function setDraft(updater: (current: string[]) => string[]) {
    setDraftState({ key: selectedKey, value: updater(draft) });
  }

  function toggle(optionId: string) {
    if (closed) {
      return;
    }

    if (!poll.multi) {
      onVote([optionId]);
      return;
    }

    setDraft((current) =>
      current.includes(optionId) ? current.filter((id) => id !== optionId) : [...current, optionId],
    );
  }

  const changed =
    draft.length > 0 &&
    (draft.length !== selected.length || draft.some((id) => !selected.includes(id)));

  return (
    <div className="mt-1 flex max-w-md flex-col gap-2 border border-olive-700/70 bg-olive-900/40 px-3 py-2">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm leading-snug text-paper">{poll.question}</p>
        {closed ? (
          <span className="shrink-0 border border-rust/50 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-rust">
            закрыт
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[9px] uppercase tracking-[0.14em] text-paper-dim">
        <span>{poll.multi ? "несколько вариантов" : "один вариант"}</span>
        <span>{poll.totalVotes} голосов</span>
        {poll.closesAt && !closed ? (
          <span>до {formatDateTimeInZone(new Date(poll.closesAt), timezone)}</span>
        ) : null}
      </div>

      <div className="flex flex-col gap-1">
        {poll.options.map((option) => {
          const mine = selected.includes(option.id);
          const picked = draft.includes(option.id);
          const percent = pollOptionPercent(option.votes, Math.max(poll.totalVotes, 1));

          return (
            <button
              aria-pressed={mine}
              className={
                mine
                  ? "relative overflow-hidden border border-phosphor/60 bg-phosphor/10 px-2 py-1.5 text-left"
                  : picked
                    ? "relative overflow-hidden border border-phosphor/40 bg-phosphor/5 px-2 py-1.5 text-left"
                    : "relative overflow-hidden border border-olive-700/70 px-2 py-1.5 text-left transition-colors hover:border-phosphor/40"
              }
              disabled={closed}
              key={option.id}
              onClick={() => toggle(option.id)}
              type="button"
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 bg-phosphor/10"
                style={{ width: `${percent}%` }}
              />
              <span className="relative flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="font-mono text-[10px] text-phosphor-dim">
                    {poll.multi ? (picked ? "☑" : "☐") : mine ? "◉" : "○"}
                  </span>
                  <span className="truncate text-xs text-paper">{option.label}</span>
                </span>
                <span className="shrink-0 font-mono text-[10px] text-paper-dim">
                  {option.votes} · {percent}%
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {poll.multi && !closed ? (
          <button
            className={buttonClass}
            disabled={!changed}
            onClick={() => onVote(draft)}
            type="button"
          >
            Голосовать
          </button>
        ) : null}
        {canClose && !closed ? (
          <button className={ghostButtonClass} onClick={onClose} type="button">
            Завершить
          </button>
        ) : null}
        {!closed && selected.length > 0 ? (
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-patina">
            голос учтён
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function LinkPreviewCard({ preview }: { preview: LinkPreviewDto }) {
  const host = (() => {
    try {
      return new URL(preview.url).hostname;
    } catch {
      return preview.url;
    }
  })();

  return (
    <a
      className="mt-1 flex max-w-lg gap-2 border border-olive-700/70 bg-olive-900/40 p-2 transition-colors hover:border-phosphor/50"
      href={preview.url}
      rel="noopener noreferrer nofollow"
      target="_blank"
    >
      {preview.imageUrl ? (
        <img
          alt=""
          className="h-20 w-28 shrink-0 border border-olive-700/60 object-cover"
          loading="lazy"
          referrerPolicy="no-referrer"
          src={preview.imageUrl}
        />
      ) : null}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate font-mono text-[9px] uppercase tracking-[0.16em] text-phosphor-dim">
          {preview.siteName ?? host}
        </span>
        {preview.title ? (
          <span className="line-clamp-2 text-xs leading-snug text-paper">{preview.title}</span>
        ) : null}
        {preview.description ? (
          <span className="line-clamp-3 text-[11px] leading-snug text-paper-dim">
            {preview.description}
          </span>
        ) : null}
        <span className="truncate font-mono text-[9px] text-paper-dim/70">{host}</span>
      </span>
    </a>
  );
}

export function SlideDeckCard({ deck }: { deck: SlideDeckDto }) {
  const [open, setOpen] = useState(false);
  const [initialIndex, setInitialIndex] = useState(0);
  const slides = deck.slides;

  if (slides.length === 0) {
    return null;
  }

  return (
    <div className="mt-1 flex max-w-xl flex-col gap-1">
      {deck.title ? (
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-phosphor-dim">
          {deck.title}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-1">
        {slides.map((slide, index) => (
          <button
            className="relative overflow-hidden border border-olive-700/70 bg-olive-900/60 transition-colors hover:border-phosphor/60"
            key={slide.id}
            onClick={() => {
              setInitialIndex(index);
              setOpen(true);
            }}
            type="button"
          >
            <img
              alt={slide.caption ?? `Слайд ${index + 1}`}
              className="h-24 w-32 object-cover"
              loading="lazy"
              src={slide.attachment.thumbnailUrl ?? slide.attachment.url}
            />
            <span className="absolute right-0 bottom-0 border-t border-l border-black/40 bg-black/70 px-1 font-mono text-[9px] text-paper">
              {index + 1}
            </span>
          </button>
        ))}
      </div>
      <button
        className="self-start border border-phosphor/50 bg-phosphor/10 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-phosphor transition-colors hover:bg-phosphor/20"
        onClick={() => {
          setInitialIndex(0);
          setOpen(true);
        }}
        type="button"
      >
        Смотреть колоду · {slides.length}
      </button>

      {open ? (
        <SlideViewer deck={deck} initialIndex={initialIndex} onClose={() => setOpen(false)} />
      ) : null}
    </div>
  );
}

export function SlideViewer({
  deck,
  initialIndex = 0,
  onClose,
}: {
  deck: SlideDeckDto;
  initialIndex?: number;
  onClose: () => void;
}) {
  const slides = deck.slides;
  const [index, setIndex] = useState(
    Math.min(Math.max(initialIndex, 0), Math.max(slides.length - 1, 0)),
  );
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const total = slides.length;
  const current = slides[index];

  const go = (next: number) => {
    if (total === 0) {
      return;
    }
    setIndex(Math.min(Math.max(next, 0), total - 1));
  };

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      } else if (event.key === "ArrowLeft") {
        setIndex((value) => Math.max(value - 1, 0));
      } else if (event.key === "ArrowRight") {
        setIndex((value) => Math.min(value + 1, total - 1));
      } else if (event.key === "Home") {
        setIndex(0);
      } else if (event.key === "End") {
        setIndex(Math.max(total - 1, 0));
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, total]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  if (!current) {
    return null;
  }

  return (
    <div
      aria-label={deck.title ?? "Просмотр слайдов"}
      aria-modal="true"
      className="fixed inset-0 z-50 flex flex-col bg-black/95"
      onTouchEnd={(event) => {
        if (touchStart === null) {
          return;
        }
        const delta = event.changedTouches[0]?.clientX ?? touchStart;
        if (Math.abs(delta - touchStart) > 48) {
          go(delta < touchStart ? index + 1 : index - 1);
        }
        setTouchStart(null);
      }}
      onTouchStart={(event) => setTouchStart(event.touches[0]?.clientX ?? null)}
      role="dialog"
    >
      <header className="flex items-center justify-between gap-2 border-b border-olive-700/70 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate font-display text-sm text-paper">{deck.title ?? "Слайд-колода"}</p>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-paper-dim">
            {index + 1} / {total}
          </p>
        </div>
        <button
          aria-label="Закрыть просмотр"
          className="border border-olive-700 px-3 py-1.5 font-mono text-xs text-paper-dim transition-colors hover:border-rust hover:text-rust"
          onClick={onClose}
          type="button"
        >
          ✕
        </button>
      </header>

      <div className="flex items-center gap-1 px-4 pt-2">
        {slides.map((slide, slideIndex) => (
          <span
            className={slideIndex <= index ? "h-1 flex-1 bg-phosphor" : "h-1 flex-1 bg-olive-700"}
            key={slide.id}
          />
        ))}
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center gap-2 px-2 py-4 sm:px-6">
        <button
          aria-label="Предыдущий слайд"
          className="hidden shrink-0 border border-olive-700 px-3 py-2 font-mono text-lg text-paper-dim transition-colors hover:border-phosphor hover:text-phosphor disabled:opacity-30 sm:block"
          disabled={index === 0}
          onClick={() => go(index - 1)}
          type="button"
        >
          ‹
        </button>
        <figure className="flex min-h-0 min-w-0 flex-col items-center gap-2">
          <img
            alt={current.caption ?? `Слайд ${index + 1}`}
            className="max-h-[70vh] max-w-full border border-olive-700/60 object-contain"
            src={current.attachment.url}
          />
          {current.caption ? (
            <figcaption className="max-w-2xl text-center text-sm text-paper-dim">
              {current.caption}
            </figcaption>
          ) : null}
        </figure>
        <button
          aria-label="Следующий слайд"
          className="hidden shrink-0 border border-olive-700 px-3 py-2 font-mono text-lg text-paper-dim transition-colors hover:border-phosphor hover:text-phosphor disabled:opacity-30 sm:block"
          disabled={index >= total - 1}
          onClick={() => go(index + 1)}
          type="button"
        >
          ›
        </button>
      </div>

      <div className="flex items-center justify-center gap-2 border-t border-olive-700/70 px-4 py-3">
        <button
          className="border border-olive-700 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-paper-dim sm:hidden"
          disabled={index === 0}
          onClick={() => go(index - 1)}
          type="button"
        >
          Назад
        </button>
        <button
          className="border border-olive-700 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-paper-dim sm:hidden"
          disabled={index >= total - 1}
          onClick={() => go(index + 1)}
          type="button"
        >
          Далее
        </button>
      </div>
    </div>
  );
}
