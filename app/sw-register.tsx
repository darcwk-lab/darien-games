"use client";
import { useEffect } from "react";
// 注册 Service Worker：首次打开后，游戏资源全部缓存，之后断网也能玩
export default function SwRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || location.hostname === "localhost" && !location.search.includes("sw=1")) return;
    const sendUrls = (sw: ServiceWorker | null | undefined) => {
      if (!sw) return;
      const urls = performance.getEntriesByType("resource").map(e => e.name).filter(u => u.startsWith(location.origin));
      urls.push(location.href);
      sw.postMessage({ type: "cache-urls", urls });
    };
    navigator.serviceWorker.register("/sw.js").then(reg => {
      navigator.serviceWorker.ready.then(r => sendUrls(r.active));
      reg.update().catch(() => {});
    }).catch(() => {});
  }, []);
  return null;
}
