// kitewise.co.nz（舊網址）→ kitewise.nz 的轉址 Worker（2026-11-08）。
// Cloudflare 的轉址規則（Rules → Redirect Rules，11-05 手動設）本來就把 .co.nz 全部 301 到 .nz，
// 但它連 /sw.js 也一起轉走，舊 PWA 的 service worker 就永遠換不掉、手機一直看到舊快取（見 kill-sw.mjs）。
// 所以 /sw.js 要走這裡、回 200 的自殺版 SW；其他路徑照樣 301（帶路徑和查詢字串；# 後面瀏覽器自己會留著）。
// 部署：cd app/redirect-conz && npx wrangler deploy。路由 kitewise.co.nz/* 與 www.kitewise.co.nz/* 在 wrangler.jsonc。
import { killSw } from './kill-sw.mjs';

const TARGET = 'https://kitewise.nz';

export default {
  fetch(request: Request): Response {
    const url = new URL(request.url);
    if (url.pathname === '/sw.js') {
      return new Response(killSw(TARGET), {
        headers: {
          'content-type': 'text/javascript; charset=utf-8',
          'cache-control': 'no-store',
          'service-worker-allowed': '/',
        },
      });
    }
    return Response.redirect(TARGET + url.pathname + url.search, 301);
  },
};
