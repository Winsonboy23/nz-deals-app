// 「自殺版」service worker（2026-11-08）。
// 舊站 kitewise.co.nz（Zeabur）是 PWA：手機裡的 SW 會把快取的 index.html 直接端出來，根本不問伺服器，
// 所以 11-05 設的 Cloudflare 301 永遠看不到；而它想更新自己時 /sw.js 被 301 到別的網域、更新失敗，就一直卡著。
// 這支放在同一個網址 /sw.js 回 200：瀏覽器比對到內容不同就換上它 → 清快取 → 把開著的頁面送去 target → 自己退場。
// 同一份也拿來做本機測試（scratchpad 的 swtest），所以 target 用參數帶。
export const killSw = (target) => `// KiteWise: kitewise.co.nz 已搬到 ${target}。這支 service worker 只做一件事：把你送過去，然後自己退場。
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try { const keys = await caches.keys(); await Promise.all(keys.map((k) => caches.delete(k))); } catch {}
    try { await self.clients.claim(); } catch {}
    try {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of all) {
        try { const u = new URL(c.url); await c.navigate(${JSON.stringify(target)} + u.pathname + u.search + u.hash); } catch {}
      }
    } catch {}
    try { await self.registration.unregister(); } catch {}
  })());
});
`;
