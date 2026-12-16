/// <reference lib="esnext" />
/// <reference lib="webworker" />
import { defaultCache } from "@serwist/turbopack/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    /** Replaced by Serwist with the precache manifest at build time. */
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

interface PushPayload {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
  notificationId?: string;
  chatId?: string | null;
}

const OFFLINE_URL = "/~offline";

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: defaultCache,
  fallbacks: {
    entries: [
      {
        url: OFFLINE_URL,
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
});

serwist.addEventListeners();

self.addEventListener("push", (event) => {
  if (!event.data) {
    return;
  }

  let payload: PushPayload;
  try {
    payload = event.data.json() as PushPayload;
  } catch {
    payload = { title: "Г.Р.У.Ш.А.", body: event.data.text() };
  }

  const title = payload.title?.trim() || "Г.Р.У.Ш.А.";
  const body = payload.body?.trim() || "Новое уведомление";
  const url = payload.url || "/";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: payload.tag ?? "pear-notification",
      renotify: Boolean(payload.tag),
      data: {
        url,
        notificationId: payload.notificationId ?? null,
        chatId: payload.chatId ?? null,
      },
      vibrate: [80, 40, 80],
    } as NotificationOptions),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = (event.notification.data ?? {}) as { url?: string; chatId?: string | null };
  const targetUrl = new URL(data.url ?? "/", self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = windows.find((client) => {
        try {
          return new URL(client.url).origin === self.location.origin;
        } catch {
          return false;
        }
      });

      if (existing) {
        await existing.focus();
        existing.postMessage({ type: "pear:notification-click", url: targetUrl });
        if ("navigate" in existing) {
          try {
            await existing.navigate(targetUrl);
          } catch {
            // Cross-origin or a destroyed client — focusing is enough.
          }
        }
        return;
      }

      await self.clients.openWindow(targetUrl);
    })(),
  );
});
