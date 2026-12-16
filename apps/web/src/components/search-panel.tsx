"use client";

import { attachmentPreviewLabel, messagePreview, zonedDateInputToInstant } from "@pear/shared";
import { useEffect, useMemo, useState } from "react";

import {
  Alert,
  Button,
  Field,
  Panel,
  Select,
  Spinner,
  Switch,
  TextInput,
} from "@/components/ui/primitives";
import { trpc } from "@/lib/trpc";

function formatResultTime(value: string | Date, timezone: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: timezone,
  }).format(new Date(value));
}

/**
 * Full-text search across every chat the viewer can read.
 * Filters translate 1:1 into the `messages.search` input, so URLs and cursor
 * pagination stay consistent with the API.
 */
export function SearchPanel({
  timezone,
  onOpenChat,
  initialChatId,
}: {
  timezone: string;
  onOpenChat: (chatId: string, messageId?: string) => void;
  initialChatId?: string | null;
}) {
  const chats = trpc.chats.list.useQuery({ limit: 100 });
  const members = trpc.members.list.useQuery();
  const [rawQuery, setRawQuery] = useState("");
  const [query, setQuery] = useState("");
  const [chatId, setChatId] = useState(initialChatId ?? "");
  const [authorId, setAuthorId] = useState("");
  const [since, setSince] = useState("");
  const [until, setUntil] = useState("");
  const [hasAttachments, setHasAttachments] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    const timeout = window.setTimeout(() => setQuery(rawQuery.trim()), 250);
    return () => window.clearTimeout(timeout);
  }, [rawQuery]);

  const sinceInstant = since ? zonedDateInputToInstant(since, timezone, "start") : null;
  const untilInstant = until ? zonedDateInputToInstant(until, timezone, "end") : null;
  const invalidPeriod =
    sinceInstant !== null &&
    untilInstant !== null &&
    new Date(sinceInstant).getTime() > new Date(untilInstant).getTime();

  const search = trpc.messages.search.useInfiniteQuery(
    {
      query,
      limit: 25,
      ...(chatId ? { chatId } : {}),
      ...(authorId ? { authorId } : {}),
      ...(sinceInstant ? { since: sinceInstant } : {}),
      ...(untilInstant ? { until: untilInstant } : {}),
      hasAttachments,
    },
    {
      enabled: query.length >= 2 && !invalidPeriod,
      getNextPageParam: (last) => last.nextCursor ?? undefined,
    },
  );

  const results = useMemo(
    () => search.data?.pages.flatMap((page) => page.items) ?? [],
    [search.data],
  );

  const activeFilters = [chatId, authorId, since, until, hasAttachments ? "files" : ""].filter(
    Boolean,
  ).length;

  function resetFilters() {
    setChatId("");
    setAuthorId("");
    setSince("");
    setUntil("");
    setHasAttachments(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel
        description="Поиск идёт по FTS-индексу PostgreSQL в пределах доступных вам чатов. Фильтры сужают выборку на сервере."
        title="Поиск по архиву"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="flex-1">
              <Field htmlFor="search-query" label="Запрос">
                <TextInput
                  autoComplete="off"
                  id="search-query"
                  onChange={(event) => setRawQuery(event.target.value)}
                  placeholder="Слово или фраза, минимум 2 символа…"
                  type="search"
                  value={rawQuery}
                />
              </Field>
            </div>
            <div className="flex items-end gap-2">
              <Button
                aria-expanded={showFilters}
                onClick={() => setShowFilters((value) => !value)}
                variant={showFilters || activeFilters > 0 ? "primary" : "ghost"}
              >
                Фильтры{activeFilters > 0 ? ` · ${activeFilters}` : ""}
              </Button>
              {activeFilters > 0 ? (
                <Button onClick={resetFilters} variant="bare">
                  Сбросить
                </Button>
              ) : null}
            </div>
          </div>

          {showFilters ? (
            <div className="grid gap-3 border border-olive-700/60 bg-olive-950/40 p-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field htmlFor="search-chat" label="Чат">
                <Select
                  id="search-chat"
                  onChange={(event) => setChatId(event.target.value)}
                  value={chatId}
                >
                  <option value="">Все доступные</option>
                  {chats.data?.map((chat) => (
                    <option key={chat.id} value={chat.id}>
                      {chat.displayName}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field htmlFor="search-author" label="Автор">
                <Select
                  id="search-author"
                  onChange={(event) => setAuthorId(event.target.value)}
                  value={authorId}
                >
                  <option value="">Любой</option>
                  {members.data?.map((member) => (
                    <option key={member.userId} value={member.userId}>
                      {member.user.displayName ?? member.user.username ?? member.user.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field hint={`В часовой зоне ${timezone}`} htmlFor="search-since" label="С даты">
                <TextInput
                  id="search-since"
                  onChange={(event) => setSince(event.target.value)}
                  type="date"
                  value={since}
                />
              </Field>
              <Field htmlFor="search-until" label="По дату">
                <TextInput
                  id="search-until"
                  onChange={(event) => setUntil(event.target.value)}
                  type="date"
                  value={until}
                />
              </Field>
              <div className="sm:col-span-2 lg:col-span-4">
                <Switch
                  checked={hasAttachments}
                  description="Оставить только сообщения с готовыми вложениями."
                  label="Только с вложениями"
                  onChange={setHasAttachments}
                />
              </div>
            </div>
          ) : null}

          {invalidPeriod ? <Alert>Дата начала позже даты конца.</Alert> : null}
          {search.error ? <Alert>{search.error.message}</Alert> : null}
        </div>
      </Panel>

      <Panel
        action={search.isFetching && query.length >= 2 ? <Spinner label="Поиск…" /> : undefined}
        description={
          query.length < 2
            ? "Введите минимум два символа, чтобы запустить поиск."
            : `Найдено: ${results.length}${search.hasNextPage ? "+" : ""}.`
        }
        title="Результаты"
      >
        {query.length < 2 ? (
          <p className="text-xs text-paper-dim">
            Советы: ищите по слову в тексте сообщения; фильтры по чату, автору, дате и вложениям
            комбинируются.
          </p>
        ) : null}

        <div className="flex flex-col gap-1.5">
          {results.map((result) => (
            <button
              className="flex w-full flex-col gap-1 border border-olive-700/60 bg-olive-950/40 px-3 py-2 text-left transition-colors hover:border-phosphor/50 hover:bg-olive-900/60 focus-ring"
              key={`${result.chat.id}:${result.message.id}`}
              onClick={() => onOpenChat(result.chat.id, result.message.id)}
              type="button"
            >
              <span className="flex flex-wrap items-center justify-between gap-2 font-mono text-[9px] uppercase tracking-[0.16em] text-paper-dim">
                <span className="text-phosphor-dim">
                  {result.chat.type === "DM" ? "@" : result.chat.type === "CHANNEL" ? "#" : "≋"}{" "}
                  {result.chat.displayName}
                </span>
                <span>{formatResultTime(result.message.createdAt, timezone)}</span>
              </span>
              <span className="line-clamp-2 text-sm leading-relaxed text-paper">
                {result.message.deletedAt
                  ? "Сообщение удалено"
                  : messagePreview(result.message.content, 160) ||
                    attachmentPreviewLabel(result.message.attachments)}
              </span>
              <span className="flex flex-wrap items-center gap-2 font-mono text-[9px] uppercase tracking-[0.14em] text-paper-dim/70">
                <span>{result.message.author.displayName ?? result.message.author.name}</span>
                {result.message.attachments.length > 0 ? (
                  <span className="text-patina">
                    вложения · {result.message.attachments.length}
                  </span>
                ) : null}
                {result.message.poll ? <span className="text-phosphor-dim">опрос</span> : null}
                {result.message.slideDeck ? (
                  <span className="text-phosphor-dim">слайды</span>
                ) : null}
              </span>
            </button>
          ))}
          {query.length >= 2 && !search.isFetching && results.length === 0 && !search.error ? (
            <p className="text-xs text-paper-dim">
              Ничего не найдено. Попробуйте короче или снимите фильтры.
            </p>
          ) : null}
        </div>

        {search.hasNextPage ? (
          <Button disabled={search.isFetchingNextPage} onClick={() => void search.fetchNextPage()}>
            {search.isFetchingNextPage ? "Загружаем…" : "Загрузить ещё"}
          </Button>
        ) : null}
      </Panel>
    </div>
  );
}
