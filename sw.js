/* AI 知識庫 service worker
 * - 只快取本站的 index 本體、manifest 與圖示（cache-first + 背景更新）
 * - Apps Script API（script.google.com / *.googleusercontent.com）與其他外部請求一律走網路，不攔截、不快取
 */
const CACHE_NAME = 'kb-shell-v7';
const SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];
const API_HOSTS = ['script.google.com', 'script.googleusercontent.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // 個別加入，任何一個失敗（例如圖示缺檔）都不影響安裝
      .then((cache) => Promise.all(SHELL.map((url) => cache.add(url).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isApiRequest(url) {
  return API_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h)) ||
    url.hostname.endsWith('.googleusercontent.com');
}

function isShellRequest(request, url) {
  if (request.mode === 'navigate') return true;
  const scope = new URL(self.registration.scope);
  const rel = url.pathname.startsWith(scope.pathname) ? './' + url.pathname.slice(scope.pathname.length) : null;
  return rel !== null && SHELL.includes(rel);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;           // POST（寫回）一律走網路
  const url = new URL(request.url);
  if (isApiRequest(url)) return;                   // API 一律 network，不快取
  if (url.origin !== self.location.origin) return; // 其他外部資源不處理
  if (!isShellRequest(request, url)) return;

  const isNav = request.mode === 'navigate';
  const cacheKey = isNav ? './index.html' : request;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    // 導覽一律以 ./index.html 這份為準（背景更新也寫回這份）
    const cached = isNav
      ? (await cache.match('./index.html')) ||
        (await cache.match('./')) ||
        (await cache.match(request, { ignoreSearch: true }))
      : await cache.match(request, { ignoreSearch: true });

    const update = fetch(request)
      .then((res) => {
        if (res && res.ok && res.type === 'basic' && !res.redirected) {
          cache.put(cacheKey, res.clone()).catch(() => {});
        }
        return res;
      });

    if (cached) {
      event.waitUntil(update.catch(() => {}));      // 背景更新
      return cached;
    }
    return update;
  })());
});
