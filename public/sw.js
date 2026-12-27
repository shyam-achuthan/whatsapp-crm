// Shows alerts when the CRM isn't open. It keeps no customer data on the device.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => e.waitUntil((async () => {
  const d = e.data ? e.data.json() : {};
  const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (open.some((c) => c.visibilityState === "visible" && c.focused)) return; // The app already shows it.
  await self.registration.showNotification(d.title || "CRM", { body: d.body, tag: d.tag, renotify: true, data: { url: d.url } });
})()));
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/dashboard", self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    const [w] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!w) return self.clients.openWindow(url.href);
    await w.focus();
    return w.navigate(url.href).catch(() => self.clients.openWindow(url.href));
  })());
});
