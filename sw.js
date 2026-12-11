const FILES = {
  "calc.js": "sha256-eCJjwcuEHUhaUomn+NY/UhMvCoFGQqNNSnjBv3ebZKc=",
  "icon-192.png": "sha256-ddxYiqwG8LiK1VLodMfztaTGT4H9zQDR8+Rj1mA0lk0=",
  "icon-512.png": "sha256-jeyuepF/fecF6z4TJisIruH3d5HF6Z6x6jeNDBZ+yvE=",
  "index.html": "sha256-aBii3aa0yTQ3nmlEmuc5PIl8ctsF8ueNFwTpvLFM4sg=",
  "main.js": "sha256-8g+I0HgO2w94cjHpSljFI9aYfv9Ss+Ajp+TG2HAPM8o=",
  "manifest.webmanifest": "sha256-0ymAbEUG39nln/vzTl+sjPEiYjsmUyqvaK4rF5G5vWI=",
  "style.css": "sha256-8YR86L0oXLiOimfVnyyHi6PTmsN15kwJ9FBTAkABKZY=",
  "update.js": "sha256-olyghDLT8rpDUP4l1vHxcYq0QZhkdaSjVNLQBRveRBk="
};
const base = new URL("./", self.location.href);
const prefix = "timber-assets:" + base.pathname + ":";
const cacheName = prefix + "6eb12cca0ae889806d2ebf7144a637cd78c15f7fc0c438938e1aeb210ed693e0";

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      // Cache only a complete, matching release, even during a CDN rollout.
      for (const [name, integrity] of Object.entries(FILES)) {
        const url = new URL(name, base).href;
        const response = await fetch(url, {integrity, cache: "reload", redirect: "error"});
        if (!response.ok) throw Error("Missing asset " + name);
        await cache.put(url, response);
      }
    } catch (err) {
      await caches.delete(cacheName);
      throw err;
    }
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return;
  let name = url.pathname.slice(base.pathname.length);
  if (!name) name = "index.html";
  if (!Object.hasOwn(FILES, name)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(new URL(name, base).href)) || fetch(request);
  })());
});
