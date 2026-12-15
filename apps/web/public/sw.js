/* Г.Р.У.Ш.А. service worker: Web Push notifications. */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  if (!event.data) {
    return;
  }

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { title: "Г.Р.У.Ш.А.", body: event.data.text() };
  }

  const title = payload.title || "Г.Р.У.Ш.А.";
  const options = {
    body: payload.body || "",
    tag: payload.tag || "pear-notification",
    data: { url: payload.url || "/", notificationId: payload.notificationId || null },
    icon: "/icon.svg",
    badge: "/icon.svg",
  };

  event.waitUntil(
    (async () => {
      const clientsList = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const focused = clientsList.some((client) => client.focused);
      if (focused) {
        return;
      }
      await self.registration.showNotification(title, options);
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    (async () => {
      const clientsList = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of clientsList) {
        if ("focus" in client) {
          await client.focus();
          client.postMessage({ type: "pear:notification-click", url: target });
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(target);
      }
    })(),
  );
});
