// Online game: leave assets and game traffic to the network/browser cache.
// No credentials, packets, or multi-megabyte game bundles are stored here.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => new Response(`<!doctype html>
<html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#dac3b4"><title>Ngọc Rồng</title>
<body style="margin:0;background:#dac3b4;color:#50351d;font:18px sans-serif;min-height:100dvh;display:grid;place-content:center;padding:24px;text-align:center">
<h1>Ngọc Rồng</h1><p>Cần kết nối mạng để mở game.</p><p>Bật Wi-Fi hoặc dữ liệu di động rồi thử lại.</p><a href="/" style="color:#006800">Mở lại game</a></body></html>`, {
    status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
  })));
});
