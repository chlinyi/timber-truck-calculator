(() => {
  if (!("serviceWorker" in navigator) || navigator.userAgent.includes("TimberOfflineApp")) return;
  window.addEventListener("load", async () => {
    try {
      const registration = await navigator.serviceWorker.register("./sw.js", {updateViaCache: "none"});
      // Let the active page finish. The browser activates the new set after old windows close.
      window.addEventListener("online", () => registration.update().catch(() => {}));
      if (registration.active && navigator.onLine) await registration.update();
    } catch {
      // The first visit in an unsupported browser still has the full calculator.
    }
  });
})();
