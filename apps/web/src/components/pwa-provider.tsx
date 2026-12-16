"use client";

import { useSerwist } from "@serwist/turbopack/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/primitives";
import { playSound, unlockAudio } from "@/lib/sound";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface PwaContextValue {
  online: boolean;
  standalone: boolean;
  canInstall: boolean;
  install: () => Promise<void>;
  updateReady: boolean;
  update: () => void;
}

const PwaContext = createContext<PwaContextValue>({
  online: true,
  standalone: false,
  canInstall: false,
  install: async () => undefined,
  updateReady: false,
  update: () => undefined,
});

export function usePwa(): PwaContextValue {
  return useContext(PwaContext);
}

const INSTALL_DISMISSED_KEY = "pear.install.dismissed";

export function PwaProvider({ children }: { children: ReactNode }) {
  const { serwist } = useSerwist();
  const [online, setOnline] = useState(true);
  const [standalone, setStandalone] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState(true);
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    // Deferred a tick so hydration renders identical server/client markup
    // even when the device starts offline or inside the installed shell.
    const timeout = window.setTimeout(() => {
      setOnline(navigator.onLine);
      setStandalone(window.matchMedia("(display-mode: standalone)").matches);
      try {
        setInstallDismissed(window.localStorage.getItem(INSTALL_DISMISSED_KEY) === "1");
      } catch {
        setInstallDismissed(false);
      }
    }, 0);

    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallEvent(null);
      setStandalone(true);
      playSound("install");
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    if (!serwist) {
      return;
    }

    const onWaiting = () => setUpdateReady(true);
    const onControlling = () => window.location.reload();

    serwist.addEventListener("waiting", onWaiting);
    serwist.addEventListener("controlling", onControlling);

    return () => {
      serwist.removeEventListener("waiting", onWaiting);
      serwist.removeEventListener("controlling", onControlling);
    };
  }, [serwist]);

  const install = useCallback(async () => {
    if (!installEvent) {
      return;
    }

    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === "accepted") {
      setInstallEvent(null);
    }
  }, [installEvent]);

  const dismissInstall = useCallback(() => {
    setInstallDismissed(true);
    try {
      window.localStorage.setItem(INSTALL_DISMISSED_KEY, "1");
    } catch {
      // Storage can be unavailable in private mode.
    }
  }, []);

  const update = useCallback(() => {
    serwist?.messageSkipWaiting();
  }, [serwist]);

  const value = useMemo<PwaContextValue>(
    () => ({
      online,
      standalone,
      canInstall: Boolean(installEvent) && !standalone,
      install,
      updateReady,
      update,
    }),
    [online, standalone, installEvent, install, updateReady, update],
  );

  return (
    <PwaContext.Provider value={value}>
      {children}
      <div
        aria-live="assertive"
        className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center px-3 pt-3"
      >
        {!online ? (
          <p className="animated-enter border border-rust/60 bg-olive-950/95 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-rust shadow-lg">
            Нет сети · исходящие в очереди
          </p>
        ) : null}
      </div>

      {updateReady ? (
        <div
          className="fixed inset-x-3 bottom-20 z-40 flex flex-wrap items-center justify-between gap-2 border border-phosphor/50 bg-olive-950/95 px-3 py-2 shadow-lg sm:left-auto sm:right-4 sm:w-80"
          role="status"
          style={{ animation: "toast-in 200ms ease-out both" }}
        >
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-phosphor">
            Доступно обновление
          </span>
          <Button onClick={update} size="sm" variant="primary">
            Обновить
          </Button>
        </div>
      ) : null}

      {value.canInstall && !installDismissed ? (
        <div
          className="fixed inset-x-3 bottom-20 z-30 flex items-start justify-between gap-3 border border-olive-700 bg-olive-950/95 px-3 py-2 shadow-lg sm:left-auto sm:right-4 sm:w-80"
          style={{ animation: "toast-in 240ms ease-out both" }}
        >
          <div className="min-w-0">
            <p className="font-display text-xs tracking-wide text-paper">Установить Г.Р.У.Ш.А.</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-paper-dim">
              Отдельное окно, офлайн-оболочка и push-уведомления.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-1">
            <Button onClick={() => void install()} size="sm" variant="primary">
              Установить
            </Button>
            <Button onClick={dismissInstall} size="sm" variant="bare">
              Позже
            </Button>
          </div>
        </div>
      ) : null}
    </PwaContext.Provider>
  );
}
