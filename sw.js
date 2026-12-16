/* Scholar Analytics — service worker retired.
   This is a live school app: data always comes from the server, so no page
   or script is kept on the device. This file only exists so devices that
   still have the old worker download it, clear its saved files and remove it. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.map((n) => caches.delete(n)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window' });
    clients.forEach((c) => c.navigate(c.url));
  })());
});
/* no fetch handler: every request goes straight to the network */
