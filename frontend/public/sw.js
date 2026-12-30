/* 只接收 Web Push；不拦截页面和图片请求，也不做任何离线缓存。 */
(function () {
  "use strict";

  self.addEventListener("install", () => self.skipWaiting());
  self.addEventListener("activate", (event) =>
    event.waitUntil(self.clients.claim()),
  );
  self.addEventListener("fetch", () => {});

  const FALLBACK = {
    title: "CC Our Story · 我们的故事",
    body: "你们的故事有了新的暖心动态",
    url: "/",
    tag: "ourstory",
  };

  const read = (event) => {
    if (!event.data) return FALLBACK;
    try {
      return Object.assign({}, FALLBACK, event.data.json());
    } catch (error) {
      return Object.assign({}, FALLBACK, { body: event.data.text() });
    }
  };

  self.addEventListener("push", (event) => {
    const data = read(event);
    event.waitUntil(
      self.registration.showNotification(data.title, {
        body: data.body,
        tag: data.tag,
        icon: "/assets/icons/icon-192.png",
        badge: "/assets/icons/icon-192.png",
        renotify: true,
        data: { url: data.url },
      }),
    );
  });

  self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    let target = new URL(
      (event.notification.data && event.notification.data.url) || "/",
      self.location.origin,
    );
    if (target.origin !== self.location.origin)
      target = new URL("/", self.location.origin);

    event.waitUntil(
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((windows) => {
          for (const client of windows) {
            if (
              new URL(client.url).origin === target.origin &&
              "focus" in client
            ) {
              if ("navigate" in client) client.navigate(target.href);
              return client.focus();
            }
          }
          return self.clients.openWindow
            ? self.clients.openWindow(target.href)
            : undefined;
        }),
    );
  });

  self.addEventListener("pushsubscriptionchange", (event) => {
    event.waitUntil(
      (async () => {
        const oldKey =
          event.oldSubscription && event.oldSubscription.options
            ? event.oldSubscription.options.applicationServerKey
            : null;
        const fresh =
          event.newSubscription ||
          (oldKey
            ? await self.registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: oldKey,
              })
            : null);
        if (!fresh) return;

        const json = fresh.toJSON();
        if (!json.keys || !json.keys.p256dh || !json.keys.auth) return;
        // Service Worker 里没有页面令牌；由浏览器自己向只读引导接口要一对防伪 Cookie 和令牌。
        const bootstrap = await fetch("/api/v1/me", {
          credentials: "include",
          headers: { accept: "application/json" },
        });
        if (!bootstrap.ok) return;
        const data = await bootstrap.json();
        if (!data.csrfToken) return;

        const response = await fetch("/api/push/subscribe", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-csrf-token": data.csrfToken,
          },
          credentials: "include",
          body: JSON.stringify({
            endpoint: fresh.endpoint,
            p256dh: json.keys.p256dh,
            auth: json.keys.auth,
            previousEndpoint: event.oldSubscription
              ? event.oldSubscription.endpoint
              : null,
          }),
        });
        if (!response.ok)
          throw new Error("push subscription renewal was rejected");
      })(),
    );
  });
})();
