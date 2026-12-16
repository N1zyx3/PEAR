"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import { usePwa } from "@/components/pwa-provider";
import { Kbd } from "@/components/ui/primitives";
import { cn } from "@/lib/cn";
import { setPreferences, usePreferences } from "@/lib/preferences";
import { trpc } from "@/lib/trpc";

export interface PaletteSection {
  id: string;
  label: string;
}

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  keywords?: string;
  run: () => void;
}

/**
 * Command palette (Ctrl/Cmd+K): navigation, chats, full-text search and a few
 * quick actions. It is the keyboard-first alternative to the nav rail.
 */
export function CommandPalette({
  open,
  onOpenChange,
  sections,
  onNavigate,
  onOpenChat,
  onSignOut,
  canSignOut = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sections: readonly PaletteSection[];
  onNavigate: (sectionId: string) => void;
  onOpenChat: (chatId: string, messageId?: string) => void;
  onSignOut: () => void;
  canSignOut?: boolean;
}) {
  const preferences = usePreferences();
  const { canInstall, install } = usePwa();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listId = useId();

  const chats = trpc.chats.list.useQuery({ limit: 100 }, { enabled: open });
  const searchQuery = trpc.messages.search.useQuery(
    { query: query.trim(), limit: 8 },
    { enabled: open && query.trim().length >= 2 },
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if (open && !dialog.open) {
      dialog.showModal();
      setQuery("");
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    const onCancel = (event: Event) => {
      event.preventDefault();
      onOpenChange(false);
    };
    dialog.addEventListener("cancel", onCancel);
    return () => dialog.removeEventListener("cancel", onCancel);
  }, [open, onOpenChange]);

  const items = useMemo<PaletteItem[]>(() => {
    const close = (run: () => void) => () => {
      onOpenChange(false);
      run();
    };

    const navigation: PaletteItem[] = sections.map((section) => ({
      id: `nav-${section.id}`,
      group: "Навигация",
      label: section.label,
      hint: "раздел",
      keywords: `goto page ${section.id}`,
      run: close(() => onNavigate(section.id)),
    }));

    const chatItems: PaletteItem[] = (chats.data ?? []).slice(0, 12).map((chat) => ({
      id: `chat-${chat.id}`,
      group: "Чаты",
      label: chat.displayName,
      hint:
        chat.type === "DM"
          ? "личный чат"
          : chat.type === "CHANNEL"
            ? "канал"
            : `${chat.memberCount} участников`,
      keywords: chat.topic ?? "",
      run: close(() => onOpenChat(chat.id)),
    }));

    const searchItems: PaletteItem[] = (searchQuery.data?.items ?? []).map((result) => ({
      id: `result-${result.message.id}`,
      group: "Сообщения",
      label: result.message.deletedAt
        ? "Сообщение удалено"
        : (result.message.contentText || result.chat.displayName).slice(0, 90),
      hint: result.chat.displayName,
      run: close(() => onOpenChat(result.chat.id, result.message.id)),
    }));

    const actions: PaletteItem[] = [
      {
        id: "action-sound",
        group: "Действия",
        label: preferences.sound ? "Выключить звуки" : "Включить звуки",
        hint: "настройки",
        keywords: "sound audio mute",
        run: close(() => setPreferences({ sound: !preferences.sound })),
      },
      {
        id: "action-motion",
        group: "Действия",
        label: preferences.motion === "reduced" ? "Включить анимации" : "Уменьшить анимации",
        hint: "доступность",
        keywords: "motion animation reduce a11y",
        run: close(() =>
          setPreferences({ motion: preferences.motion === "reduced" ? "full" : "reduced" }),
        ),
      },
      {
        id: "action-scanlines",
        group: "Действия",
        label: preferences.scanlines ? "Скрыть CRT-развёртку" : "Показать CRT-развёртку",
        hint: "оформление",
        keywords: "scanlines crt design",
        run: close(() => setPreferences({ scanlines: !preferences.scanlines })),
      },
      ...(canInstall
        ? [
            {
              id: "action-install",
              group: "Действия",
              label: "Установить приложение",
              hint: "PWA",
              keywords: "install pwa home screen",
              run: close(() => void install()),
            } satisfies PaletteItem,
          ]
        : []),
      ...(canSignOut
        ? [
            {
              id: "action-signout",
              group: "Действия",
              label: "Выйти из аккаунта",
              hint: "сессия",
              keywords: "logout signout",
              run: close(onSignOut),
            } satisfies PaletteItem,
          ]
        : []),
    ];

    return [...actions, ...navigation, ...chatItems, ...searchItems];
  }, [
    canInstall,
    canSignOut,
    chats.data,
    install,
    onNavigate,
    onOpenChange,
    onOpenChat,
    onSignOut,
    preferences.motion,
    preferences.scanlines,
    preferences.sound,
    searchQuery.data,
    sections,
  ]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return items;
    }

    return items.filter((item) =>
      `${item.label} ${item.hint ?? ""} ${item.keywords ?? ""}`.toLowerCase().includes(needle),
    );
  }, [items, query]);

  const boundedIndex = filtered.length === 0 ? 0 : Math.min(activeIndex, filtered.length - 1);

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>(
      `[data-palette-index="${boundedIndex}"]`,
    );
    active?.scrollIntoView({ block: "nearest" });
  }, [boundedIndex]);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => (filtered.length === 0 ? 0 : (current + 1) % filtered.length));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) =>
        filtered.length === 0 ? 0 : (current - 1 + filtered.length) % filtered.length,
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      filtered[boundedIndex]?.run();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onOpenChange(false);
    }
  }

  const groups = useMemo(() => {
    const map = new Map<string, { item: PaletteItem; index: number }[]>();
    filtered.forEach((item, index) => {
      const bucket = map.get(item.group) ?? [];
      bucket.push({ item, index });
      map.set(item.group, bucket);
    });
    return [...map.entries()];
  }, [filtered]);

  return (
    <dialog
      aria-label="Командная палитра"
      className="w-[min(94vw,40rem)] bg-transparent p-0 shadow-none"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onOpenChange(false);
        }
      }}
      ref={dialogRef}
    >
      <div
        className="crt-panel mt-[12vh] flex max-h-[70vh] flex-col overflow-hidden"
        style={{ animation: "palette-in 160ms ease-out both" }}
      >
        <div className="flex items-center gap-2 border-b border-olive-700/70 px-3 py-2.5">
          <span aria-hidden="true" className="font-mono text-xs text-phosphor">
            ▸
          </span>
          <input
            aria-activedescendant={
              filtered[boundedIndex] ? `palette-${filtered[boundedIndex].id}` : undefined
            }
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded
            aria-label="Команда или поиск"
            className="min-w-0 flex-1 bg-transparent font-mono text-sm text-paper outline-none placeholder:text-paper-dim/60"
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Команда, чат или поиск по сообщениям…"
            ref={inputRef}
            role="combobox"
            value={query}
          />
          <Kbd>esc</Kbd>
        </div>

        <div
          className="min-h-0 flex-1 overflow-y-auto py-1"
          id={listId}
          ref={listRef}
          role="listbox"
        >
          {filtered.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-paper-dim">
              {query.trim().length >= 2 && searchQuery.isFetching
                ? "Сканируем архив…"
                : "Ничего не найдено."}
            </p>
          ) : null}

          {groups.map(([group, entries]) => (
            <div key={group} className="py-1">
              <p className="px-4 pb-1 pt-1 font-mono text-[9px] uppercase tracking-[0.22em] text-paper-dim/70">
                {group}
              </p>
              {entries.map(({ item, index }) => (
                <button
                  aria-selected={index === boundedIndex}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 px-4 py-2 text-left transition-colors",
                    index === boundedIndex
                      ? "bg-phosphor/12 text-paper"
                      : "text-paper-dim hover:bg-olive-800/50",
                  )}
                  data-palette-index={index}
                  id={`palette-${item.id}`}
                  key={item.id}
                  onClick={item.run}
                  onMouseEnter={() => setActiveIndex(index)}
                  role="option"
                  type="button"
                >
                  <span className="min-w-0 truncate text-sm">{item.label}</span>
                  {item.hint ? (
                    <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.14em] text-paper-dim/70">
                      {item.hint}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ))}
        </div>

        <footer className="flex flex-wrap items-center gap-3 border-t border-olive-700/70 px-3 py-2 font-mono text-[9px] uppercase tracking-[0.16em] text-paper-dim">
          <span className="inline-flex items-center gap-1">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> выбор
          </span>
          <span className="inline-flex items-center gap-1">
            <Kbd>↵</Kbd> открыть
          </span>
          <span className="ml-auto inline-flex items-center gap-1">
            <Kbd>ctrl</Kbd>
            <Kbd>k</Kbd>
          </span>
        </footer>
      </div>
    </dialog>
  );
}
