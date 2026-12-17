"use client";

import {
  MINI_APP_CHANNEL,
  MINI_APP_SCOPE_DETAILS,
  parseMiniAppRequest,
  type MiniAppInitMessage,
  type MiniAppResponse,
  type MiniAppScope,
} from "@pear/shared";
import type { inferRouterOutputs } from "@trpc/server";
import { useEffect, useRef, useState } from "react";

import { Alert, Badge, Button, Panel, Spinner } from "@/components/ui/primitives";
import { trpc } from "@/lib/trpc";
import type { AppRouter } from "@/server/trpc/routers";

type RouterOutputs = inferRouterOutputs<AppRouter>;
type InstalledApp = RouterOutputs["apps"]["list"]["installed"][number];
type AvailableApp = RouterOutputs["apps"]["list"]["available"][number];

interface ActiveApp {
  slug: string;
  name: string;
  icon: string;
  html: string;
  scopes: MiniAppScope[];
  user: { id: string; displayName: string; username: string | null; timezone: string };
  locale: "ru" | "en";
}

export function AppsPanel() {
  const utils = trpc.useUtils();
  const registry = trpc.apps.list.useQuery();
  const [active, setActive] = useState<ActiveApp | null>(null);
  const [launching, setLaunching] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<AvailableApp | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const call = trpc.apps.invoke.useMutation();
  const callRef = useRef(call.mutateAsync);
  useEffect(() => {
    callRef.current = call.mutateAsync;
  }, [call.mutateAsync]);

  const install = trpc.apps.install.useMutation({
    onSuccess: async (result) => {
      setMessage(`«${result.slug}» установлено с правами: ${result.scopes.join(", ") || "—"}`);
      setConfirming(null);
      await utils.apps.list.invalidate();
    },
  });
  const uninstall = trpc.apps.uninstall.useMutation({
    onSuccess: async () => {
      setMessage("Приложение удалено вместе с его хранилищем.");
      await utils.apps.list.invalidate();
    },
  });
  const toggle = trpc.apps.setEnabled.useMutation({
    onSuccess: async (result) => {
      setMessage(result.enabled ? "Приложение включено." : "Приложение отключено.");
      await utils.apps.list.invalidate();
    },
  });

  async function openApp(app: InstalledApp) {
    setError(null);
    setLaunching(app.slug);

    try {
      const payload = await utils.apps.launch.fetch({ slug: app.slug });
      setActive({
        slug: payload.app.slug,
        name: payload.app.name,
        icon: payload.app.icon,
        html: payload.html,
        scopes: payload.scopes,
        user: payload.user,
        locale: payload.locale,
      });
    } catch (launchError) {
      setError(
        launchError instanceof Error ? launchError.message : "Не удалось запустить приложение",
      );
    } finally {
      setLaunching(null);
    }
  }

  useEffect(() => {
    if (!active) {
      return;
    }

    const appSlug = active.slug;

    function onMessage(event: MessageEvent) {
      const frame = iframeRef.current;
      if (!frame || event.source !== frame.contentWindow) {
        return;
      }

      const target = frame.contentWindow;
      const request = parseMiniAppRequest(event.data);
      if (!request) {
        return;
      }

      function respond(response: MiniAppResponse) {
        target?.postMessage(response, "*");
      }

      void callRef
        .current({ slug: appSlug, method: request.method, params: request.params })
        .then((result) => {
          respond({
            channel: MINI_APP_CHANNEL,
            kind: "response",
            id: request.id,
            ok: true,
            result,
          });
        })
        .catch((requestError: unknown) => {
          respond({
            channel: MINI_APP_CHANNEL,
            kind: "response",
            id: request.id,
            ok: false,
            error: {
              message:
                requestError instanceof Error ? requestError.message : "Хост отклонил запрос",
            },
          });
        });
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setActive(null);
      }
    }

    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [active]);

  function sendInit() {
    const frame = iframeRef.current;

    if (!frame || !active) {
      return;
    }

    const init: MiniAppInitMessage = {
      channel: MINI_APP_CHANNEL,
      kind: "init",
      app: {
        slug: active.slug,
        name: active.name,
        icon: active.icon,
        scopes: active.scopes,
      },
      user: active.user,
      locale: active.locale,
    };

    frame.contentWindow?.postMessage(init, "*");
  }

  const canManage = registry.data?.canManage ?? false;

  return (
    <div className="flex flex-col gap-4">
      <Panel
        description="Мини-приложения работают в песочнице iframe: без cookie, сети и доступа к терминалу. Каждый вызов данных проходит через сервер и права вашей учётной записи."
        title="Реестр приложений"
      >
        {registry.isLoading ? <Spinner label="Читаем реестр…" /> : null}
        {registry.error ? <Alert>{registry.error.message}</Alert> : null}
        {message ? <Alert tone="ok">{message}</Alert> : null}
        {error ? <Alert>{error}</Alert> : null}
        {install.error ? <Alert>{install.error.message}</Alert> : null}
        {uninstall.error ? <Alert>{uninstall.error.message}</Alert> : null}
        {toggle.error ? <Alert>{toggle.error.message}</Alert> : null}

        {registry.data && registry.data.installed.length === 0 ? (
          <p className="text-xs text-paper-dim">
            Пока ничего не установлено. Выберите приложение из каталога ниже.
          </p>
        ) : null}

        <div className="grid gap-3 lg:grid-cols-2">
          {registry.data?.installed.map((app) => (
            <article
              className="flex flex-col gap-2 border border-olive-700/70 bg-olive-950/40 px-3 py-3"
              key={app.id}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span aria-hidden="true" className="text-base text-phosphor">
                  {app.icon ?? "▣"}
                </span>
                <h3 className="font-display text-sm tracking-wide text-paper">{app.name}</h3>
                <Badge tone={app.enabled ? "ok" : "muted"}>
                  {app.enabled ? "активно" : "выключено"}
                </Badge>
                <span className="ml-auto font-mono text-[9px] text-paper-dim">v{app.version}</span>
              </div>
              <p className="text-xs leading-relaxed text-paper-dim">{app.description}</p>
              <ScopeList scopes={app.scopes} />
              <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-paper-dim/70">
                установил {app.installedBy?.displayName ?? "—"} ·{" "}
                {new Date(app.installedAt).toLocaleDateString("ru-RU")}
              </p>
              <div className="flex flex-wrap gap-2 border-t border-olive-700/60 pt-2">
                <Button
                  disabled={!app.enabled || launching === app.slug}
                  onClick={() => void openApp(app)}
                  variant="primary"
                >
                  {launching === app.slug ? "Запуск…" : "Открыть"}
                </Button>
                {canManage ? (
                  <>
                    <Button
                      disabled={toggle.isPending}
                      onClick={() => toggle.mutate({ slug: app.slug, enabled: !app.enabled })}
                      size="sm"
                    >
                      {app.enabled ? "Выключить" : "Включить"}
                    </Button>
                    <Button
                      disabled={uninstall.isPending}
                      onClick={() => {
                        if (window.confirm(`Удалить «${app.name}» и его данные?`)) {
                          setMessage(null);
                          uninstall.mutate({ slug: app.slug });
                        }
                      }}
                      size="sm"
                      variant="danger"
                    >
                      Удалить
                    </Button>
                  </>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      </Panel>

      <Panel
        description={
          canManage
            ? "Установка выдаёт приложению перечисленные права. Права можно отозвать, удалив приложение."
            : "Устанавливать и удалять приложения может участник с правом manage_apps."
        }
        title="Каталог"
      >
        <div className="grid gap-3 lg:grid-cols-2">
          {registry.data?.available.map((app) => (
            <article
              className="flex flex-col gap-2 border border-olive-700/70 bg-olive-950/40 px-3 py-3"
              key={app.slug}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span aria-hidden="true" className="text-base text-phosphor">
                  {app.icon ?? "▣"}
                </span>
                <h3 className="font-display text-sm tracking-wide text-paper">{app.name}</h3>
                <span className="ml-auto font-mono text-[9px] text-paper-dim">
                  {app.author} · v{app.version}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-paper-dim">{app.description}</p>
              <ScopeList scopes={app.scopes} />
              {canManage ? (
                <div className="border-t border-olive-700/60 pt-2">
                  <Button
                    onClick={() => {
                      setMessage(null);
                      setConfirming(confirming?.slug === app.slug ? null : app);
                    }}
                    size="sm"
                    variant="primary"
                  >
                    {confirming?.slug === app.slug ? "Свернуть" : "Установить"}
                  </Button>
                  {confirming?.slug === app.slug ? (
                    <div className="mt-3 flex flex-col gap-2 border border-phosphor/40 bg-phosphor/5 px-3 py-3">
                      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-phosphor">
                        Приложение запросит доступ
                      </p>
                      <ul className="flex flex-col gap-1.5">
                        {app.scopes.map((scope) => (
                          <li className="text-xs text-paper-dim" key={scope}>
                            <span className="text-paper">
                              {MINI_APP_SCOPE_DETAILS[scope].label}
                            </span>{" "}
                            — {MINI_APP_SCOPE_DETAILS[scope].description}
                          </li>
                        ))}
                      </ul>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          disabled={install.isPending}
                          onClick={() => install.mutate({ slug: app.slug, scopes: app.scopes })}
                          variant="primary"
                        >
                          {install.isPending ? "Устанавливаем…" : "Установить и разрешить"}
                        </Button>
                        <Button onClick={() => setConfirming(null)} size="sm">
                          Отмена
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </article>
          ))}
          {registry.data?.available.length === 0 ? (
            <p className="text-xs text-paper-dim">Весь каталог уже установлен.</p>
          ) : null}
        </div>
      </Panel>

      {active ? (
        <div
          aria-label={`Приложение ${active.name}`}
          aria-modal="true"
          className="fixed inset-0 z-50 flex flex-col bg-void"
          role="dialog"
        >
          <header className="flex flex-wrap items-center gap-3 border-b border-olive-700 px-4 py-3">
            <span aria-hidden="true" className="text-lg text-phosphor">
              {active.icon}
            </span>
            <h2 className="font-display text-base tracking-wide text-paper">{active.name}</h2>
            <span className="hidden font-mono text-[9px] uppercase tracking-[0.14em] text-paper-dim sm:inline">
              sandbox · {active.scopes.join(" · ") || "без прав"}
            </span>
            <Button className="ml-auto" onClick={() => setActive(null)} size="sm">
              Закрыть · Esc
            </Button>
          </header>
          <iframe
            className="min-h-0 w-full flex-1 border-0 bg-[#0c100b]"
            onLoad={sendInit}
            ref={iframeRef}
            referrerPolicy="no-referrer"
            sandbox="allow-scripts"
            srcDoc={active.html}
            title={`Мини-приложение «${active.name}»`}
          />
          <p className="border-t border-olive-700/70 px-4 py-2 font-mono text-[9px] uppercase tracking-[0.14em] text-paper-dim">
            изолированный контекст · cookie и сеть недоступны · данные только через хост
          </p>
        </div>
      ) : null}
    </div>
  );
}

function ScopeList({ scopes }: { scopes: readonly MiniAppScope[] }) {
  if (scopes.length === 0) {
    return <span className="font-mono text-[9px] text-paper-dim">без особых прав</span>;
  }

  return (
    <div className="flex flex-wrap gap-1">
      {scopes.map((scope) => (
        <span
          className="border border-olive-700/70 bg-olive-950/60 px-1.5 py-0.5 font-mono text-[9px] text-paper-dim"
          key={scope}
          title={MINI_APP_SCOPE_DETAILS[scope].description}
        >
          {MINI_APP_SCOPE_DETAILS[scope].label}
        </span>
      ))}
    </div>
  );
}
