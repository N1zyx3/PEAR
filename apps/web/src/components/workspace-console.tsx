"use client";

import { PERMISSIONS, type Permission } from "@pear/shared";
import type { inferRouterOutputs } from "@trpc/server";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { AdminPanel } from "@/components/admin-panel";
import { AppsPanel } from "@/components/apps-panel";
import { ChannelsPanel } from "@/components/channels-panel";
import { ChatConsole } from "@/components/chat-console";
import { CommandPalette } from "@/components/command-palette";
import { NotificationsPanel } from "@/components/notifications-panel";
import { OnboardingDialog } from "@/components/onboarding-dialog";
import { OutboxProvider, useOutbox } from "@/components/outbox-provider";
import { RealtimeProvider } from "@/components/realtime-provider";
import { SearchPanel } from "@/components/search-panel";
import { TRPCProvider } from "@/components/trpc-provider";
import { Dialog, Kbd, Switch } from "@/components/ui/primitives";
import { authClient } from "@/lib/auth-client";
import { setPreferences, usePreferences } from "@/lib/preferences";
import { trpc } from "@/lib/trpc";
import type { AppRouter } from "@/server/trpc/routers";

type RouterOutputs = inferRouterOutputs<AppRouter>;
type Overview = RouterOutputs["workspace"]["overview"];
type Member = RouterOutputs["members"]["list"][number];
type Role = RouterOutputs["roles"]["list"][number];
type Invite = RouterOutputs["invites"]["list"]["items"][number];
type AuditItem = RouterOutputs["audit"]["list"]["items"][number];
type SessionItem = RouterOutputs["profile"]["sessions"][number];

type SectionId =
  | "chats"
  | "notifications"
  | "search"
  | "overview"
  | "profile"
  | "members"
  | "roles"
  | "invites"
  | "audit"
  | "sessions"
  | "admin"
  | "channels"
  | "apps";

const fieldClass =
  "w-full border border-olive-700 bg-olive-950/70 px-3 py-2 font-mono text-sm text-paper outline-none transition-colors placeholder:text-paper-dim/50 focus:border-phosphor/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor";
const labelClass =
  "flex flex-col gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim";
const buttonClass =
  "border border-phosphor/60 bg-phosphor/10 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-phosphor transition-colors hover:bg-phosphor/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor disabled:cursor-not-allowed disabled:opacity-50";
const ghostButtonClass =
  "border border-olive-700 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-paper-dim transition-colors hover:border-phosphor/60 hover:text-phosphor focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor disabled:cursor-not-allowed disabled:opacity-50";
const dangerButtonClass =
  "border border-rust/60 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-rust transition-colors hover:bg-rust/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rust disabled:cursor-not-allowed disabled:opacity-50";

function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) {
    return "—";
  }

  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function RoleBadge({ role }: { role: { name: string; color: string | null } }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em]"
      style={{
        borderColor: `${role.color ?? "#78a26f"}66`,
        color: role.color ?? "#78a26f",
        backgroundColor: `${role.color ?? "#78a26f"}14`,
      }}
    >
      {role.name}
    </span>
  );
}

function Panel({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="crt-panel flex flex-col gap-4 p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-olive-700/70 pb-3">
        <div>
          <h2 className="font-display text-base tracking-wide text-paper">{title}</h2>
          {description ? (
            <p className="mt-1 text-xs leading-relaxed text-paper-dim">{description}</p>
          ) : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function ErrorLine({ children }: { children: ReactNode }) {
  return (
    <p className="border border-rust/60 bg-rust/10 px-3 py-2 text-xs text-paper" role="alert">
      {children}
    </p>
  );
}

function OkLine({ children }: { children: ReactNode }) {
  return (
    <p className="border border-patina/50 bg-patina/10 px-3 py-2 text-xs text-paper" role="status">
      {children}
    </p>
  );
}

export function WorkspaceConsole() {
  return (
    <TRPCProvider>
      <RealtimeProvider>
        <OutboxProvider>
          <Console />
        </OutboxProvider>
      </RealtimeProvider>
    </TRPCProvider>
  );
}

function Console() {
  const overview = trpc.workspace.overview.useQuery();
  const router = useRouter();
  const [section, setSection] = useState<SectionId>("chats");
  const [openChatId, setOpenChatId] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [focusMessageId, setFocusMessageId] = useState<string | null>(null);
  const { pendingCount } = useOutbox();
  const preferences = usePreferences();
  const notifications = trpc.notifications.unreadCount.useQuery(undefined, {
    refetchInterval: 60_000,
  });

  useEffect(() => {
    // Deep links (`?section=search`, push notification `?chat=…`) are read on
    // the client so the page itself stays a plain server component.
    const timeout = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const linkedSection = params.get("section");
      const linkedChat = params.get("chat");
      const linkedMessage = params.get("message");

      if (
        linkedSection &&
        [
          "chats",
          "notifications",
          "search",
          "overview",
          "profile",
          "members",
          "roles",
          "invites",
          "audit",
          "sessions",
          "admin",
          "channels",
          "apps",
        ].includes(linkedSection)
      ) {
        setSection(linkedSection as SectionId);
      }
      if (linkedChat) {
        setOpenChatId(linkedChat);
        setSection("chats");
      }
      if (linkedMessage) {
        setFocusMessageId(linkedMessage);
      }
    }, 0);

    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) {
      return;
    }

    const onMessage = (event: MessageEvent) => {
      const payload = event.data as { type?: string; url?: string } | null;
      if (payload?.type !== "pear:notification-click" || !payload.url) {
        return;
      }

      const url = new URL(payload.url, window.location.origin);
      const chatId = url.searchParams.get("chat");
      const messageId = url.searchParams.get("message");
      if (chatId) {
        setOpenChatId(chatId);
        setFocusMessageId(messageId);
        setSection("chats");
      }
    };

    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((value) => !value);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function openChat(chatId: string, messageId?: string) {
    setOpenChatId(chatId);
    setFocusMessageId(messageId ?? null);
    setSection("chats");
  }

  function navigate(next: string) {
    setSection(next as SectionId);
    if (next !== "chats") {
      setMoreOpen(false);
    }
  }

  async function signOut() {
    setSigningOut(true);
    await authClient.signOut();
    router.replace("/login");
    router.refresh();
  }

  if (overview.isLoading) {
    return (
      <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-6xl items-center px-5 sm:px-8">
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-phosphor-dim">
          Синхронизация с узлом…
        </p>
      </main>
    );
  }

  if (overview.error || !overview.data) {
    return (
      <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-4 px-6">
        <ErrorLine>
          {overview.error?.message ?? "Не удалось загрузить рабочее пространство"}
        </ErrorLine>
        <button className={ghostButtonClass} onClick={() => void overview.refetch()} type="button">
          Повторить
        </button>
      </main>
    );
  }

  const data = overview.data;
  const granted = new Set<Permission>(data.permissions);
  const tabs: { id: SectionId; label: string; visible: boolean; badge?: number }[] = [
    { id: "chats", label: "Чаты", visible: true },
    {
      id: "notifications",
      label: "Уведомления",
      visible: true,
      badge: notifications.data?.total ?? 0,
    },
    { id: "search", label: "Поиск", visible: true },
    { id: "overview", label: "Сводка", visible: true },
    { id: "profile", label: "Профиль", visible: true },
    { id: "members", label: "Участники", visible: true },
    { id: "roles", label: "Роли", visible: true },
    { id: "invites", label: "Инвайты", visible: granted.has("create_invites") },
    { id: "audit", label: "Аудит", visible: granted.has("view_audit_log") },
    { id: "sessions", label: "Сессии", visible: true },
    { id: "apps", label: "Приложения", visible: true },
    { id: "channels", label: "Каналы", visible: granted.has("manage_channels") },
    { id: "admin", label: "Админка", visible: granted.has("manage_workspace") },
  ];
  const visibleTabs = tabs.filter((tab) => tab.visible);
  const activeTab = tabs.find((tab) => tab.id === section);
  // Four destinations fit a phone thumb row; everything else lives in "Ещё".
  const mobileTabs = visibleTabs.slice(0, 4);

  const paletteSections = visibleTabs.map((tab) => ({ id: tab.id, label: tab.label }));

  return (
    <main
      className="relative z-10 mx-auto flex min-h-dvh w-full max-w-7xl flex-col gap-5 px-4 pb-28 pt-5 sm:px-6 lg:gap-6 lg:px-8 lg:pb-10 lg:pt-8"
      id="main-content"
    >
      <a className="skip-link" href="#workspace-content">
        К содержанию
      </a>

      <OnboardingDialog
        onComplete={() => undefined}
        onOpenNotifications={() => setSection("notifications")}
        user={data.user}
      />

      <CommandPalette
        onNavigate={navigate}
        onOpenChange={setPaletteOpen}
        onOpenChat={openChat}
        onSignOut={() => void signOut()}
        open={paletteOpen}
        sections={paletteSections}
      />

      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-olive-700/70 pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center border border-phosphor/50 bg-olive-900 font-mono text-lg text-phosphor phosphor-glow">
            Г
          </span>
          <div className="min-w-0 leading-tight">
            <p className="truncate font-display text-lg tracking-[0.18em] text-paper">
              {data.workspace.name}
            </p>
            <p className="truncate font-mono text-[10px] uppercase tracking-[0.28em] text-paper-dim">
              {data.user.displayName ?? data.user.name}
              {data.user.username ? ` @${data.user.username}` : ""}
              {data.membership.isOwner ? " · владелец" : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            aria-keyshortcuts="Control+K Meta+K"
            className={`${ghostButtonClass} inline-flex items-center gap-1.5`}
            onClick={() => setPaletteOpen(true)}
            type="button"
          >
            Палитра
            <span aria-hidden="true" className="hidden items-center gap-0.5 sm:inline-flex">
              <Kbd>ctrl</Kbd>
              <Kbd>k</Kbd>
            </span>
          </button>
          <button
            className={ghostButtonClass}
            disabled={signingOut}
            onClick={signOut}
            type="button"
          >
            {signingOut ? "Выходим…" : "Выйти"}
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-5 lg:flex-row lg:items-start lg:gap-6">
        <aside className="hidden shrink-0 lg:sticky lg:top-6 lg:block lg:w-52">
          <p className="mb-2 px-1 font-mono text-[9px] uppercase tracking-[0.24em] text-paper-dim/70">
            Терминал
          </p>
          <nav aria-label="Разделы workspace" className="flex flex-col gap-1">
            {visibleTabs.map((tab) => (
              <button
                aria-current={section === tab.id ? "page" : undefined}
                className={
                  section === tab.id
                    ? "flex items-center justify-between gap-2 border border-phosphor/60 bg-phosphor/10 px-3 py-2 text-left font-mono text-[10px] uppercase tracking-[0.18em] text-phosphor"
                    : "flex items-center justify-between gap-2 border border-transparent px-3 py-2 text-left font-mono text-[10px] uppercase tracking-[0.18em] text-paper-dim transition-colors hover:border-olive-700 hover:text-paper focus-ring"
                }
                key={tab.id}
                onClick={() => setSection(tab.id)}
                type="button"
              >
                <span>{tab.label}</span>
                {tab.badge && tab.badge > 0 ? (
                  <span className="border border-rust/50 bg-rust/15 px-1 font-mono text-[9px] text-rust">
                    {tab.badge > 99 ? "99+" : tab.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
          <div className="mt-4 border border-olive-700/60 bg-olive-950/50 px-2 py-2 font-mono text-[9px] uppercase leading-relaxed tracking-[0.14em] text-paper-dim">
            <p className={pendingCount > 0 ? "text-phosphor-dim" : "text-patina"}>
              {pendingCount > 0 ? `очередь · ${pendingCount}` : "канал синхронен"}
            </p>
            <p className="mt-1 text-paper-dim/70">
              {preferences.motion === "reduced" ? "анимации выкл." : "анимации вкл."}
            </p>
          </div>
        </aside>

        <div className="min-w-0 flex-1" id="workspace-content" tabIndex={-1}>
          <h1 className="sr-only">{activeTab?.label ?? "Рабочее пространство"}</h1>

          {section === "chats" ? (
            <ChatConsole
              currentUser={data.user}
              focusMessageId={focusMessageId}
              granted={granted}
              initialChatId={openChatId}
              key={`${openChatId ?? "default"}:${focusMessageId ?? ""}`}
            />
          ) : null}
          {section === "notifications" ? (
            <NotificationsPanel onOpenChat={openChat} timezone={data.user.timezone} />
          ) : null}
          {section === "search" ? (
            <SearchPanel onOpenChat={openChat} timezone={data.user.timezone} />
          ) : null}
          {section === "overview" ? <OverviewSection data={data} /> : null}
          {section === "profile" ? <ProfileSection user={data.user} /> : null}
          {section === "members" ? (
            <MembersSection currentUserId={data.user.id} granted={granted} />
          ) : null}
          {section === "roles" ? <RolesSection granted={granted} /> : null}
          {section === "invites" ? <InvitesSection /> : null}
          {section === "audit" ? <AuditSection /> : null}
          {section === "sessions" ? <SessionsSection /> : null}
          {section === "apps" ? <AppsPanel /> : null}
          {section === "channels" ? <ChannelsPanel /> : null}
          {section === "admin" ? <AdminPanel /> : null}
        </div>
      </div>

      <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-olive-700/70 pt-4 font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim">
        <span>Гражданское Ретранслирующее Устройство · 2026</span>
        <span className="text-phosphor-dim">v0.8.0 · этап 8 · мини-приложения</span>
      </footer>

      <nav
        aria-label="Мобильная навигация"
        className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-olive-700 bg-void/95 px-1 pt-1 backdrop-blur lg:hidden"
      >
        <div className="mx-auto grid w-full max-w-xl grid-cols-5">
          {mobileTabs.map((tab) => (
            <button
              aria-current={section === tab.id ? "page" : undefined}
              className={
                section === tab.id
                  ? "flex flex-col items-center gap-0.5 px-1 py-2 font-mono text-[9px] uppercase tracking-[0.1em] text-phosphor"
                  : "flex flex-col items-center gap-0.5 px-1 py-2 font-mono text-[9px] uppercase tracking-[0.1em] text-paper-dim focus-ring"
              }
              key={tab.id}
              onClick={() => setSection(tab.id)}
              type="button"
            >
              <span aria-hidden="true" className="text-sm leading-none">
                {tab.id === "chats"
                  ? "▤"
                  : tab.id === "notifications"
                    ? "◉"
                    : tab.id === "search"
                      ? "⌕"
                      : "▦"}
              </span>
              <span>{tab.label}</span>
              {tab.badge && tab.badge > 0 ? (
                <span className="border border-rust/50 bg-rust/15 px-1 text-[8px] text-rust">
                  {tab.badge > 99 ? "99+" : tab.badge}
                </span>
              ) : null}
            </button>
          ))}
          <button
            className="flex flex-col items-center gap-0.5 px-1 py-2 font-mono text-[9px] uppercase tracking-[0.1em] text-paper-dim focus-ring"
            onClick={() => setMoreOpen(true)}
            type="button"
          >
            <span aria-hidden="true" className="text-sm leading-none">
              ⋯
            </span>
            <span>Ещё</span>
          </button>
        </div>
      </nav>

      <Dialog
        description="Остальные разделы пространства."
        onClose={() => setMoreOpen(false)}
        open={moreOpen}
        title="Ещё"
      >
        <nav aria-label="Все разделы" className="flex flex-col gap-1">
          {visibleTabs.map((tab) => (
            <button
              aria-current={section === tab.id ? "page" : undefined}
              className={
                section === tab.id
                  ? "flex items-center justify-between border border-phosphor/60 bg-phosphor/10 px-3 py-2 text-left font-mono text-[11px] uppercase tracking-[0.16em] text-phosphor"
                  : "flex items-center justify-between border border-olive-700/60 px-3 py-2 text-left font-mono text-[11px] uppercase tracking-[0.16em] text-paper-dim hover:border-phosphor/50 hover:text-phosphor"
              }
              key={tab.id}
              onClick={() => navigate(tab.id)}
              type="button"
            >
              {tab.label}
              {tab.badge && tab.badge > 0 ? (
                <span className="border border-rust/50 bg-rust/15 px-1 font-mono text-[9px] text-rust">
                  {tab.badge > 99 ? "99+" : tab.badge}
                </span>
              ) : null}
            </button>
          ))}
        </nav>
      </Dialog>
    </main>
  );
}

function OverviewSection({ data }: { data: Overview }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
      <Panel
        description="Один workspace на инсталляцию. Роли и права хранятся в базе, сервер проверяет их на каждом запросе."
        title="Сводка узла"
      >
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "Участники", value: data.counts.members },
            { label: "Роли", value: data.counts.roles },
            { label: "Активные инвайты", value: data.counts.activeInvites },
          ].map((stat) => (
            <div className="border border-olive-700/70 bg-olive-950/50 px-3 py-3" key={stat.label}>
              <p className="font-display text-2xl text-phosphor">{stat.value}</p>
              <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-paper-dim">
                {stat.label}
              </p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim">
            Ваши роли:
          </span>
          {data.roles.length > 0 ? (
            data.roles.map((role) => <RoleBadge key={role.id} role={role} />)
          ) : (
            <span className="text-xs text-paper-dim">без ролей</span>
          )}
        </div>
      </Panel>

      <Panel
        description="Права текущей учётной записи. Владелец имеет все права без исключения."
        title="Права доступа"
      >
        <div className="flex flex-wrap gap-1.5">
          {PERMISSIONS.map((permission) => {
            const active = data.permissions.includes(permission);
            return (
              <span
                className={
                  active
                    ? "border border-patina/50 bg-patina/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.12em] text-patina"
                    : "border border-olive-700/60 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.12em] text-paper-dim/50 line-through"
                }
                key={permission}
              >
                {permission}
              </span>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}

function ProfileSection({ user }: { user: Overview["user"] }) {
  const utils = trpc.useUtils();
  const preferences = usePreferences();
  const [displayName, setDisplayName] = useState(user.displayName ?? user.name);
  const [bio, setBio] = useState(user.bio ?? "");
  const [image, setImage] = useState(user.image ?? "");
  const [timezone, setTimezone] = useState(user.timezone);
  const [locale, setLocale] = useState(user.locale === "en" ? "en" : "ru");
  const [saved, setSaved] = useState(false);
  const mutation = trpc.profile.update.useMutation({
    onSuccess: async () => {
      setSaved(true);
      await utils.workspace.overview.invalidate();
    },
  });

  return (
    <Panel
      description="Дата и время в интерфейсе будут отображаться в выбранной IANA-зоне; в базе всё хранится в UTC."
      title="Профиль"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}>
          Отображаемое имя
          <input
            className={fieldClass}
            maxLength={64}
            onChange={(event) => setDisplayName(event.target.value)}
            value={displayName}
          />
        </label>
        <label className={labelClass}>
          Ссылка на аватар
          <input
            className={fieldClass}
            onChange={(event) => setImage(event.target.value)}
            placeholder="https://…"
            value={image}
          />
        </label>
        <label className={labelClass}>
          Часовая зона
          <input
            className={fieldClass}
            onChange={(event) => setTimezone(event.target.value)}
            value={timezone}
          />
        </label>
        <label className={labelClass}>
          Язык
          <select
            className={fieldClass}
            onChange={(event) => setLocale(event.target.value)}
            value={locale}
          >
            <option value="ru">Русский</option>
            <option value="en">English</option>
          </select>
        </label>
      </div>

      <label className={labelClass}>
        О себе
        <textarea
          className={`${fieldClass} min-h-20 resize-y`}
          maxLength={500}
          onChange={(event) => setBio(event.target.value)}
          value={bio}
        />
      </label>

      <div className="flex flex-wrap items-center gap-3 border-t border-olive-700/70 pt-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper-dim">
        <span>@{user.username ?? "—"}</span>
        <span>{user.email ?? "email не задан"}</span>
        <span>с {formatDateTime(user.createdAt)}</span>
      </div>

      {saved ? <OkLine>Профиль сохранён.</OkLine> : null}
      {mutation.error ? <ErrorLine>{mutation.error.message}</ErrorLine> : null}

      <div className="flex flex-col gap-3 border border-olive-700/60 bg-olive-950/40 px-3 py-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim">
          Оформление и доступность · только это устройство
        </p>
        <Switch
          checked={preferences.sound}
          description="Короткие синтезированные сигналы отправки, получения и упоминаний."
          label="Звуки интерфейса"
          onChange={(checked) => setPreferences({ sound: checked })}
        />
        <Switch
          checked={preferences.motion === "reduced"}
          description="Отключает переходы и анимации, включая эффект появления сообщений."
          label="Меньше анимации"
          onChange={(checked) => setPreferences({ motion: checked ? "reduced" : "full" })}
        />
        <Switch
          checked={preferences.scanlines}
          description="Декоративная CRT-развёртка поверх фона."
          label="CRT-развёртка"
          onChange={(checked) => setPreferences({ scanlines: checked })}
        />
      </div>

      <div>
        <button
          className={buttonClass}
          disabled={mutation.isPending}
          onClick={() => {
            setSaved(false);
            mutation.mutate({
              displayName,
              bio: bio.trim() ? bio.trim() : null,
              image: image.trim() ? image.trim() : null,
              timezone,
              locale: locale === "en" ? "en" : "ru",
            });
          }}
          type="button"
        >
          {mutation.isPending ? "Сохраняем…" : "Сохранить профиль"}
        </button>
      </div>
    </Panel>
  );
}

function MembersSection({
  currentUserId,
  granted,
}: {
  currentUserId: string;
  granted: Set<Permission>;
}) {
  const utils = trpc.useUtils();
  const members = trpc.members.list.useQuery();
  const roles = trpc.roles.list.useQuery();
  const remove = trpc.workspace.removeMember.useMutation({
    onSuccess: async () => {
      await utils.members.list.invalidate();
      await utils.workspace.overview.invalidate();
    },
  });
  const canManageRoles = granted.has("manage_roles");
  const canKick = granted.has("kick_members");
  const canBan = granted.has("ban_members");

  return (
    <Panel
      description="Иерархия ролей: нельзя менять участника с равной или высшей ролью. Владелец неприкосновенен. Бан отзывает все сессии и отключает realtime."
      title="Участники"
    >
      {members.error ? <ErrorLine>{members.error.message}</ErrorLine> : null}
      {remove.error ? <ErrorLine>{remove.error.message}</ErrorLine> : null}

      <div className="flex flex-col gap-2">
        {members.data?.map((member) => (
          <MemberRow
            canBan={canBan}
            canKick={canKick}
            canManageRoles={canManageRoles}
            currentUserId={currentUserId}
            key={`${member.id}:${member.roles.map((role) => role.id).join(",")}`}
            member={member}
            onRemove={() => remove.mutate({ membershipId: member.id })}
            roles={roles.data ?? []}
          />
        ))}
        {members.data?.length === 0 ? (
          <p className="text-xs text-paper-dim">Участников нет.</p>
        ) : null}
      </div>
    </Panel>
  );
}

function MemberRow({
  member,
  roles,
  canManageRoles,
  canKick,
  canBan,
  currentUserId,
  onRemove,
}: {
  member: Member;
  roles: Role[];
  canManageRoles: boolean;
  canKick: boolean;
  canBan: boolean;
  currentUserId: string;
  onRemove: () => void;
}) {
  const utils = trpc.useUtils();
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>(member.roles.map((role) => role.id));
  const setRoles = trpc.members.setRoles.useMutation({
    onSuccess: async () => {
      setEditing(false);
      await utils.members.list.invalidate();
    },
  });
  const ban = trpc.members.ban.useMutation({
    onSuccess: async () => {
      await utils.members.list.invalidate();
      await utils.workspace.overview.invalidate();
    },
  });
  const unban = trpc.members.unban.useMutation({
    onSuccess: async () => {
      await utils.members.list.invalidate();
      await utils.workspace.overview.invalidate();
    },
  });
  const assignable = roles.filter((role) => !role.isProtected);
  const banned = Boolean(member.user.bannedAt);

  return (
    <article
      className={
        banned
          ? "border border-rust/50 bg-rust/5 px-3 py-3"
          : "border border-olive-700/70 bg-olive-950/40 px-3 py-3"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-8 shrink-0 place-items-center border border-olive-700 bg-olive-900 font-mono text-xs text-phosphor">
            {(member.user.displayName ?? member.user.name).slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm text-paper">
              {member.user.displayName ?? member.user.name}
              {member.isOwner ? (
                <span className="ml-2 font-mono text-[9px] uppercase tracking-[0.16em] text-phosphor-dim">
                  владелец
                </span>
              ) : null}
              {banned ? (
                <span className="ml-2 font-mono text-[9px] uppercase tracking-[0.16em] text-rust">
                  забанен
                </span>
              ) : null}
            </p>
            <p className="truncate font-mono text-[10px] text-paper-dim">
              @{member.user.username ?? "—"}
              {member.user.timezone ? ` · ${member.user.timezone}` : ""}
              {member.user.lastSeenAt ? ` · был ${formatDateTime(member.user.lastSeenAt)}` : ""}
            </p>
            {banned && member.user.banReason ? (
              <p className="mt-1 font-mono text-[10px] text-rust">
                причина: {member.user.banReason}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {member.roles.length > 0 ? (
            member.roles.map((role) => <RoleBadge key={role.id} role={role} />)
          ) : (
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-paper-dim">
              без роли
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {canManageRoles && !member.isOwner && member.userId !== currentUserId ? (
            <button
              className={ghostButtonClass}
              onClick={() => setEditing((value) => !value)}
              type="button"
            >
              {editing ? "Свернуть" : "Роли"}
            </button>
          ) : null}
          {canKick && !member.isOwner && !banned && member.userId !== currentUserId ? (
            <button
              className={dangerButtonClass}
              onClick={() => {
                if (window.confirm(`Исключить @${member.user.username ?? member.userId}?`)) {
                  onRemove();
                }
              }}
              type="button"
            >
              Исключить
            </button>
          ) : null}
          {canBan && !member.isOwner && member.userId !== currentUserId ? (
            banned ? (
              <button
                className={ghostButtonClass}
                disabled={unban.isPending}
                onClick={() => unban.mutate({ membershipId: member.id })}
                type="button"
              >
                {unban.isPending ? "Разбаниваем…" : "Разбанить"}
              </button>
            ) : (
              <button
                className={dangerButtonClass}
                disabled={ban.isPending}
                onClick={() => {
                  const reason = window.prompt(
                    `Забанить @${member.user.username ?? member.userId}? Причина (необязательно):`,
                    "",
                  );
                  if (reason === null) {
                    return;
                  }
                  ban.mutate({ membershipId: member.id, reason: reason.trim() || null });
                }}
                type="button"
              >
                {ban.isPending ? "Баним…" : "Забанить"}
              </button>
            )
          ) : null}
        </div>
      </div>

      {ban.error ? <ErrorLine>{ban.error.message}</ErrorLine> : null}
      {unban.error ? <ErrorLine>{unban.error.message}</ErrorLine> : null}

      {editing ? (
        <div className="mt-3 flex flex-col gap-3 border-t border-olive-700/70 pt-3">
          <div className="flex flex-wrap gap-2">
            {assignable.map((role) => {
              const checked = selected.includes(role.id);
              return (
                <label
                  className={
                    checked
                      ? "flex cursor-pointer items-center gap-2 border border-phosphor/50 bg-phosphor/10 px-2 py-1 font-mono text-[10px] text-phosphor"
                      : "flex cursor-pointer items-center gap-2 border border-olive-700 px-2 py-1 font-mono text-[10px] text-paper-dim"
                  }
                  key={role.id}
                >
                  <input
                    checked={checked}
                    className="size-3 accent-[#ffb000]"
                    onChange={(event) =>
                      setSelected((current) =>
                        event.target.checked
                          ? [...current, role.id]
                          : current.filter((id) => id !== role.id),
                      )
                    }
                    type="checkbox"
                  />
                  {role.name}
                </label>
              );
            })}
          </div>
          {setRoles.error ? <ErrorLine>{setRoles.error.message}</ErrorLine> : null}
          <div>
            <button
              className={buttonClass}
              disabled={setRoles.isPending}
              onClick={() => setRoles.mutate({ membershipId: member.id, roleIds: selected })}
              type="button"
            >
              {setRoles.isPending ? "Сохраняем…" : "Сохранить роли"}
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}

function RolesSection({ granted }: { granted: Set<Permission> }) {
  const utils = trpc.useUtils();
  const roles = trpc.roles.list.useQuery();
  const canManage = granted.has("manage_roles");
  const [editing, setEditing] = useState<Role | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState("#78a26f");
  const [position, setPosition] = useState(0);
  const [isMentionable, setIsMentionable] = useState(true);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  function resetForm(role?: Role) {
    setEditing(role ?? null);
    setName(role?.name ?? "");
    setColor(role?.color ?? "#78a26f");
    setPosition(role?.position ?? 0);
    setIsMentionable(role?.isMentionable ?? true);
    setPermissions(
      (role?.permissions ?? []).filter((value): value is Permission =>
        PERMISSIONS.includes(value as Permission),
      ),
    );
    setMessage(null);
  }

  const create = trpc.roles.create.useMutation({
    onSuccess: async () => {
      setMessage("Роль создана.");
      resetForm();
      await utils.roles.list.invalidate();
      await utils.workspace.overview.invalidate();
    },
  });
  const update = trpc.roles.update.useMutation({
    onSuccess: async () => {
      setMessage("Роль обновлена.");
      await utils.roles.list.invalidate();
      await utils.workspace.overview.invalidate();
    },
  });
  const remove = trpc.roles.delete.useMutation({
    onSuccess: async () => {
      setMessage("Роль удалена.");
      resetForm();
      await utils.roles.list.invalidate();
      await utils.workspace.overview.invalidate();
    },
  });

  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error ?? remove.error;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
      <Panel
        action={
          canManage ? (
            <button className={ghostButtonClass} onClick={() => resetForm()} type="button">
              Новая роль
            </button>
          ) : null
        }
        description="Позиция задаёт иерархию: управлять можно только ролями строго ниже своей. Права выдаются из доступного набора."
        title="Роли пространства"
      >
        <div className="flex flex-col gap-2">
          {roles.data?.map((role) => (
            <button
              className="flex flex-wrap items-center justify-between gap-2 border border-olive-700/70 bg-olive-950/40 px-3 py-2 text-left transition-colors hover:border-phosphor/50"
              key={role.id}
              onClick={() => resetForm(role)}
              type="button"
            >
              <span className="flex items-center gap-2">
                <RoleBadge role={role} />
                {role.isDefault ? (
                  <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-paper-dim">
                    по умолчанию
                  </span>
                ) : null}
                {role.isProtected ? (
                  <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-phosphor-dim">
                    системная
                  </span>
                ) : null}
              </span>
              <span className="font-mono text-[10px] text-paper-dim">
                pos {role.position} · {role.memberCount} чел. · {role.permissions.length} прав
              </span>
            </button>
          ))}
        </div>
      </Panel>

      <Panel
        description={
          canManage
            ? "Выберите роль слева для редактирования или создайте новую."
            : "Редактирование доступно участникам с правом manage_roles."
        }
        title={editing ? `Редактирование · ${editing.name}` : "Редактор роли"}
      >
        {canManage ? (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_90px_110px]">
              <label className={labelClass}>
                Название
                <input
                  className={fieldClass}
                  maxLength={40}
                  onChange={(event) => setName(event.target.value)}
                  value={name}
                />
              </label>
              <label className={labelClass}>
                Позиция
                <input
                  className={fieldClass}
                  max={999}
                  min={0}
                  onChange={(event) => setPosition(Number(event.target.value))}
                  type="number"
                  value={position}
                />
              </label>
              <label className={labelClass}>
                Цвет
                <input
                  className={`${fieldClass} h-[38px] p-1`}
                  onChange={(event) => setColor(event.target.value)}
                  type="color"
                  value={color}
                />
              </label>
            </div>

            <label className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-paper-dim">
              <input
                checked={isMentionable}
                className="size-3 accent-[#ffb000]"
                onChange={(event) => setIsMentionable(event.target.checked)}
                type="checkbox"
              />
              Упоминаемая роль (@role)
            </label>

            <div className="flex flex-wrap gap-1.5">
              {PERMISSIONS.map((permission) => {
                const checked = permissions.includes(permission);
                return (
                  <label
                    className={
                      checked
                        ? "flex cursor-pointer items-center gap-2 border border-phosphor/50 bg-phosphor/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.1em] text-phosphor"
                        : "flex cursor-pointer items-center gap-2 border border-olive-700 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.1em] text-paper-dim"
                    }
                    key={permission}
                  >
                    <input
                      checked={checked}
                      className="size-3 accent-[#ffb000]"
                      onChange={(event) =>
                        setPermissions((current) =>
                          event.target.checked
                            ? [...current, permission]
                            : current.filter((value) => value !== permission),
                        )
                      }
                      type="checkbox"
                    />
                    {permission}
                  </label>
                );
              })}
            </div>

            {message ? <OkLine>{message}</OkLine> : null}
            {error ? <ErrorLine>{error.message}</ErrorLine> : null}

            <div className="flex flex-wrap gap-2 border-t border-olive-700/70 pt-3">
              <button
                className={buttonClass}
                disabled={pending || name.trim().length === 0}
                onClick={() => {
                  setMessage(null);
                  if (editing) {
                    update.mutate({
                      roleId: editing.id,
                      name,
                      color,
                      position,
                      permissions,
                      isMentionable,
                    });
                  } else {
                    create.mutate({ name, color, position, permissions, isMentionable });
                  }
                }}
                type="button"
              >
                {pending ? "Сохраняем…" : editing ? "Сохранить роль" : "Создать роль"}
              </button>
              {editing && !editing.isProtected && !editing.isDefault ? (
                <button
                  className={dangerButtonClass}
                  disabled={remove.isPending}
                  onClick={() => {
                    if (window.confirm(`Удалить роль «${editing.name}»?`)) {
                      remove.mutate({ roleId: editing.id });
                    }
                  }}
                  type="button"
                >
                  Удалить
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="text-xs text-paper-dim">Недостаточно прав для редактирования ролей.</p>
        )}
      </Panel>
    </div>
  );
}

function InvitesSection() {
  const utils = trpc.useUtils();
  const invites = trpc.invites.list.useQuery({ limit: 100 });
  const roles = trpc.roles.list.useQuery();
  const [roleId, setRoleId] = useState<string>("");
  const [maxUses, setMaxUses] = useState(1);
  const [expiresInHours, setExpiresInHours] = useState<string>("");
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const create = trpc.invites.create.useMutation({
    onSuccess: async () => {
      setMessage("Инвайт создан.");
      await utils.invites.list.invalidate();
      await utils.workspace.overview.invalidate();
    },
  });
  const revoke = trpc.invites.revoke.useMutation({
    onSuccess: async () => {
      await utils.invites.list.invalidate();
      await utils.workspace.overview.invalidate();
    },
  });

  async function copyLink(invite: Invite) {
    const link = `${window.location.origin}/join/${invite.code}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(invite.id);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      window.prompt("Скопируйте ссылку", link);
    }
  }

  const error = create.error ?? revoke.error;

  return (
    <div className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
      <Panel
        description="Ссылка ведёт на страницу регистрации. Код одноразовый по умолчанию; лимит и срок можно увеличить."
        title="Новый инвайт"
      >
        <div className="flex flex-col gap-3">
          <label className={labelClass}>
            Роль при входе
            <select
              className={fieldClass}
              onChange={(event) => setRoleId(event.target.value)}
              value={roleId}
            >
              <option value="">Роль по умолчанию</option>
              {roles.data
                ?.filter((role) => !role.isProtected)
                .map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              Использований
              <input
                className={fieldClass}
                max={100}
                min={1}
                onChange={(event) => setMaxUses(Math.max(1, Number(event.target.value)))}
                type="number"
                value={maxUses}
              />
            </label>
            <label className={labelClass}>
              Срок, часов
              <input
                className={fieldClass}
                min={1}
                onChange={(event) => setExpiresInHours(event.target.value)}
                placeholder="бессрочно"
                type="number"
                value={expiresInHours}
              />
            </label>
          </div>
          {message ? <OkLine>{message}</OkLine> : null}
          {error ? <ErrorLine>{error.message}</ErrorLine> : null}
          <button
            className={buttonClass}
            disabled={create.isPending}
            onClick={() => {
              setMessage(null);
              create.mutate({
                ...(roleId ? { roleId } : {}),
                maxUses,
                expiresInHours: expiresInHours ? Number(expiresInHours) : null,
              });
            }}
            type="button"
          >
            {create.isPending ? "Генерируем…" : "Создать инвайт"}
          </button>
        </div>
      </Panel>

      <Panel description="Действующие и отозванные инвайты." title="Журнал инвайтов">
        <div className="flex flex-col gap-2">
          {invites.data?.items.map((invite) => (
            <article
              className="flex flex-col gap-2 border border-olive-700/70 bg-olive-950/40 px-3 py-2"
              key={invite.id}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <code className="font-mono text-sm tracking-[0.16em] text-phosphor">
                  {invite.code}
                </code>
                <span
                  className={
                    invite.valid
                      ? "font-mono text-[9px] uppercase tracking-[0.14em] text-patina"
                      : "font-mono text-[9px] uppercase tracking-[0.14em] text-rust"
                  }
                >
                  {invite.valid ? "активен" : (invite.reason ?? "недействителен")}
                </span>
              </div>
              <p className="font-mono text-[10px] text-paper-dim">
                {invite.role?.name ?? "роль по умолчанию"} · {invite.uses}/{invite.maxUses} исп. ·{" "}
                {invite.expiresAt ? `до ${formatDateTime(invite.expiresAt)}` : "бессрочно"} ·{" "}
                {invite.createdBy.displayName ?? invite.createdBy.username ?? "—"}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  className={ghostButtonClass}
                  onClick={() => void copyLink(invite)}
                  type="button"
                >
                  {copied === invite.id ? "Скопировано" : "Копировать ссылку"}
                </button>
                {invite.valid ? (
                  <button
                    className={dangerButtonClass}
                    disabled={revoke.isPending}
                    onClick={() => revoke.mutate({ inviteId: invite.id })}
                    type="button"
                  >
                    Отозвать
                  </button>
                ) : null}
              </div>
            </article>
          ))}
          {invites.data?.items.length === 0 ? (
            <p className="text-xs text-paper-dim">Инвайтов пока нет.</p>
          ) : null}
        </div>
      </Panel>
    </div>
  );
}

function AuditSection() {
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const audit = trpc.audit.list.useQuery({ limit: 50, cursor });
  const [pages, setPages] = useState<AuditItem[]>([]);
  const items = [...pages, ...(audit.data?.items ?? [])];

  return (
    <Panel
      description="Действия администраторов и события входа. Каждая запись привязана к актору и IP."
      title="Аудит"
    >
      {audit.error ? <ErrorLine>{audit.error.message}</ErrorLine> : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-left">
          <thead>
            <tr className="border-b border-olive-700/70 font-mono text-[9px] uppercase tracking-[0.16em] text-paper-dim">
              <th className="px-2 py-2">Время</th>
              <th className="px-2 py-2">Действие</th>
              <th className="px-2 py-2">Актор</th>
              <th className="px-2 py-2">Цель</th>
              <th className="px-2 py-2">Детали</th>
            </tr>
          </thead>
          <tbody>
            {items.map((entry) => (
              <tr className="border-b border-olive-700/40 align-top" key={entry.id}>
                <td className="px-2 py-2 font-mono text-[10px] text-paper-dim">
                  {formatDateTime(entry.createdAt)}
                </td>
                <td className="px-2 py-2 font-mono text-[10px] text-phosphor">{entry.action}</td>
                <td className="px-2 py-2 text-xs text-paper">
                  {entry.actor?.displayName ?? entry.actor?.username ?? "система"}
                </td>
                <td className="px-2 py-2 font-mono text-[10px] text-paper-dim">
                  {entry.targetType ?? "—"}
                </td>
                <td className="max-w-72 truncate px-2 py-2 font-mono text-[10px] text-paper-dim">
                  {JSON.stringify(entry.metadata)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {items.length === 0 ? <p className="text-xs text-paper-dim">Записей нет.</p> : null}
      {audit.data?.nextCursor ? (
        <button
          className={ghostButtonClass}
          onClick={() => {
            setPages(items);
            setCursor(audit.data?.nextCursor ?? undefined);
          }}
          type="button"
        >
          Загрузить ещё
        </button>
      ) : null}
    </Panel>
  );
}

function SessionsSection() {
  const utils = trpc.useUtils();
  const router = useRouter();
  const sessions = trpc.profile.sessions.useQuery();
  const revoke = trpc.profile.revokeSession.useMutation({
    onSuccess: async (data) => {
      await utils.profile.sessions.invalidate();
      if (data.current) {
        await authClient.signOut();
        router.replace("/login");
        router.refresh();
      }
    },
  });

  return (
    <Panel
      description="Активные сессии Better Auth. Отзыв текущей сессии завершает вход в этом браузере."
      title="Сессии"
    >
      {sessions.error ? <ErrorLine>{sessions.error.message}</ErrorLine> : null}
      {revoke.error ? <ErrorLine>{revoke.error.message}</ErrorLine> : null}
      <div className="flex flex-col gap-2">
        {sessions.data?.map((session) => (
          <SessionRow
            key={session.id}
            onRevoke={() => revoke.mutate({ sessionId: session.id })}
            pending={revoke.isPending}
            session={session}
          />
        ))}
      </div>
    </Panel>
  );
}

function SessionRow({
  session,
  onRevoke,
  pending,
}: {
  session: SessionItem;
  onRevoke: () => void;
  pending: boolean;
}) {
  return (
    <article className="flex flex-wrap items-center justify-between gap-3 border border-olive-700/70 bg-olive-950/40 px-3 py-2">
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-paper-dim">
          {session.current ? "это устройство" : "другое устройство"} ·{" "}
          {session.ipAddress ?? "ip н/д"}
        </p>
        <p className="mt-1 max-w-md truncate font-mono text-[10px] text-paper-dim/80">
          {session.userAgent ?? "user-agent н/д"}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <span className="font-mono text-[10px] text-paper-dim">
          {formatDateTime(session.createdAt)}
        </span>
        <button className={dangerButtonClass} disabled={pending} onClick={onRevoke} type="button">
          Отозвать
        </button>
      </div>
    </article>
  );
}
