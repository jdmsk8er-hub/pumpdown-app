// Pumpdown service worker: intentionally does nothing except let browsers offer "Install app".
// It caches nothing, so you always get the latest version of the app.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
