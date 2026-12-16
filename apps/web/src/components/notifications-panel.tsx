"use client";

import {
  formatDateTimeInZone,
  formatMinuteOfDay,
  parseMinuteOfDay,
  type NotificationSettingsUpdateInput,
} from "@pear/shared";
import type { inferRouterOutputs } from "@trpc/server";
import { useEffect, useState } from "react";

import { useRealtime } from "@/components/realtime-provider";
import { trpc } from "@/lib/trpc";
import type { AppRouter } from "@/server/trpc/routers";

type RouterOutputs = inferRouterOutputs<AppRouter>;
type NotificationItem = RouterOutputs["notifications"]["list"]["items"][number];
type ReminderItem = RouterOutputs["reminders"]["list"][number];
type Settings = RouterOutputs["notifications"]["settings"];

const fieldClass =
  "w-full border border-olive-700 bg-olive-950/70 px-3 py-2 font-mono text-sm text-paper outline-none transition-colors placeholder:text-paper-dim/50 focus:border-phosphor/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor";
const buttonClass =
  "border border-phosphor/60 bg-phosphor/10 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-phosphor transition-colors hover:bg-phosphor/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor disabled:cursor-not-allowed disabled:opacity-50";
const ghostButtonClass =
  "border border-olive-700 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-paper-dim transition-colors hover:border-phosphor/60 hover:text-phosphor focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor disabled:cursor-not-allowed disabled:opacity-50";

const TYPE_LABEL: Record<string, string> = {
  MENTION: "упоминание",
  ROLE_MENTION: "роль",
  EVERYONE: "@everyone",
  HERE: "@here",
  REPLY: "ответ",
  DM: "личное",
  SYSTEM: "система",
};

function formatTime(value: string | Date, timezone: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: timezone,
  }).format(new Date(value));
}

function urlBase64ToUint8Array(value: string): Uint8Array {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }
  return bytes;
}

/**
 * Push needs a registered worker. SerwistProvider normally registers it on
 * load, but a user can reach this button before the registration settles.
 */
async function ensureServiceWorker(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) {
    return existing;
  }
  return navigator.serviceWorker.register("/serwist/sw.js", { scope: "/" });
}

export function NotificationsPanel({
  timezone,
  onOpenChat,
}: {
  timezone: string;
  onOpenChat: (chatId: string) => void;
}) {
  const utils = trpc.useUtils();
  const { socket } = useRealtime();
  const [filter, setFilter] = useState<"all" | "unread" | "mentions">("all");

  const list = trpc.notifications.list.useInfiniteQuery(
    {
      limit: 30,
      unreadOnly: filter === "unread",
      onlyMentions: filter === "mentions",
    },
    { getNextPageParam: (last) => last.nextCursor ?? undefined },
  );

  useEffect(() => {
    if (!socket) {
      return;
    }

    const refresh = () => {
      void utils.notifications.list.invalidate();
      void utils.notifications.unreadCount.invalidate();
    };

    socket.on("notification:new", refresh);
    socket.on("notification:read", refresh);
    socket.on("reminder:fired", refresh);

    return () => {
      socket.off("notification:new", refresh);
      socket.off("notification:read", refresh);
      socket.off("reminder:fired", refresh);
    };
  }, [socket, utils]);

  const markRead = trpc.notifications.markRead.useMutation({
    onSuccess: async () => {
      await utils.notifications.list.invalidate();
      await utils.notifications.unreadCount.invalidate();
    },
  });
  const markAll = trpc.notifications.markAllRead.useMutation({
    onSuccess: async () => {
      await utils.notifications.list.invalidate();
      await utils.notifications.unreadCount.invalidate();
    },
  });

  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const unread = list.data?.pages[0]?.unreadCount ?? 0;

  return (
    <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
      <section className="crt-panel flex flex-col gap-3 p-4 sm:p-5">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-olive-700/70 pb-3">
          <div>
            <h2 className="font-display text-base tracking-wide text-paper">Центр уведомлений</h2>
            <p className="mt-1 text-xs text-paper-dim">
              Упоминания, ответы и системные события. Непрочитанных: {unread}.
            </p>
          </div>
          <button
            className={ghostButtonClass}
            disabled={markAll.isPending || unread === 0}
            onClick={() => markAll.mutate()}
            type="button"
          >
            Прочитать все
          </button>
        </header>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["all", "Все"],
              ["unread", "Непрочитанные"],
              ["mentions", "Мои упоминания"],
            ] as const
          ).map(([value, label]) => (
            <button
              className={filter === value ? buttonClass : ghostButtonClass}
              key={value}
              onClick={() => setFilter(value)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>

        {list.error ? <ErrorLine>{list.error.message}</ErrorLine> : null}
        {markAll.error ? <ErrorLine>{markAll.error.message}</ErrorLine> : null}

        <div className="flex flex-col gap-1.5">
          {items.map((notification) => (
            <NotificationRow
              key={notification.id}
              notification={notification}
              onOpen={() => {
                if (!notification.readAt) {
                  markRead.mutate({ notificationId: notification.id });
                }
                if (notification.chat) {
                  onOpenChat(notification.chat.id);
                }
              }}
              timezone={timezone}
            />
          ))}
          {items.length === 0 ? <p className="text-xs text-paper-dim">Уведомлений нет.</p> : null}
        </div>

        {list.hasNextPage ? (
          <button
            className={ghostButtonClass}
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
            type="button"
          >
            {list.isFetchingNextPage ? "Загружаем…" : "Загрузить ещё"}
          </button>
        ) : null}
      </section>

      <div className="flex flex-col gap-4">
        <NotificationSettings timezone={timezone} />
        <RemindersPanel timezone={timezone} onOpenChat={onOpenChat} />
      </div>
    </div>
  );
}

function ErrorLine({ children }: { children: React.ReactNode }) {
  return (
    <p className="border border-rust/60 bg-rust/10 px-3 py-2 text-xs text-paper" role="alert">
      {children}
    </p>
  );
}

function OkLine({ children }: { children: React.ReactNode }) {
  return (
    <p className="border border-patina/50 bg-patina/10 px-3 py-2 text-xs text-paper" role="status">
      {children}
    </p>
  );
}

function NotificationRow({
  notification,
  timezone,
  onOpen,
}: {
  notification: NotificationItem;
  timezone: string;
  onOpen: () => void;
}) {
  return (
    <button
      className={
        notification.readAt
          ? "flex w-full items-start justify-between gap-3 border border-olive-700/50 bg-olive-950/30 px-3 py-2 text-left transition-colors hover:border-phosphor/40"
          : "flex w-full items-start justify-between gap-3 border border-phosphor/30 bg-phosphor/5 px-3 py-2 text-left transition-colors hover:border-phosphor/60"
      }
      onClick={onOpen}
      type="button"
    >
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2 font-mono text-[9px] uppercase tracking-[0.16em] text-paper-dim">
          <span className="text-phosphor-dim">
            {TYPE_LABEL[notification.type] ?? notification.type}
          </span>
          {notification.chat ? <span>· {notification.chat.displayName}</span> : null}
          {notification.actor ? (
            <span>· {notification.actor.displayName ?? notification.actor.name}</span>
          ) : null}
        </span>
        <span className="mt-1 block truncate text-xs text-paper">
          {notification.message?.preview ??
            String(notification.payload.preview ?? "Системное событие")}
        </span>
      </span>
      <span className="shrink-0 font-mono text-[9px] text-paper-dim">
        {formatTime(notification.createdAt, timezone)}
      </span>
    </button>
  );
}

function NotificationSettings({ timezone }: { timezone: string }) {
  const settingsQuery = trpc.notifications.settings.useQuery();

  if (settingsQuery.isLoading) {
    return (
      <section className="crt-panel p-4 sm:p-5">
        <p className="text-xs text-paper-dim">Загружаем настройки…</p>
      </section>
    );
  }

  if (settingsQuery.error || !settingsQuery.data) {
    return (
      <section className="crt-panel p-4 sm:p-5">
        <ErrorLine>{settingsQuery.error?.message ?? "Не удалось загрузить настройки"}</ErrorLine>
      </section>
    );
  }

  return <NotificationSettingsForm settings={settingsQuery.data} timezone={timezone} />;
}

function NotificationSettingsForm({
  settings,
  timezone,
}: {
  settings: Settings;
  timezone: string;
}) {
  const utils = trpc.useUtils();
  const [level, setLevel] = useState<NotificationSettingsUpdateInput["level"]>(settings.level);
  const [pushEnabled, setPushEnabled] = useState(settings.pushEnabled);
  const [dndEnabled, setDndEnabled] = useState(settings.dndEnabled);
  const [dndStart, setDndStart] = useState(formatMinuteOfDay(settings.dndStartMinute ?? 22 * 60));
  const [dndEnd, setDndEnd] = useState(formatMinuteOfDay(settings.dndEndMinute ?? 8 * 60));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const update = trpc.notifications.updateSettings.useMutation({
    onSuccess: async () => {
      setMessage("Настройки сохранены.");
      await utils.notifications.settings.invalidate();
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const subscribePush = trpc.notifications.subscribePush.useMutation();
  const unsubscribePush = trpc.notifications.unsubscribePush.useMutation();
  const testPush = trpc.notifications.testPush.useMutation({
    onSuccess: (result) => setMessage(`Push отправлен на ${result.sent} устройств.`),
    onError: (mutationError) => setError(mutationError.message),
  });

  const startMinute = parseMinuteOfDay(dndStart);
  const endMinute = parseMinuteOfDay(dndEnd);

  async function enablePush() {
    setError(null);
    setMessage(null);
    setBusy(true);

    try {
      if (!settings.publicKey) {
        throw new Error("Сервер не настроил VAPID-ключ");
      }
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        throw new Error("Браузер не поддерживает Web Push");
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        throw new Error("Разрешение на уведомления не выдано");
      }

      const registration = await ensureServiceWorker();
      await navigator.serviceWorker.ready;

      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(settings.publicKey) as BufferSource,
        }));

      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error("Подписка вернула неполные ключи");
      }

      await subscribePush.mutateAsync({
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        userAgent: navigator.userAgent,
      });
      setPushEnabled(true);
      await update.mutateAsync({ pushEnabled: true });
      await utils.notifications.settings.invalidate();
      setMessage("Push-канал подключён.");
    } catch (pushError) {
      setError(pushError instanceof Error ? pushError.message : "Не удалось включить push");
    } finally {
      setBusy(false);
    }
  }

  async function disablePush() {
    setError(null);
    setMessage(null);
    setBusy(true);

    try {
      const registration = await navigator.serviceWorker?.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await unsubscribePush.mutateAsync({ endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      setPushEnabled(false);
      await update.mutateAsync({ pushEnabled: false });
      await utils.notifications.settings.invalidate();
      setMessage("Push-канал отключён.");
    } catch (pushError) {
      setError(pushError instanceof Error ? pushError.message : "Не удалось отключить push");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="crt-panel flex flex-col gap-3 p-4 sm:p-5">
      <header className="border-b border-olive-700/70 pb-3">
        <h2 className="font-display text-base tracking-wide text-paper">Оповещения</h2>
        <p className="mt-1 text-xs text-paper-dim">
          Тихие часы и push. Все моменты хранятся в UTC, отображаются в {timezone}.
        </p>
      </header>

      {error ? <ErrorLine>{error}</ErrorLine> : null}
      {message ? <OkLine>{message}</OkLine> : null}

      <label className="flex flex-col gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim">
        Уровень по умолчанию
        <select
          className={fieldClass}
          onChange={(event) =>
            setLevel(event.target.value as NotificationSettingsUpdateInput["level"])
          }
          value={level}
        >
          <option value="ALL">Все сообщения</option>
          <option value="MENTIONS">Только упоминания и ответы</option>
          <option value="MUTE">Без уведомлений</option>
        </select>
      </label>

      <label className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-paper-dim">
        Тихие часы
        <input
          checked={dndEnabled}
          className="size-3 accent-[#ffb000]"
          onChange={(event) => setDndEnabled(event.target.checked)}
          type="checkbox"
        />
      </label>

      {dndEnabled ? (
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim">
            С
            <input
              className={fieldClass}
              onChange={(event) => setDndStart(event.target.value)}
              type="time"
              value={dndStart}
            />
          </label>
          <label className="flex flex-col gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim">
            До
            <input
              className={fieldClass}
              onChange={(event) => setDndEnd(event.target.value)}
              type="time"
              value={dndEnd}
            />
          </label>
        </div>
      ) : null}

      <button
        className={buttonClass}
        disabled={update.isPending || (dndEnabled && (startMinute === null || endMinute === null))}
        onClick={() => {
          setMessage(null);
          update.mutate({
            level,
            dndEnabled,
            dndStartMinute: dndEnabled ? startMinute : null,
            dndEndMinute: dndEnabled ? endMinute : null,
          });
        }}
        type="button"
      >
        {update.isPending ? "Сохраняем…" : "Сохранить настройки"}
      </button>

      <div className="border-t border-olive-700/70 pt-3">
        <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim">
          Web Push · подписок: {settings.pushSubscriptions}
        </p>
        {!settings.pushConfigured ? (
          <p className="text-xs text-paper-dim">
            Сервер не настроил VAPID-ключи. Добавьте `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` и
            `VAPID_SUBJECT` в env.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {pushEnabled ? (
              <>
                <button
                  className={ghostButtonClass}
                  disabled={busy || testPush.isPending}
                  onClick={() => {
                    setMessage(null);
                    testPush.mutate();
                  }}
                  type="button"
                >
                  {testPush.isPending ? "Тест…" : "Тестовый push"}
                </button>
                <button
                  className={ghostButtonClass}
                  disabled={busy}
                  onClick={() => void disablePush()}
                  type="button"
                >
                  Отключить push
                </button>
              </>
            ) : (
              <button
                className={buttonClass}
                disabled={busy}
                onClick={() => void enablePush()}
                type="button"
              >
                {busy ? "Подключаем…" : "Включить push"}
              </button>
            )}
          </div>
        )}
        <p className="mt-2 text-[11px] leading-relaxed text-paper-dim">
          На iOS push работает только для PWA, установленной на домашний экран.
        </p>
      </div>
    </section>
  );
}

function RemindersPanel({
  timezone,
  onOpenChat,
}: {
  timezone: string;
  onOpenChat: (chatId: string) => void;
}) {
  const utils = trpc.useUtils();
  const reminders = trpc.reminders.list.useQuery({ limit: 50 });
  const cancel = trpc.reminders.cancel.useMutation({
    onSuccess: async () => {
      await utils.reminders.list.invalidate();
    },
  });

  return (
    <section className="crt-panel flex flex-col gap-3 p-4 sm:p-5">
      <header className="border-b border-olive-700/70 pb-3">
        <h2 className="font-display text-base tracking-wide text-paper">Напоминания</h2>
        <p className="mt-1 text-xs text-paper-dim">
          Создаются из контекстного меню сообщения. Время — {timezone}.
        </p>
      </header>

      {reminders.error ? <ErrorLine>{reminders.error.message}</ErrorLine> : null}
      {cancel.error ? <ErrorLine>{cancel.error.message}</ErrorLine> : null}

      <div className="flex flex-col gap-1.5">
        {reminders.data?.map((reminder) => (
          <ReminderRow
            key={reminder.id}
            onCancel={() => cancel.mutate({ reminderId: reminder.id })}
            onOpen={reminder.chatId ? () => onOpenChat(reminder.chatId!) : undefined}
            reminder={reminder}
            timezone={timezone}
          />
        ))}
        {reminders.data?.length === 0 ? (
          <p className="text-xs text-paper-dim">Активных напоминаний нет.</p>
        ) : null}
      </div>
    </section>
  );
}

function ReminderRow({
  reminder,
  timezone,
  onCancel,
  onOpen,
}: {
  reminder: ReminderItem;
  timezone: string;
  onCancel: () => void;
  onOpen?: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-2 border border-olive-700/50 bg-olive-950/30 px-3 py-2">
      <button className="min-w-0 text-left" onClick={onOpen} type="button">
        <span className="block font-mono text-[9px] uppercase tracking-[0.16em] text-phosphor-dim">
          {formatDateTimeInZone(new Date(reminder.remindAt), timezone)}
        </span>
        <span className="mt-1 block truncate text-xs text-paper">
          {reminder.note ?? reminder.preview ?? reminder.chatName ?? "Напоминание"}
        </span>
      </button>
      <button
        className="font-mono text-[10px] text-rust hover:text-paper"
        onClick={onCancel}
        title="Отменить"
        type="button"
      >
        ✕
      </button>
    </div>
  );
}
