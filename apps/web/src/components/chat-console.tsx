"use client";

import {
  attachmentPreviewLabel,
  formatDateTimeInZone,
  formatMediaSize,
  inferMediaKind,
  MEDIA_SIZE_LIMITS,
  messagePreview,
  parseNaturalDate,
  type MediaKind,
  type MessageAttachmentDto,
  type MessageContent,
  type MessageContentNode,
  type MessageSendInput,
  type Permission,
  type PollDto,
  type RealtimeEventName,
} from "@pear/shared";
import type { inferRouterOutputs } from "@trpc/server";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { MessageAttachments } from "@/components/media-attachments";
import { MemberCard } from "@/components/member-card";
import { useOutbox } from "@/components/outbox-provider";
import { useRealtime } from "@/components/realtime-provider";
import { LinkPreviewCard, PollCard, SlideDeckCard } from "@/components/rich-messages";
import { cacheMessages, readCachedMessages } from "@/lib/offline-store";
import { isNetworkError, isQueueableMessage } from "@/lib/network";
import { playSound } from "@/lib/sound";
import { trpc } from "@/lib/trpc";
import type { AppRouter } from "@/server/trpc/routers";

type RouterOutputs = inferRouterOutputs<AppRouter>;
type ChatSummary = RouterOutputs["chats"]["list"][number];
type ChatDetail = RouterOutputs["chats"]["get"];
type Message = RouterOutputs["messages"]["list"]["items"][number];
type CurrentUser = RouterOutputs["workspace"]["overview"]["user"];
type SearchResult = RouterOutputs["messages"]["search"]["items"][number];

const PAGE_SIZE = 50;
const REACTION_SET = ["👍", "🔥", "🍐", "❤️", "😄", "👀"] as const;

interface UploadTask {
  localId: string;
  fileName: string;
  kind: MediaKind;
  size: number;
  status: "uploading" | "processing" | "ready" | "error";
  progress: number;
  attachmentId?: string;
  attachment?: MessageAttachmentDto;
  error?: string;
}

function uploadFileWithProgress(
  url: string,
  file: File,
  headers: Record<string, string>,
  onProgress: (value: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) {
      request.setRequestHeader(name, value);
    }
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        resolve();
      } else {
        reject(new Error(`Хранилище ответило HTTP ${request.status}`));
      }
    };
    request.onerror = () => reject(new Error("Не удалось загрузить файл в хранилище"));
    request.send(file);
  });
}

const fieldClass =
  "w-full border border-olive-700 bg-olive-950/70 px-3 py-2 font-mono text-sm text-paper outline-none transition-colors placeholder:text-paper-dim/50 focus:border-phosphor/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor";
const buttonClass =
  "border border-phosphor/60 bg-phosphor/10 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-phosphor transition-colors hover:bg-phosphor/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor disabled:cursor-not-allowed disabled:opacity-50";
const ghostButtonClass =
  "border border-olive-700 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-paper-dim transition-colors hover:border-phosphor/60 hover:text-phosphor focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor disabled:cursor-not-allowed disabled:opacity-50";
const dangerButtonClass =
  "border border-rust/60 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-rust transition-colors hover:bg-rust/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rust disabled:cursor-not-allowed disabled:opacity-50";

function formatTime(value: string | Date): string {
  return new Intl.DateTimeFormat("ru-RU", { timeStyle: "short" }).format(new Date(value));
}

function formatDay(value: string | Date): string {
  return new Intl.DateTimeFormat("ru-RU", { dateStyle: "long" }).format(new Date(value));
}

function sameDay(a: string | Date, b: string | Date): boolean {
  const first = new Date(a);
  const second = new Date(b);
  return (
    first.getFullYear() === second.getFullYear() &&
    first.getMonth() === second.getMonth() &&
    first.getDate() === second.getDate()
  );
}

function displayName(user: {
  displayName: string | null;
  name: string;
  username: string | null;
}): string {
  return user.displayName ?? user.name ?? user.username ?? "Участник";
}

function buildContent(
  text: string,
  members: readonly ChatDetail["chat"]["members"][number][],
  roles: readonly { id: string; name: string; isMentionable: boolean }[] = [],
): MessageContent {
  const byUsername = new Map(
    members
      .filter((member) => member.user.username)
      .map((member) => [member.user.username!.toLowerCase(), member]),
  );
  const byRoleName = new Map(
    roles.filter((role) => role.isMentionable).map((role) => [role.name.toLowerCase(), role]),
  );

  const nodes: MessageContentNode[] = [];
  const pattern = /@([\p{L}\p{N}_.-]+)/gu;
  let cursor = 0;
  let match: RegExpExecArray | null;

  const pushText = (end: number) => {
    if (end > cursor) {
      nodes.push({ type: "text", text: text.slice(cursor, end) });
    }
  };

  while ((match = pattern.exec(text)) !== null) {
    const username = match[1]?.toLowerCase() ?? "";
    const member = byUsername.get(username);

    if (member) {
      pushText(match.index);
      nodes.push({ type: "mention", kind: "user", userId: member.userId });
      cursor = match.index + match[0].length;
      continue;
    }

    if (username === "everyone" || username === "here") {
      pushText(match.index);
      nodes.push({ type: "mention", kind: username === "here" ? "here" : "everyone" });
      cursor = match.index + match[0].length;
      continue;
    }

    const role = byRoleName.get(username);
    if (role) {
      pushText(match.index);
      nodes.push({ type: "mention", kind: "role", roleId: role.id });
      cursor = match.index + match[0].length;
    }
  }

  if (cursor < text.length) {
    nodes.push({ type: "text", text: text.slice(cursor) });
  }

  if (nodes.length === 0) {
    return [{ type: "text", text }];
  }

  return nodes;
}

function mentionLabel(
  node: Extract<MessageContentNode, { type: "mention" }>,
  members: readonly ChatDetail["chat"]["members"][number][],
  roles: readonly { id: string; name: string }[],
): string {
  if (node.kind === "user") {
    const member = members.find((item) => item.userId === node.userId);
    return `@${member?.user.username ?? member?.user.displayName ?? "участник"}`;
  }
  if (node.kind === "role") {
    return `@${roles.find((role) => role.id === node.roleId)?.name ?? "роль"}`;
  }
  return node.kind === "here" ? "@here" : "@everyone";
}

function MessageContentBody({
  content,
  members,
  roles,
}: {
  content: MessageContent;
  members: readonly ChatDetail["chat"]["members"][number][];
  roles: readonly { id: string; name: string }[];
}) {
  if (content.length === 0) {
    return null;
  }

  return (
    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-paper">
      {content.map((node, index) =>
        node.type === "mention" ? (
          <span
            className="border border-phosphor/40 bg-phosphor/10 px-1 font-mono text-[0.85em] text-phosphor"
            key={`mention-${index}`}
          >
            {mentionLabel(node, members, roles)}
          </span>
        ) : (
          <span key={`text-${index}`}>{node.text}</span>
        ),
      )}
    </p>
  );
}

export function ChatConsole({
  currentUser,
  granted,
  initialChatId = null,
  focusMessageId = null,
}: {
  currentUser: CurrentUser;
  granted: Set<Permission>;
  initialChatId?: string | null;
  focusMessageId?: string | null;
}) {
  const utils = trpc.useUtils();
  const chats = trpc.chats.list.useQuery({ limit: 100 });
  const { socket, connected, onlineUserIds, subscribeChat } = useRealtime();
  const [selectedChatId, setSelectedChatId] = useState<string | null>(initialChatId);
  const [search, setSearch] = useState("");
  const [showNewChat, setShowNewChat] = useState(false);
  // Phones show one pane at a time: the list first, then the conversation.
  const [mobileConversation, setMobileConversation] = useState(Boolean(initialChatId));

  function selectChat(chatId: string) {
    setSelectedChatId(chatId);
    setMobileConversation(true);
  }

  const searchQuery = trpc.messages.search.useQuery(
    { query: search.trim(), limit: 25 },
    { enabled: search.trim().length >= 2 },
  );

  const activeChatId = useMemo(() => {
    if (selectedChatId && chats.data?.some((chat) => chat.id === selectedChatId)) {
      return selectedChatId;
    }
    return chats.data?.[0]?.id ?? null;
  }, [chats.data, selectedChatId]);

  useEffect(() => {
    if (!socket) {
      return;
    }

    const onChatUpdated = () => {
      void utils.chats.list.invalidate();
    };

    socket.on("chat:updated" satisfies RealtimeEventName, onChatUpdated);
    socket.on("presence:update", () => undefined);

    return () => {
      socket.off("chat:updated", onChatUpdated);
    };
  }, [socket, utils]);

  useEffect(() => {
    if (activeChatId) {
      subscribeChat(activeChatId);
    }
  }, [activeChatId, subscribeChat]);

  const selectedChat = chats.data?.find((chat) => chat.id === activeChatId) ?? null;

  return (
    <section className="crt-panel flex min-h-[70vh] flex-col overflow-hidden">
      <div className="grid min-h-[70vh] grid-rows-1 lg:grid-cols-[300px_1fr]">
        <aside
          className={
            mobileConversation
              ? "hidden min-h-0 flex-col border-olive-700/70 lg:flex lg:border-r"
              : "flex min-h-0 flex-col border-olive-700/70 lg:flex lg:border-r"
          }
        >
          <div className="flex items-center justify-between gap-2 border-b border-olive-700/70 px-3 py-3">
            <div className="flex items-center gap-2">
              <span
                className={
                  connected
                    ? "status-lamp size-1.5 rounded-full bg-patina"
                    : "size-1.5 rounded-full bg-rust"
                }
                aria-hidden="true"
              />
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim">
                {connected ? "канал активен" : "офлайн"}
              </span>
            </div>
            <button
              className={ghostButtonClass}
              onClick={() => setShowNewChat((value) => !value)}
              type="button"
            >
              {showNewChat ? "Закрыть" : "Новый"}
            </button>
          </div>

          {showNewChat ? (
            <NewChatPanel
              canCreateChannel={granted.has("manage_channels")}
              currentUserId={currentUser.id}
              onCreated={(chatId) => {
                setShowNewChat(false);
                selectChat(chatId);
                void utils.chats.list.invalidate();
              }}
            />
          ) : (
            <>
              <div className="border-b border-olive-700/70 px-3 py-2">
                <input
                  aria-label="Поиск по сообщениям"
                  className={fieldClass}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Поиск по сообщениям…"
                  value={search}
                />
              </div>

              {search.trim().length >= 2 ? (
                <SearchResults
                  loading={searchQuery.isLoading}
                  onSelect={(chatId) => {
                    selectChat(chatId);
                    setSearch("");
                  }}
                  results={searchQuery.data?.items ?? []}
                />
              ) : (
                <div className="min-h-0 flex-1 overflow-y-auto">
                  {chats.data?.map((chat) => (
                    <ChatListItem
                      active={chat.id === activeChatId}
                      chat={chat}
                      currentUserId={currentUser.id}
                      key={chat.id}
                      onSelect={() => selectChat(chat.id)}
                      onlineUserIds={onlineUserIds}
                    />
                  ))}
                  {chats.data?.length === 0 ? (
                    <p className="px-3 py-4 text-xs text-paper-dim">
                      Чатов пока нет. Создайте группу, канал или личный чат.
                    </p>
                  ) : null}
                </div>
              )}
            </>
          )}
        </aside>

        <div
          className={
            mobileConversation ? "flex min-h-0 flex-col" : "hidden min-h-0 flex-col lg:flex"
          }
        >
          {selectedChat ? (
            <ChatPanel
              chat={selectedChat}
              currentUser={currentUser}
              focusMessageId={focusMessageId}
              key={selectedChat.id}
              onBack={() => setMobileConversation(false)}
              onOpenChat={selectChat}
              onlineUserIds={onlineUserIds}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
              <p className="font-display text-xl text-paper">Канал не выбран</p>
              <p className="max-w-sm text-sm leading-relaxed text-paper-dim">
                Выберите переписку слева или создайте новый канал. Ретранслятор работает в реальном
                времени через отдельный узел Socket.IO.
              </p>
              <button className={buttonClass} onClick={() => setShowNewChat(true)} type="button">
                Начать переписку
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function ChatListItem({
  chat,
  active,
  currentUserId,
  onlineUserIds,
  onSelect,
}: {
  chat: ChatSummary;
  active: boolean;
  currentUserId: string;
  onlineUserIds: ReadonlySet<string>;
  onSelect: () => void;
}) {
  const online = chat.members.some(
    (member) => member.userId !== currentUserId && onlineUserIds.has(member.userId),
  );

  return (
    <button
      className={
        active
          ? "flex w-full flex-col gap-1 border-l-2 border-phosphor bg-phosphor/10 px-3 py-3 text-left"
          : "flex w-full flex-col gap-1 border-l-2 border-transparent px-3 py-3 text-left transition-colors hover:bg-olive-800/50"
      }
      onClick={onSelect}
      type="button"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <span className="font-mono text-[11px] text-phosphor-dim">
            {chat.type === "DM" ? "@" : chat.type === "CHANNEL" ? "#" : "≋"}
          </span>
          <span className="truncate text-sm text-paper">{chat.displayName}</span>
          {chat.type === "DM" && online ? (
            <span className="size-1.5 shrink-0 rounded-full bg-patina" aria-label="в сети" />
          ) : null}
        </span>
        {chat.unreadCount > 0 ? (
          <span className="min-w-5 border border-rust/60 bg-rust/20 px-1 text-center font-mono text-[10px] text-paper">
            {chat.unreadCount > 99 ? "99+" : chat.unreadCount}
          </span>
        ) : null}
      </span>
      <span className="flex items-center justify-between gap-2 font-mono text-[10px] text-paper-dim">
        <span className="truncate">
          {!chat.isMember
            ? "канал · вступить"
            : chat.lastMessage
              ? `${chat.lastMessage.deleted ? "" : `${chat.lastMessage.authorName}: `}${chat.lastMessage.preview}`
              : "пусто"}
        </span>
        {chat.lastMessage ? (
          <span className="shrink-0">{formatTime(chat.lastMessage.createdAt)}</span>
        ) : null}
      </span>
    </button>
  );
}

function SearchResults({
  results,
  loading,
  onSelect,
}: {
  results: SearchResult[];
  loading: boolean;
  onSelect: (chatId: string) => void;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {loading ? (
        <p className="px-3 py-4 font-mono text-[10px] uppercase tracking-[0.2em] text-phosphor-dim">
          Поиск…
        </p>
      ) : null}
      {!loading && results.length === 0 ? (
        <p className="px-3 py-4 text-xs text-paper-dim">Ничего не найдено.</p>
      ) : null}
      {results.map((result) => (
        <button
          className="flex w-full flex-col gap-1 border-b border-olive-700/50 px-3 py-3 text-left transition-colors hover:bg-olive-800/50"
          key={result.message.id}
          onClick={() => onSelect(result.chat.id)}
          type="button"
        >
          <span className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-paper-dim">
            <span>{result.chat.displayName}</span>
            <span>{formatTime(result.message.createdAt)}</span>
          </span>
          <span className="line-clamp-2 text-xs leading-relaxed text-paper">
            {result.message.deletedAt
              ? "Сообщение удалено"
              : messagePreview(result.message.content, 120) ||
                attachmentPreviewLabel(result.message.attachments)}
          </span>
        </button>
      ))}
    </div>
  );
}

function NewChatPanel({
  onCreated,
  canCreateChannel,
  currentUserId,
}: {
  onCreated: (chatId: string) => void;
  canCreateChannel: boolean;
  currentUserId: string;
}) {
  const utils = trpc.useUtils();
  const members = trpc.members.list.useQuery();
  const [mode, setMode] = useState<"DM" | "GROUP" | "CHANNEL">("DM");
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [isPrivate, setIsPrivate] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openDm = trpc.chats.openDm.useMutation({
    onSuccess: async (chat) => {
      await utils.chats.list.invalidate();
      onCreated(chat.id);
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const create = trpc.chats.create.useMutation({
    onSuccess: async (chat) => {
      await utils.chats.list.invalidate();
      onCreated(chat.id);
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3">
      <div className="flex flex-wrap gap-1.5">
        {(["DM", "GROUP", ...(canCreateChannel ? (["CHANNEL"] as const) : [])] as const).map(
          (item) => (
            <button
              className={mode === item ? buttonClass : ghostButtonClass}
              key={item}
              onClick={() => {
                setMode(item);
                setError(null);
              }}
              type="button"
            >
              {item === "DM" ? "Личный" : item === "GROUP" ? "Группа" : "Канал"}
            </button>
          ),
        )}
      </div>

      {error ? (
        <p className="border border-rust/60 bg-rust/10 px-3 py-2 text-xs text-paper" role="alert">
          {error}
        </p>
      ) : null}

      {mode === "DM" ? (
        <div className="flex flex-col gap-1">
          {members.data
            ?.filter((member) => member.userId !== currentUserId)
            .map((member) => (
              <button
                className="flex items-center justify-between border border-olive-700/60 px-2 py-2 text-left transition-colors hover:border-phosphor/50"
                key={member.id}
                onClick={() => openDm.mutate({ userId: member.userId })}
                type="button"
              >
                <span className="flex items-center gap-2">
                  <span className="grid size-6 place-items-center border border-olive-700 bg-olive-900 font-mono text-[10px] text-phosphor">
                    {displayName(member.user).slice(0, 1).toUpperCase()}
                  </span>
                  <span className="text-xs text-paper">{displayName(member.user)}</span>
                </span>
                <span className="font-mono text-[10px] text-paper-dim">
                  @{member.user.username}
                </span>
              </button>
            ))}
          {openDm.isPending ? <p className="text-xs text-paper-dim">Открываем…</p> : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim">
            Название
            <input
              className={fieldClass}
              maxLength={64}
              onChange={(event) => setName(event.target.value)}
              value={name}
            />
          </label>
          <label className="flex flex-col gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim">
            Тема
            <input
              className={fieldClass}
              maxLength={250}
              onChange={(event) => setTopic(event.target.value)}
              value={topic}
            />
          </label>
          {mode === "CHANNEL" ? (
            <label className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-paper-dim">
              <input
                checked={isPrivate}
                className="size-3 accent-[#ffb000]"
                onChange={(event) => setIsPrivate(event.target.checked)}
                type="checkbox"
              />
              Приватный канал
            </label>
          ) : null}
          <div>
            <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim">
              Участники
            </p>
            <div className="flex max-h-48 flex-col gap-1 overflow-y-auto">
              {members.data
                ?.filter((member) => member.userId !== currentUserId)
                .map((member) => {
                  const checked = memberIds.includes(member.userId);
                  return (
                    <label
                      className={
                        checked
                          ? "flex cursor-pointer items-center gap-2 border border-phosphor/50 bg-phosphor/10 px-2 py-1.5 font-mono text-[10px] text-phosphor"
                          : "flex cursor-pointer items-center gap-2 border border-olive-700 px-2 py-1.5 font-mono text-[10px] text-paper-dim"
                      }
                      key={member.id}
                    >
                      <input
                        checked={checked}
                        className="size-3 accent-[#ffb000]"
                        onChange={(event) =>
                          setMemberIds((current) =>
                            event.target.checked
                              ? [...current, member.userId]
                              : current.filter((id) => id !== member.userId),
                          )
                        }
                        type="checkbox"
                      />
                      {displayName(member.user)} @{member.user.username}
                    </label>
                  );
                })}
            </div>
          </div>
          <button
            className={buttonClass}
            disabled={create.isPending || name.trim().length === 0}
            onClick={() => {
              setError(null);
              create.mutate({
                type: mode === "CHANNEL" ? "CHANNEL" : "GROUP",
                name,
                topic: topic.trim() || null,
                isPrivate,
                memberIds,
              });
            }}
            type="button"
          >
            {create.isPending ? "Создаём…" : "Создать"}
          </button>
        </div>
      )}
    </div>
  );
}

function ChatPanel({
  chat,
  currentUser,
  onlineUserIds,
  focusMessageId = null,
  onBack,
  onOpenChat,
}: {
  chat: ChatSummary;
  currentUser: CurrentUser;
  onlineUserIds: ReadonlySet<string>;
  focusMessageId?: string | null;
  onBack: () => void;
  onOpenChat: (chatId: string) => void;
}) {
  const utils = trpc.useUtils();
  const { socket } = useRealtime();
  const outbox = useOutbox();
  const detail = trpc.chats.get.useQuery({ chatId: chat.id });
  const messages = trpc.messages.list.useInfiniteQuery(
    { chatId: chat.id, limit: PAGE_SIZE },
    {
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
      refetchOnWindowFocus: true,
    },
  );

  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [typingNames, setTypingNames] = useState<Record<string, string>>({});
  const [showMembers, setShowMembers] = useState(false);
  const [showPinned, setShowPinned] = useState(false);
  const [composerMode, setComposerMode] = useState<"message" | "poll" | "slides">("message");
  const [pollDraft, setPollDraft] = useState({
    question: "",
    options: ["", ""],
    multi: false,
  });
  const [cursor, setCursor] = useState<{ start: number; length: number } | null>(null);
  const [cachedMessages, setCachedMessages] = useState<Message[]>([]);
  const [offlineCopy, setOfflineCopy] = useState(false);
  const [cardMemberId, setCardMemberId] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const typingTimeout = useRef<number | null>(null);
  const typingSentAt = useRef(0);
  const lastMarked = useRef<string | null>(null);
  const memberTimeouts = useRef<Map<string, number>>(new Map());

  const pages = useMemo(() => messages.data?.pages ?? [], [messages.data]);
  const ordered = useMemo(
    () => (messages.data ? [...pages].reverse().flatMap((page) => page.items) : cachedMessages),
    [cachedMessages, messages.data, pages],
  );
  const members = useMemo(() => detail.data?.chat.members ?? [], [detail.data]);
  const roles = detail.data?.roles ?? [];
  const cardMember = cardMemberId
    ? (members.find((member) => member.userId === cardMemberId) ?? null)
    : null;
  const canSend = detail.data?.permissions.canSend ?? false;
  const canAttach = detail.data?.permissions.canAttach ?? false;
  const canPin = detail.data?.permissions.canPin ?? false;
  const canManageMessages = detail.data?.permissions.canManageMessages ?? false;

  const parsedDate = useMemo(
    () =>
      editing || !text.trim() ? null : parseNaturalDate(text, { timezone: currentUser.timezone }),
    [text, editing, currentUser.timezone],
  );
  const scheduleTarget =
    parsedDate && parsedDate.date.getTime() > Date.now() + 5_000 ? parsedDate : null;

  const [uploads, setUploads] = useState<UploadTask[]>([]);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunks = useRef<Blob[]>([]);
  const recordStream = useRef<MediaStream | null>(null);
  const recordTimer = useRef<number | null>(null);

  const createUpload = trpc.media.createUpload.useMutation();
  const completeUpload = trpc.media.completeUpload.useMutation();
  const cancelUpload = trpc.media.cancelUpload.useMutation();

  const markRead = trpc.chats.markRead.useMutation({
    onSuccess: async () => {
      await utils.chats.list.invalidate();
    },
  });
  const setChatLevel = trpc.chats.setNotificationLevel.useMutation({
    onSuccess: async () => {
      await utils.chats.get.invalidate({ chatId: chat.id });
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  useEffect(() => {
    const latest = ordered.at(-1);
    if (!chat.isMember || !latest || lastMarked.current === latest.id) {
      return;
    }

    const timeout = window.setTimeout(() => {
      lastMarked.current = latest.id;
      markRead.mutate({ chatId: chat.id, messageId: latest.id });
    }, 350);

    return () => window.clearTimeout(timeout);
  }, [ordered, chat.id, chat.isMember, markRead]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) {
      return;
    }

    const distance = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distance < 240) {
      container.scrollTop = container.scrollHeight;
    }
  }, [ordered.length]);

  useEffect(() => {
    if (ordered.length === 0) {
      return;
    }
    void cacheMessages(ordered.slice(-50));
  }, [ordered]);

  useEffect(() => {
    if (messages.data || cachedMessages.length > 0) {
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine) {
      return;
    }

    let cancelled = false;
    void readCachedMessages<Message>(chat.id).then((rows) => {
      if (!cancelled && rows.length > 0) {
        setCachedMessages(rows);
        setOfflineCopy(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [cachedMessages.length, chat.id, messages.data]);

  useEffect(() => {
    if (!focusMessageId) {
      return;
    }

    const timeout = window.setTimeout(() => {
      const element = document.getElementById(`message-${focusMessageId}`);
      if (element) {
        element.scrollIntoView({ block: "center", behavior: "smooth" });
        element.classList.add("highlight-target");
      }
    }, 120);

    return () => window.clearTimeout(timeout);
  }, [focusMessageId, ordered.length]);

  useEffect(() => {
    if (!socket) {
      return;
    }

    const upsert = (dto: Message) => {
      utils.messages.list.setInfiniteData({ chatId: chat.id, limit: PAGE_SIZE }, (old) => {
        if (!old) {
          return old;
        }

        const pagesCopy = old.pages.map((page) => ({ ...page, items: [...page.items] }));
        for (const page of pagesCopy) {
          const index = page.items.findIndex(
            (item) => item.id === dto.id || (dto.clientId && item.clientId === dto.clientId),
          );
          if (index >= 0) {
            page.items[index] = dto;
            return { ...old, pages: pagesCopy };
          }
        }

        pagesCopy[0]?.items.push(dto);
        return { ...old, pages: pagesCopy };
      });
    };

    const onNew = (dto: Message) => {
      if (dto.chatId !== chat.id) {
        return;
      }
      upsert(dto);
      lastMarked.current = null;

      if (dto.authorId !== currentUser.id) {
        const mentionsMe =
          dto.content.some(
            (node) =>
              node.type === "mention" &&
              ((node.kind === "user" && node.userId === currentUser.id) ||
                node.kind === "here" ||
                node.kind === "everyone"),
          ) || dto.replyTo?.authorId === currentUser.id;
        playSound(mentionsMe ? "mention" : "receive");
      }
    };

    const onUpdated = (dto: Message) => {
      if (dto.chatId !== chat.id) {
        return;
      }
      upsert(dto);
      void utils.chats.get.invalidate({ chatId: chat.id });
    };

    const onDeleted = (payload: { chatId: string; messageId: string; deletedAt: string }) => {
      if (payload.chatId !== chat.id) {
        return;
      }
      utils.messages.list.setInfiniteData({ chatId: chat.id, limit: PAGE_SIZE }, (old) => {
        if (!old) {
          return old;
        }

        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.id === payload.messageId
                ? {
                    ...item,
                    deletedAt: payload.deletedAt,
                    content: [],
                    contentText: "",
                    attachments: [],
                    reactions: [],
                    poll: null,
                    slideDeck: null,
                    linkPreview: null,
                  }
                : item,
            ),
          })),
        };
      });
      void utils.chats.get.invalidate({ chatId: chat.id });
    };

    const onReaction = (payload: {
      chatId: string;
      messageId: string;
      reactions: Message["reactions"];
    }) => {
      if (payload.chatId !== chat.id) {
        return;
      }
      utils.messages.list.setInfiniteData({ chatId: chat.id, limit: PAGE_SIZE }, (old) => {
        if (!old) {
          return old;
        }

        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.id === payload.messageId ? { ...item, reactions: payload.reactions } : item,
            ),
          })),
        };
      });
    };

    const onTyping = (payload: {
      chatId: string;
      userId: string;
      author: { displayName: string | null; name: string; username: string | null };
      isTyping: boolean;
    }) => {
      if (payload.chatId !== chat.id || payload.userId === currentUser.id) {
        return;
      }

      const existing = memberTimeouts.current.get(payload.userId);
      if (existing) {
        window.clearTimeout(existing);
      }

      if (payload.isTyping) {
        setTypingNames((current) => ({
          ...current,
          [payload.userId]: displayName(payload.author),
        }));
        const timeout = window.setTimeout(() => {
          setTypingNames((current) => {
            const next = { ...current };
            delete next[payload.userId];
            return next;
          });
          memberTimeouts.current.delete(payload.userId);
        }, 4_000);
        memberTimeouts.current.set(payload.userId, timeout);
      } else {
        setTypingNames((current) => {
          const next = { ...current };
          delete next[payload.userId];
          return next;
        });
        memberTimeouts.current.delete(payload.userId);
      }
    };

    const onPollUpdated = (payload: { chatId: string; messageId: string; poll: PollDto }) => {
      if (payload.chatId !== chat.id) {
        return;
      }
      utils.messages.list.setInfiniteData({ chatId: chat.id, limit: PAGE_SIZE }, (old) => {
        if (!old) {
          return old;
        }
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.id === payload.messageId ? { ...item, poll: payload.poll } : item,
            ),
          })),
        };
      });
    };

    const onLinkPreviewUpdated = (payload: {
      chatId: string;
      messageId: string;
      preview: Message["linkPreview"];
    }) => {
      if (payload.chatId !== chat.id) {
        return;
      }
      utils.messages.list.setInfiniteData({ chatId: chat.id, limit: PAGE_SIZE }, (old) => {
        if (!old) {
          return old;
        }
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.id === payload.messageId ? { ...item, linkPreview: payload.preview } : item,
            ),
          })),
        };
      });
    };

    socket.on("message:new", onNew);
    socket.on("message:updated", onUpdated);
    socket.on("message:deleted", onDeleted);
    socket.on("message:reaction", onReaction);
    socket.on("poll:updated", onPollUpdated);
    socket.on("link-preview:updated", onLinkPreviewUpdated);
    socket.on("typing", onTyping);

    const timeouts = memberTimeouts.current;

    return () => {
      socket.off("message:new", onNew);
      socket.off("message:updated", onUpdated);
      socket.off("message:deleted", onDeleted);
      socket.off("message:reaction", onReaction);
      socket.off("poll:updated", onPollUpdated);
      socket.off("link-preview:updated", onLinkPreviewUpdated);
      socket.off("typing", onTyping);
      for (const timeout of timeouts.values()) {
        window.clearTimeout(timeout);
      }
      timeouts.clear();
    };
  }, [socket, chat.id, currentUser.id, utils]);

  async function uploadFile(file: File, kind: MediaKind = inferMediaKind(file.type)) {
    const localId = crypto.randomUUID();
    const limit = MEDIA_SIZE_LIMITS[kind];

    setUploads((current) => [
      ...current,
      {
        localId,
        fileName: file.name || "вложение",
        kind,
        size: file.size,
        status: "uploading",
        progress: 0,
      },
    ]);

    if (file.size > limit) {
      setUploads((current) =>
        current.map((task) =>
          task.localId === localId
            ? {
                ...task,
                status: "error",
                error: `Файл больше ${Math.round(limit / 1024 / 1024)} МБ`,
              }
            : task,
        ),
      );
      return;
    }

    let attachmentId: string | undefined;

    try {
      const ticket = await createUpload.mutateAsync({
        chatId: chat.id,
        kind,
        mime: file.type || "application/octet-stream",
        size: file.size,
        fileName: file.name || undefined,
      });
      attachmentId = ticket.attachmentId;

      setUploads((current) =>
        current.map((task) => (task.localId === localId ? { ...task, attachmentId } : task)),
      );

      await uploadFileWithProgress(ticket.uploadUrl, file, ticket.headers, (progress) => {
        setUploads((current) =>
          current.map((task) => (task.localId === localId ? { ...task, progress } : task)),
        );
      });

      setUploads((current) =>
        current.map((task) =>
          task.localId === localId ? { ...task, status: "processing", progress: 100 } : task,
        ),
      );

      const attachment = await completeUpload.mutateAsync({ attachmentId });
      setUploads((current) =>
        current.map((task) =>
          task.localId === localId ? { ...task, status: "ready", attachment } : task,
        ),
      );
    } catch (uploadError) {
      if (attachmentId) {
        void cancelUpload.mutateAsync({ attachmentId }).catch(() => undefined);
      }
      setUploads((current) =>
        current.map((task) =>
          task.localId === localId
            ? {
                ...task,
                status: "error",
                error: uploadError instanceof Error ? uploadError.message : "Не удалось загрузить",
              }
            : task,
        ),
      );
    }
  }

  function removeUpload(task: UploadTask) {
    if (task.attachmentId) {
      void cancelUpload.mutateAsync({ attachmentId: task.attachmentId }).catch(() => undefined);
    }
    setUploads((current) => current.filter((item) => item.localId !== task.localId));
  }

  function stopRecording() {
    recorderRef.current?.stop();
  }

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Запись голоса не поддерживается этим браузером");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find(
        (mime) => MediaRecorder.isTypeSupported(mime),
      );
      const recorder = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined);
      recordChunks.current = [];
      recordStream.current = stream;
      recorderRef.current = recorder;
      setRecordSeconds(0);
      setRecording(true);

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recordChunks.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        if (recordTimer.current) {
          window.clearInterval(recordTimer.current);
          recordTimer.current = null;
        }
        recordStream.current?.getTracks().forEach((track) => track.stop());
        recordStream.current = null;
        recorderRef.current = null;
        setRecording(false);

        const type = recorder.mimeType || "audio/webm";
        const blob = new Blob(recordChunks.current, { type });
        recordChunks.current = [];

        if (blob.size > 0) {
          const extension = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
          const file = new File([blob], `voice-${Date.now()}.${extension}`, { type });
          void uploadFile(file, "VOICE");
        }
      };

      recorder.start();
      recordTimer.current = window.setInterval(() => setRecordSeconds((value) => value + 1), 1000);
    } catch {
      setError("Не удалось получить доступ к микрофону");
    }
  }

  useEffect(() => {
    return () => {
      if (recordTimer.current) {
        window.clearInterval(recordTimer.current);
      }
      recordStream.current?.getTracks().forEach((track) => track.stop());
      recorderRef.current?.stop();
    };
  }, []);

  const send = trpc.messages.send.useMutation({
    onMutate: (input) => {
      setError(null);
      const optimistic: Message = {
        id: `optimistic-${input.clientId}`,
        chatId: chat.id,
        authorId: currentUser.id,
        type: input.poll ? "POLL" : input.slideDeck ? "SLIDES" : "TEXT",
        content: input.content ?? [],
        contentText: messagePreview(input.content ?? [], 8_000),
        attachments: uploads.flatMap((task) =>
          task.attachment && (input.attachmentIds ?? []).includes(task.attachment.id)
            ? [task.attachment]
            : [],
        ),
        clientId: input.clientId,
        createdAt: new Date().toISOString(),
        editedAt: null,
        deletedAt: null,
        pinnedAt: null,
        scheduledFor: input.scheduledFor ?? null,
        sentAt: input.scheduledFor ? null : new Date().toISOString(),
        author: {
          id: currentUser.id,
          username: currentUser.username,
          displayName: currentUser.displayName,
          name: currentUser.name,
          image: currentUser.image,
        },
        replyTo: replyTo
          ? {
              id: replyTo.id,
              authorId: replyTo.authorId,
              authorName: displayName(replyTo.author),
              preview: messagePreview(replyTo.content, 80),
              deleted: Boolean(replyTo.deletedAt),
            }
          : null,
        reactions: [],
        poll: null,
        slideDeck: null,
        linkPreview: null,
      };

      utils.messages.list.setInfiniteData({ chatId: chat.id, limit: PAGE_SIZE }, (old) => {
        if (!old) {
          return old;
        }
        const pagesCopy = old.pages.map((page, index) =>
          index === 0 ? { ...page, items: [...page.items, optimistic] } : page,
        );
        return { ...old, pages: pagesCopy };
      });
    },
    onSuccess: (message) => {
      utils.messages.list.setInfiniteData({ chatId: chat.id, limit: PAGE_SIZE }, (old) => {
        if (!old) {
          return old;
        }

        let replaced = false;
        const pages = old.pages.map((page) => ({
          ...page,
          items: page.items.flatMap((item) => {
            if (
              item.id === `optimistic-${message.clientId}` ||
              item.clientId === message.clientId ||
              item.id === message.id
            ) {
              replaced = true;
              return [message];
            }
            return [item];
          }),
        }));

        if (!replaced) {
          pages[0]?.items.push(message);
        }

        return { ...old, pages };
      });
      setText("");
      setReplyTo(null);
      setUploads([]);
      setComposerMode("message");
      setPollDraft({ question: "", options: ["", ""], multi: false });
      lastMarked.current = null;
      playSound("send");
      void utils.chats.list.invalidate();
    },
    onError: (mutationError, input) => {
      if (isNetworkError(mutationError) && isQueueableMessage(input)) {
        const queueable: MessageSendInput = {
          ...input,
          content: input.content ?? [],
          attachmentIds: input.attachmentIds ?? [],
          poll: input.poll ? { ...input.poll, multi: input.poll.multi ?? false } : input.poll,
        };
        void outbox.enqueue(queueable);
        setNotice("Нет сети: сообщение в очереди и уйдёт само, когда связь вернётся.");
        return;
      }
      setError(mutationError.message);
      playSound("error");
      utils.messages.list.setInfiniteData({ chatId: chat.id, limit: PAGE_SIZE }, (old) => {
        if (!old) {
          return old;
        }
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.filter((item) => item.clientId !== input.clientId),
          })),
        };
      });
    },
  });

  const edit = trpc.messages.edit.useMutation({
    onSuccess: (message) => {
      setEditing(null);
      utils.messages.list.setInfiniteData({ chatId: chat.id, limit: PAGE_SIZE }, (old) => {
        if (!old) {
          return old;
        }
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((item) => (item.id === message.id ? message : item)),
          })),
        };
      });
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  const remove = trpc.messages.delete.useMutation({
    onError: (mutationError) => setError(mutationError.message),
  });
  const react = trpc.messages.react.useMutation({
    onSuccess: (result, input) => {
      utils.messages.list.setInfiniteData({ chatId: chat.id, limit: PAGE_SIZE }, (old) => {
        if (!old) {
          return old;
        }
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.id === input.messageId ? { ...item, reactions: result.reactions } : item,
            ),
          })),
        };
      });
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const votePoll = trpc.polls.vote.useMutation({
    onSuccess: (result, input) => {
      utils.messages.list.setInfiniteData({ chatId: chat.id, limit: PAGE_SIZE }, (old) => {
        if (!old) {
          return old;
        }
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.id === input.messageId ? { ...item, poll: result.poll } : item,
            ),
          })),
        };
      });
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const closePoll = trpc.polls.close.useMutation({
    onSuccess: (result, input) => {
      utils.messages.list.setInfiniteData({ chatId: chat.id, limit: PAGE_SIZE }, (old) => {
        if (!old) {
          return old;
        }
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.id === input.messageId ? { ...item, poll: result.poll } : item,
            ),
          })),
        };
      });
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const pin = trpc.messages.pin.useMutation({
    onSuccess: async () => {
      await utils.chats.get.invalidate({ chatId: chat.id });
      await utils.chats.list.invalidate();
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const cancelScheduled = trpc.messages.cancelScheduled.useMutation({
    onSuccess: async () => {
      await utils.messages.list.invalidate({ chatId: chat.id });
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const reschedule = trpc.messages.reschedule.useMutation({
    onSuccess: (message) => {
      utils.messages.list.setInfiniteData({ chatId: chat.id, limit: PAGE_SIZE }, (old) => {
        if (!old) {
          return old;
        }
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((item) => (item.id === message.id ? message : item)),
          })),
        };
      });
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const remind = trpc.reminders.create.useMutation({
    onSuccess: (reminder) => {
      setNotice(
        `Напоминание на ${formatDateTimeInZone(new Date(reminder.remindAt), currentUser.timezone)} создано.`,
      );
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  function createReminder(message: Message) {
    const raw = window.prompt(
      "Когда напомнить? Например: завтра в 10:00, через 2 часа, +3d",
      "+2h",
    );
    if (!raw) {
      return;
    }

    const parsed = parseNaturalDate(raw, { timezone: currentUser.timezone });
    if (!parsed) {
      setError("Не удалось распознать дату напоминания");
      return;
    }

    setNotice(null);
    setError(null);
    remind.mutate({
      messageId: message.id,
      remindAt: parsed.date.toISOString(),
      note: messagePreview(message.content, 160) || null,
    });
  }

  function rescheduleMessage(message: Message) {
    const raw = window.prompt(
      "Новое время отправки: завтра в 10:00, +2h, 20 декабря…",
      formatDateTimeInZone(new Date(message.scheduledFor ?? Date.now()), currentUser.timezone),
    );
    if (!raw) {
      return;
    }

    const parsed = parseNaturalDate(raw, { timezone: currentUser.timezone });
    if (!parsed) {
      setError("Не удалось распознать дату отправки");
      return;
    }

    reschedule.mutate({ messageId: message.id, scheduledFor: parsed.date.toISOString() });
  }

  function emitTyping() {
    if (!socket) {
      return;
    }
    const now = Date.now();
    if (now - typingSentAt.current < 1_800) {
      return;
    }
    typingSentAt.current = now;
    socket.emit("typing", { chatId: chat.id, isTyping: true });

    if (typingTimeout.current) {
      window.clearTimeout(typingTimeout.current);
    }
    typingTimeout.current = window.setTimeout(() => {
      socket.emit("typing", { chatId: chat.id, isTyping: false });
    }, 2_400);
  }

  function submit(scheduledFor?: Date) {
    const value = text.trim();
    const readyAttachments = uploads.flatMap((task) =>
      task.status === "ready" && task.attachment ? [task.attachment] : [],
    );
    const readyImages = readyAttachments.filter((attachment) => attachment.kind === "IMAGE");

    if (editing) {
      if (!value) {
        return;
      }
      edit.mutate({ messageId: editing.id, content: buildContent(value, members, roles) });
      return;
    }

    if (composerMode === "poll") {
      const options = pollDraft.options.map((option) => option.trim()).filter(Boolean);
      if (!pollDraft.question.trim() || options.length < 2) {
        setError("Для опроса нужны вопрос и минимум два варианта");
        return;
      }

      setError(null);
      setNotice(null);
      send.mutate({
        chatId: chat.id,
        clientId: crypto.randomUUID(),
        content: value ? buildContent(value, members, roles) : [],
        attachmentIds: [],
        replyToId: replyTo?.id ?? null,
        scheduledFor: scheduledFor?.toISOString() ?? null,
        poll: {
          question: pollDraft.question.trim(),
          options,
          multi: pollDraft.multi,
          closesAt: null,
        },
      });
      return;
    }

    if (composerMode === "slides") {
      if (readyImages.length === 0) {
        setError("Добавьте хотя бы одно изображение для слайдов");
        return;
      }

      setError(null);
      setNotice(null);
      send.mutate({
        chatId: chat.id,
        clientId: crypto.randomUUID(),
        content: value ? buildContent(value, members, roles) : [],
        attachmentIds: [],
        replyToId: replyTo?.id ?? null,
        scheduledFor: scheduledFor?.toISOString() ?? null,
        slideDeck: {
          title: value || null,
          slideAttachmentIds: readyImages.map((attachment) => attachment.id),
        },
      });
      return;
    }

    if (!value && readyAttachments.length === 0) {
      return;
    }

    setError(null);
    setNotice(null);
    send.mutate({
      chatId: chat.id,
      clientId: crypto.randomUUID(),
      content: value ? buildContent(value, members, roles) : [],
      attachmentIds: readyAttachments.map((attachment) => attachment.id),
      replyToId: replyTo?.id ?? null,
      scheduledFor: scheduledFor?.toISOString() ?? null,
    });
  }

  const suggestions = useMemo(() => {
    if (!cursor) {
      return [];
    }

    const fragment = text.slice(cursor.start, cursor.start + cursor.length);
    const query = fragment.slice(1).toLowerCase();
    return members
      .filter(
        (member) =>
          member.user.username?.toLowerCase().startsWith(query) ||
          displayName(member.user).toLowerCase().startsWith(query),
      )
      .slice(0, 6);
  }, [cursor, text, members]);

  function updateText(value: string) {
    setText(value);
    const position = textareaRef.current?.selectionStart ?? value.length;
    const before = value.slice(0, position);
    const match = /@([a-z0-9_.]*)$/i.exec(before);
    setCursor(match ? { start: position - match[0].length, length: match[0].length } : null);
    if (value.trim()) {
      emitTyping();
    }
  }

  function applySuggestion(member: ChatDetail["chat"]["members"][number]) {
    if (!cursor) {
      return;
    }

    const username = member.user.username ?? displayName(member.user);
    const next = `${text.slice(0, cursor.start)}@${username} ${text.slice(cursor.start + cursor.length)}`;
    setText(next);
    setCursor(null);
    requestAnimationFrame(() => {
      const position = cursor.start + username.length + 2;
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(position, position);
    });
  }

  if (messages.isLoading && cachedMessages.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center px-6 py-10">
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-phosphor-dim">
          Загружаем переписку…
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-olive-700/70 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <button
            aria-label="Назад к списку чатов"
            className={`${ghostButtonClass} px-2 lg:hidden`}
            onClick={onBack}
            type="button"
          >
            ←
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-phosphor-dim">
                {chat.type === "DM" ? "@" : chat.type === "CHANNEL" ? "#" : "≋"}
              </span>
              <h2 className="truncate font-display text-base tracking-wide text-paper">
                {chat.displayName}
              </h2>
              {chat.archivedAt ? (
                <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-rust">
                  архив
                </span>
              ) : null}
            </div>
            <p className="truncate font-mono text-[10px] text-paper-dim">
              {chat.topic ||
                (chat.type === "DM" ? "личная переписка" : `${chat.memberCount} участников`)}
              {chat.slowmode > 0 ? ` · slowmode ${chat.slowmode} с` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {typingEntries(typingNames).length > 0 ? (
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-patina">
              {typingEntries(typingNames).join(", ")} печатает…
            </span>
          ) : null}
          {outbox.pendingCount > 0 ? (
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-phosphor-dim">
              очередь · {outbox.pendingCount}
            </span>
          ) : null}
          {chat.isMember ? (
            <select
              aria-label="Уведомления чата"
              className="border border-olive-700 bg-olive-950/70 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-paper-dim"
              onChange={(event) =>
                setChatLevel.mutate({
                  chatId: chat.id,
                  level: event.target.value as "ALL" | "MENTIONS" | "MUTE",
                })
              }
              value={detail.data?.notificationLevel ?? "ALL"}
            >
              <option value="ALL">Все</option>
              <option value="MENTIONS">Упоминания</option>
              <option value="MUTE">Без звука</option>
            </select>
          ) : null}
          <button
            className={ghostButtonClass}
            onClick={() => setShowMembers((value) => !value)}
            type="button"
          >
            {showMembers ? "Скрыть" : "Участники"}
          </button>
          {!chat.isMember ? <JoinChannelButton chatId={chat.id} /> : null}
        </div>
      </header>

      {detail.data?.pinned.length ? (
        <div className="border-b border-olive-700/70 bg-olive-900/60 px-4 py-2">
          <button
            className="flex w-full items-center justify-between gap-2 text-left"
            onClick={() => setShowPinned((value) => !value)}
            type="button"
          >
            <span className="truncate font-mono text-[10px] uppercase tracking-[0.16em] text-phosphor-dim">
              Закреплено · {detail.data.pinned.length}
            </span>
            <span className="font-mono text-[10px] text-paper-dim">
              {showPinned ? "свернуть" : "показать"}
            </span>
          </button>
          {showPinned ? (
            <ul className="mt-2 flex flex-col gap-1">
              {detail.data.pinned.map((item) => (
                <li
                  className="flex items-center justify-between gap-2 border-l-2 border-phosphor/40 pl-2"
                  key={item.id}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-xs text-paper">
                      {item.authorName}: {item.preview || "вложение"}
                    </span>
                    <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-paper-dim">
                      {item.type === "POLL"
                        ? "опрос"
                        : item.type === "SLIDES"
                          ? "слайды"
                          : "сообщение"}
                    </span>
                  </span>
                  {canPin ? (
                    <button
                      className="shrink-0 font-mono text-[10px] uppercase tracking-[0.14em] text-paper-dim hover:text-rust"
                      onClick={() => pin.mutate({ messageId: item.id, pinned: false })}
                      type="button"
                    >
                      открепить
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p className="border-b border-rust/60 bg-rust/10 px-4 py-2 text-xs text-paper" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          className="border-b border-patina/50 bg-patina/10 px-4 py-2 text-xs text-paper"
          role="status"
        >
          {notice}
        </p>
      ) : null}
      {offlineCopy ? (
        <p
          className="border-b border-phosphor/40 bg-phosphor/5 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-phosphor-dim"
          role="status"
        >
          Офлайн-копия · последние сообщения из кэша устройства
        </p>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5" ref={scrollRef}>
            {messages.hasNextPage ? (
              <div className="mb-3 flex justify-center">
                <button
                  className={ghostButtonClass}
                  disabled={messages.isFetchingNextPage}
                  onClick={() => void messages.fetchNextPage()}
                  type="button"
                >
                  {messages.isFetchingNextPage ? "Загружаем…" : "Загрузить ранние"}
                </button>
              </div>
            ) : null}

            {ordered.map((message, index) => {
              const previous = ordered[index - 1];
              const showDay = !previous || !sameDay(previous.createdAt, message.createdAt);

              return (
                <div
                  className={focusMessageId === message.id ? "highlight-target" : undefined}
                  id={`message-${message.id}`}
                  key={message.id}
                >
                  {showDay ? (
                    <div className="my-3 flex items-center gap-2">
                      <span className="h-px flex-1 bg-olive-700/60" />
                      <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-paper-dim">
                        {formatDay(message.createdAt)}
                      </span>
                      <span className="h-px flex-1 bg-olive-700/60" />
                    </div>
                  ) : null}
                  <MessageRow
                    canPin={canPin}
                    canManageMessages={canManageMessages}
                    currentUserId={currentUser.id}
                    message={message}
                    members={members}
                    onCancelScheduled={() => cancelScheduled.mutate({ messageId: message.id })}
                    onClosePoll={() => closePoll.mutate({ messageId: message.id })}
                    onDelete={() => {
                      if (window.confirm("Удалить сообщение?")) {
                        remove.mutate({ messageId: message.id });
                      }
                    }}
                    onEdit={() => {
                      setEditing(message);
                      setText(messagePreview(message.content, 8_000));
                      textareaRef.current?.focus();
                    }}
                    onOpenMember={() => setCardMemberId(message.authorId)}
                    onPin={() => pin.mutate({ messageId: message.id, pinned: !message.pinnedAt })}
                    onReact={(emoji) => react.mutate({ messageId: message.id, emoji })}
                    onRemind={() => createReminder(message)}
                    onReply={() => {
                      setReplyTo(message);
                      textareaRef.current?.focus();
                    }}
                    onReschedule={() => rescheduleMessage(message)}
                    onVotePoll={(optionIds) =>
                      votePoll.mutate({ messageId: message.id, optionIds })
                    }
                    roles={roles}
                    timezone={currentUser.timezone}
                  />
                </div>
              );
            })}

            {ordered.length === 0 ? (
              <p className="py-10 text-center text-sm text-paper-dim">
                Сообщений пока нет. Начните переписку.
              </p>
            ) : null}
          </div>

          {chat.isMember ? (
            <div className="border-t border-olive-700/70 px-3 py-3 sm:px-4">
              {replyTo && !editing ? (
                <div className="mb-2 flex items-center justify-between gap-2 border-l-2 border-phosphor/50 bg-olive-900/60 px-2 py-1">
                  <p className="min-w-0 truncate text-xs text-paper-dim">
                    Ответ {displayName(replyTo.author)}: {messagePreview(replyTo.content, 80)}
                  </p>
                  <button
                    className="text-xs text-paper-dim"
                    onClick={() => setReplyTo(null)}
                    type="button"
                  >
                    ✕
                  </button>
                </div>
              ) : null}
              {editing ? (
                <div className="mb-2 flex items-center justify-between gap-2 border-l-2 border-patina/60 bg-olive-900/60 px-2 py-1">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-patina">
                    Редактирование
                  </p>
                  <button
                    className="text-xs text-paper-dim"
                    onClick={() => {
                      setEditing(null);
                      setText("");
                    }}
                    type="button"
                  >
                    ✕
                  </button>
                </div>
              ) : null}

              {uploads.length > 0 ? (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {uploads.map((task) => (
                    <div
                      className={
                        task.status === "error"
                          ? "flex items-center gap-2 border border-rust/60 bg-rust/10 px-2 py-1"
                          : "flex items-center gap-2 border border-olive-700 bg-olive-900/60 px-2 py-1"
                      }
                      key={task.localId}
                    >
                      {task.attachment?.kind === "IMAGE" ? (
                        <img
                          alt=""
                          className="size-8 border border-olive-700 object-cover"
                          src={task.attachment.thumbnailUrl ?? task.attachment.url}
                        />
                      ) : (
                        <span className="grid size-8 place-items-center border border-olive-700 font-mono text-[9px] text-phosphor">
                          {task.kind}
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block max-w-40 truncate text-[11px] text-paper">
                          {task.fileName}
                        </span>
                        <span className="block font-mono text-[9px] text-paper-dim">
                          {task.status === "uploading"
                            ? `${task.progress}%`
                            : task.status === "processing"
                              ? "обработка…"
                              : task.status === "ready"
                                ? formatMediaSize(task.size)
                                : (task.error ?? "ошибка")}
                        </span>
                      </span>
                      <button
                        aria-label="Убрать вложение"
                        className="px-1 font-mono text-[10px] text-paper-dim hover:text-rust"
                        onClick={() => removeUpload(task)}
                        type="button"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}

              {suggestions.length > 0 ? (
                <div className="mb-2 flex flex-wrap gap-1">
                  {suggestions.map((member) => (
                    <button
                      className={ghostButtonClass}
                      key={member.userId}
                      onClick={() => applySuggestion(member)}
                      type="button"
                    >
                      @{member.user.username ?? displayName(member.user)}
                    </button>
                  ))}
                </div>
              ) : null}

              {parsedDate && !editing ? (
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border border-phosphor/30 bg-phosphor/5 px-2 py-1">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-phosphor">
                    {scheduleTarget
                      ? `Дата: ${formatDateTimeInZone(scheduleTarget.date, currentUser.timezone)}`
                      : `Дата уже прошла: ${formatDateTimeInZone(parsedDate.date, currentUser.timezone)}`}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      className={ghostButtonClass}
                      disabled={remind.isPending}
                      onClick={() => {
                        setError(null);
                        setNotice(null);
                        remind.mutate({
                          remindAt: (scheduleTarget ?? parsedDate).date.toISOString(),
                          note: messagePreview(buildContent(text, members, roles), 160) || null,
                        });
                      }}
                      type="button"
                    >
                      Напомнить
                    </button>
                    {scheduleTarget ? (
                      <button
                        className={buttonClass}
                        disabled={!canSend || send.isPending}
                        onClick={() => submit(scheduleTarget.date)}
                        type="button"
                      >
                        Отложить
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["message", "Текст"],
                    ["poll", "Опрос"],
                    ["slides", "Слайды"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    className={composerMode === mode ? buttonClass : ghostButtonClass}
                    disabled={Boolean(editing)}
                    key={mode}
                    onClick={() => {
                      setComposerMode(mode);
                      setError(null);
                      setNotice(null);
                    }}
                    type="button"
                  >
                    {label}
                  </button>
                ))}
                {composerMode === "slides" ? (
                  <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-paper-dim">
                    изображения станут слайдами ·{" "}
                    {
                      uploads.filter(
                        (task) => task.attachment?.kind === "IMAGE" && task.status === "ready",
                      ).length
                    }
                  </span>
                ) : null}
              </div>

              {composerMode === "poll" ? (
                <div className="mb-2 flex flex-col gap-1.5 border border-phosphor/30 bg-phosphor/5 px-2 py-2">
                  <input
                    className={fieldClass}
                    maxLength={200}
                    onChange={(event) =>
                      setPollDraft((current) => ({ ...current, question: event.target.value }))
                    }
                    placeholder="Вопрос опроса"
                    value={pollDraft.question}
                  />
                  {pollDraft.options.map((option, index) => (
                    <div className="flex gap-1" key={index}>
                      <input
                        aria-label={`Вариант ${index + 1}`}
                        className={fieldClass}
                        maxLength={120}
                        onChange={(event) =>
                          setPollDraft((current) => ({
                            ...current,
                            options: current.options.map((value, optionIndex) =>
                              optionIndex === index ? event.target.value : value,
                            ),
                          }))
                        }
                        placeholder={`Вариант ${index + 1}`}
                        value={option}
                      />
                      <button
                        aria-label="Удалить вариант"
                        className={ghostButtonClass}
                        disabled={pollDraft.options.length <= 2}
                        onClick={() =>
                          setPollDraft((current) => ({
                            ...current,
                            options: current.options.filter(
                              (_, optionIndex) => optionIndex !== index,
                            ),
                          }))
                        }
                        type="button"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      className={ghostButtonClass}
                      disabled={pollDraft.options.length >= 10}
                      onClick={() =>
                        setPollDraft((current) => ({
                          ...current,
                          options: [...current.options, ""],
                        }))
                      }
                      type="button"
                    >
                      + вариант
                    </button>
                    <label className="flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.14em] text-paper-dim">
                      <input
                        checked={pollDraft.multi}
                        className="size-3 accent-[#ffb000]"
                        onChange={(event) =>
                          setPollDraft((current) => ({ ...current, multi: event.target.checked }))
                        }
                        type="checkbox"
                      />
                      несколько ответов
                    </label>
                  </div>
                </div>
              ) : null}

              <input
                className="hidden"
                multiple
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = "";
                  for (const file of files) {
                    void uploadFile(file);
                  }
                }}
                ref={fileInputRef}
                type="file"
              />

              <div className="flex items-end gap-2">
                <div className="flex shrink-0 flex-col gap-1">
                  <button
                    aria-label="Прикрепить файл"
                    className={ghostButtonClass}
                    disabled={!canAttach || !canSend || send.isPending || Boolean(editing)}
                    onClick={() => fileInputRef.current?.click()}
                    title="Прикрепить файл"
                    type="button"
                  >
                    Файл
                  </button>
                  <button
                    aria-label={recording ? "Остановить запись" : "Записать голосовое"}
                    className={recording ? dangerButtonClass : ghostButtonClass}
                    disabled={!canAttach || !canSend || send.isPending || Boolean(editing)}
                    onClick={() => (recording ? stopRecording() : void startRecording())}
                    title={recording ? "Остановить запись" : "Голосовое сообщение"}
                    type="button"
                  >
                    {recording ? `■ ${recordSeconds}с` : "Голос"}
                  </button>
                </div>
                <textarea
                  aria-label="Текст сообщения"
                  className={`${fieldClass} min-h-11 max-h-40 resize-y`}
                  disabled={!canSend || send.isPending}
                  onChange={(event) => updateText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      submit();
                    }
                    if (event.key === "Escape") {
                      setReplyTo(null);
                      setEditing(null);
                    }
                  }}
                  placeholder={
                    canSend
                      ? "Сообщение… @ — упомянуть участника, Shift+Enter — новая строка"
                      : "Нет права send_messages"
                  }
                  ref={textareaRef}
                  value={text}
                />
                <button
                  className={buttonClass}
                  disabled={
                    !canSend ||
                    send.isPending ||
                    (composerMode === "poll"
                      ? !pollDraft.question.trim() ||
                        pollDraft.options.filter((option) => option.trim()).length < 2
                      : composerMode === "slides"
                        ? !uploads.some(
                            (task) => task.status === "ready" && task.attachment?.kind === "IMAGE",
                          )
                        : text.trim().length === 0 &&
                          !uploads.some((task) => task.status === "ready"))
                  }
                  onClick={() => submit()}
                  type="button"
                >
                  {editing
                    ? "Сохранить"
                    : send.isPending
                      ? "Шлём…"
                      : composerMode === "poll"
                        ? "Опубликовать"
                        : composerMode === "slides"
                          ? "Колоду"
                          : "Отправить"}
                </button>
              </div>
            </div>
          ) : (
            <div className="border-t border-olive-700/70 px-4 py-3">
              <p className="text-xs text-paper-dim">
                Вступите в канал, чтобы отправлять сообщения.
              </p>
            </div>
          )}
        </div>

        {showMembers ? (
          <ChatMembersPanel
            chat={chat}
            detail={detail.data}
            onlineUserIds={onlineUserIds}
            onClose={() => setShowMembers(false)}
          />
        ) : null}
      </div>

      <MemberCard
        currentUserId={currentUser.id}
        member={cardMember}
        onClose={() => setCardMemberId(null)}
        onOpenChat={(chatId) => {
          setCardMemberId(null);
          onOpenChat(chatId);
        }}
        online={cardMember ? onlineUserIds.has(cardMember.userId) : false}
      />
    </div>
  );
}

function typingEntries(values: Record<string, string>): string[] {
  return Object.values(values).filter(Boolean);
}

function JoinChannelButton({ chatId }: { chatId: string }) {
  const utils = trpc.useUtils();
  const join = trpc.chats.join.useMutation({
    onSuccess: async () => {
      await utils.chats.list.invalidate();
      await utils.chats.get.invalidate({ chatId });
    },
  });

  return (
    <button
      className={buttonClass}
      disabled={join.isPending}
      onClick={() => join.mutate({ chatId })}
      type="button"
    >
      {join.isPending ? "Вступаем…" : "Вступить"}
    </button>
  );
}

function MessageRow({
  message,
  currentUserId,
  canPin,
  canManageMessages,
  members,
  roles,
  timezone,
  onReply,
  onEdit,
  onDelete,
  onPin,
  onOpenMember,
  onReact,
  onRemind,
  onCancelScheduled,
  onReschedule,
  onVotePoll,
  onClosePoll,
}: {
  message: Message;
  currentUserId: string;
  canPin: boolean;
  canManageMessages: boolean;
  members: readonly ChatDetail["chat"]["members"][number][];
  roles: readonly { id: string; name: string }[];
  timezone: string;
  onReply: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onPin: () => void;
  onOpenMember: () => void;
  onReact: (emoji: string) => void;
  onRemind: () => void;
  onCancelScheduled: () => void;
  onReschedule: () => void;
  onVotePoll: (optionIds: string[]) => void;
  onClosePoll: () => void;
}) {
  const own = message.authorId === currentUserId;
  const deleted = Boolean(message.deletedAt);
  const pending = Boolean(message.scheduledFor) && !message.sentAt;
  const editable = own && !pending;

  return (
    <article
      className={
        own
          ? "message-enter group ml-auto mb-3 max-w-[92%] border border-phosphor/25 bg-phosphor/5 px-3 py-2 sm:max-w-[78%]"
          : "message-enter group mr-auto mb-3 max-w-[92%] border border-olive-700/60 bg-olive-900/50 px-3 py-2 sm:max-w-[78%]"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-paper-dim">
          <button
            className={
              own
                ? "text-phosphor underline-offset-2 hover:underline focus-ring"
                : "text-paper underline-offset-2 hover:text-phosphor hover:underline focus-ring"
            }
            onClick={onOpenMember}
            type="button"
          >
            {displayName(message.author)}
          </button>
          <span>{formatTime(message.createdAt)}</span>
          {message.editedAt ? <span className="text-paper-dim/60">изм.</span> : null}
          {message.pinnedAt ? <span className="text-phosphor-dim">закреплено</span> : null}
          {pending ? (
            <span className="text-phosphor-dim">
              отложено · {formatDateTimeInZone(new Date(message.scheduledFor!), timezone)}
            </span>
          ) : null}
        </p>
        {!deleted ? (
          <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            {pending && own ? (
              <>
                <IconButton label="Изменить время" onClick={onReschedule}>
                  ⏱
                </IconButton>
                <IconButton label="Отменить отправку" onClick={onCancelScheduled}>
                  ✕
                </IconButton>
              </>
            ) : (
              <>
                <IconButton label="Ответить" onClick={onReply}>
                  ↩
                </IconButton>
                {editable ? (
                  <IconButton label="Изменить" onClick={onEdit}>
                    ✎
                  </IconButton>
                ) : null}
                <IconButton label="Напомнить" onClick={onRemind}>
                  ⏰
                </IconButton>
                {canPin ? (
                  <IconButton label={message.pinnedAt ? "Открепить" : "Закрепить"} onClick={onPin}>
                    ⚑
                  </IconButton>
                ) : null}
                <IconButton label="Удалить" onClick={onDelete}>
                  ✕
                </IconButton>
              </>
            )}
          </div>
        ) : null}
      </div>

      {message.replyTo ? (
        <div className="mt-1 border-l-2 border-olive-700 pl-2 text-xs text-paper-dim">
          <span className="text-phosphor-dim">{message.replyTo.authorName}: </span>
          {message.replyTo.preview}
        </div>
      ) : null}

      <div className="mt-1">
        {deleted ? (
          <p className="text-sm italic text-paper-dim/70">Сообщение удалено</p>
        ) : (
          <>
            {message.poll ? (
              <PollCard
                canClose={own || canManageMessages}
                currentUserId={currentUserId}
                onClose={onClosePoll}
                onVote={onVotePoll}
                poll={message.poll}
                timezone={timezone}
              />
            ) : null}
            {message.slideDeck ? <SlideDeckCard deck={message.slideDeck} /> : null}
            {!message.slideDeck ? <MessageAttachments attachments={message.attachments} /> : null}
            <MessageContentBody content={message.content} members={members} roles={roles} />
            {message.linkPreview ? <LinkPreviewCard preview={message.linkPreview} /> : null}
          </>
        )}
      </div>

      {!deleted ? (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {message.reactions.map((reaction) => (
            <button
              className={
                reaction.me
                  ? "border border-phosphor/60 bg-phosphor/15 px-1.5 py-0.5 font-mono text-[10px] text-phosphor"
                  : "border border-olive-700 px-1.5 py-0.5 font-mono text-[10px] text-paper-dim hover:border-phosphor/50"
              }
              key={reaction.emoji}
              onClick={() => onReact(reaction.emoji)}
              type="button"
            >
              {reaction.emoji} {reaction.count}
            </button>
          ))}
          <div className="hidden gap-1 group-hover:flex focus-within:flex">
            {REACTION_SET.filter(
              (emoji) => !message.reactions.some((item) => item.emoji === emoji),
            ).map((emoji) => (
              <button
                className="border border-transparent px-1 font-mono text-[11px] text-paper-dim hover:border-olive-700"
                key={emoji}
                onClick={() => onReact(emoji)}
                type="button"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </article>
  );
}

function IconButton({
  children,
  label,
  onClick,
}: {
  children: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      aria-label={label}
      className="border border-transparent px-1 font-mono text-[11px] text-paper-dim hover:border-olive-700 hover:text-phosphor"
      onClick={onClick}
      title={label}
      type="button"
    >
      {children}
    </button>
  );
}

function ChatMembersPanel({
  chat,
  detail,
  onlineUserIds,
  onClose,
}: {
  chat: ChatSummary;
  detail: ChatDetail | undefined;
  onlineUserIds: ReadonlySet<string>;
  onClose: () => void;
}) {
  const utils = trpc.useUtils();
  const workspaceMembers = trpc.members.list.useQuery();
  const [name, setName] = useState(detail?.chat.name ?? chat.name ?? "");
  const [topic, setTopic] = useState(detail?.chat.topic ?? chat.topic ?? "");
  const [slowmode, setSlowmode] = useState(detail?.chat.slowmode ?? chat.slowmode);
  const [addUserId, setAddUserId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const remove = trpc.chats.removeMember.useMutation({
    onSuccess: async () => {
      await utils.chats.get.invalidate({ chatId: chat.id });
      await utils.chats.list.invalidate();
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const add = trpc.chats.addMember.useMutation({
    onSuccess: async () => {
      setAddUserId("");
      await utils.chats.get.invalidate({ chatId: chat.id });
      await utils.chats.list.invalidate();
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const update = trpc.chats.update.useMutation({
    onSuccess: async () => {
      await utils.chats.get.invalidate({ chatId: chat.id });
      await utils.chats.list.invalidate();
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const leave = trpc.chats.leave.useMutation({
    onSuccess: async () => {
      await utils.chats.list.invalidate();
      onClose();
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  const members = detail?.chat.members ?? chat.members;
  const canManage = detail?.permissions.canManage ?? false;
  const candidates =
    workspaceMembers.data?.filter(
      (member) => !members.some((existing) => existing.userId === member.userId),
    ) ?? [];

  return (
    <aside className="hidden w-72 shrink-0 flex-col overflow-y-auto border-l border-olive-700/70 bg-olive-950/40 lg:flex">
      <div className="flex items-center justify-between border-b border-olive-700/70 px-3 py-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim">
          Участники · {members.length}
        </p>
        <button
          className="font-mono text-xs text-paper-dim hover:text-phosphor"
          onClick={onClose}
          type="button"
        >
          ✕
        </button>
      </div>

      {error ? (
        <p className="border-b border-rust/60 bg-rust/10 px-3 py-2 text-xs text-paper" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex flex-col gap-1 px-3 py-3">
        {members.map((member) => (
          <div className="flex items-center justify-between gap-2" key={member.userId}>
            <span className="flex min-w-0 items-center gap-2">
              <span
                className={
                  onlineUserIds.has(member.userId)
                    ? "size-1.5 shrink-0 rounded-full bg-patina"
                    : "size-1.5 shrink-0 rounded-full bg-olive-700"
                }
                aria-label={onlineUserIds.has(member.userId) ? "в сети" : "не в сети"}
              />
              <span className="truncate text-xs text-paper">{displayName(member.user)}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {member.role !== "MEMBER" ? (
                <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-phosphor-dim">
                  {member.role === "OWNER" ? "owner" : "admin"}
                </span>
              ) : null}
              {canManage && member.role !== "OWNER" ? (
                <button
                  className="font-mono text-[11px] text-rust hover:text-paper"
                  onClick={() => remove.mutate({ chatId: chat.id, userId: member.userId })}
                  title="Исключить"
                  type="button"
                >
                  ✕
                </button>
              ) : null}
            </span>
          </div>
        ))}
      </div>

      {canManage && candidates.length > 0 ? (
        <div className="border-t border-olive-700/70 px-3 py-3">
          <p className="mb-2 font-mono text-[9px] uppercase tracking-[0.18em] text-paper-dim">
            Добавить участника
          </p>
          <div className="flex gap-1">
            <select
              className={fieldClass}
              onChange={(event) => setAddUserId(event.target.value)}
              value={addUserId}
            >
              <option value="">Выбрать…</option>
              {candidates.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {displayName(member.user)}
                </option>
              ))}
            </select>
            <button
              className={buttonClass}
              disabled={!addUserId || add.isPending}
              onClick={() => add.mutate({ chatId: chat.id, userId: addUserId })}
              type="button"
            >
              +
            </button>
          </div>
        </div>
      ) : null}

      {canManage ? (
        <div className="border-t border-olive-700/70 px-3 py-3">
          <p className="mb-2 font-mono text-[9px] uppercase tracking-[0.18em] text-paper-dim">
            Настройки чата
          </p>
          <div className="flex flex-col gap-2">
            <input
              className={fieldClass}
              maxLength={64}
              onChange={(event) => setName(event.target.value)}
              placeholder="Название"
              value={name}
            />
            <input
              className={fieldClass}
              maxLength={250}
              onChange={(event) => setTopic(event.target.value)}
              placeholder="Тема"
              value={topic}
            />
            <label className="flex items-center justify-between gap-2 font-mono text-[9px] uppercase tracking-[0.16em] text-paper-dim">
              Slowmode, с
              <input
                className={`${fieldClass} w-24`}
                max={21_600}
                min={0}
                onChange={(event) => setSlowmode(Math.max(0, Number(event.target.value)))}
                type="number"
                value={slowmode}
              />
            </label>
            <button
              className={buttonClass}
              disabled={update.isPending || name.trim().length === 0}
              onClick={() =>
                update.mutate({
                  chatId: chat.id,
                  name,
                  topic: topic.trim() || null,
                  slowmode,
                })
              }
              type="button"
            >
              {update.isPending ? "Сохраняем…" : "Сохранить"}
            </button>
          </div>
        </div>
      ) : null}

      {chat.isMember ? (
        <div className="mt-auto border-t border-olive-700/70 px-3 py-3">
          <button
            className={dangerButtonClass}
            disabled={leave.isPending}
            onClick={() => {
              if (window.confirm("Покинуть этот чат?")) {
                leave.mutate({ chatId: chat.id });
              }
            }}
            type="button"
          >
            Покинуть чат
          </button>
        </div>
      ) : null}
    </aside>
  );
}
