/**
 * GymOS Pro – Offline-First Service Worker
 *
 * Strategy:
 *  - INSTALL: Cache every static Next.js chunk we can discover + the offline shell page.
 *  - ACTIVATE: Wipe old caches immediately and take control of all clients.
 *  - FETCH (navigate):  Network-first → cached HTML → offline shell (never ERR_FAILED).
 *  - FETCH (static JS/CSS/images): Cache-first, background refresh.
 *  - FETCH (API /api/sync): Pass-through (IndexedDB handles offline mutations).
 *  - FETCH (everything else): Network-first with cache fallback.
 *
 * The offline shell is a fully self-contained HTML page with embedded CSS that
 * renders the GymOS interface skeleton so the user can still navigate within
 * the installed PWA shell even without any network.
 */

const CACHE_VERSION = 'v5';
const STATIC_CACHE  = `gymos-static-${CACHE_VERSION}`;
const PAGES_CACHE   = `gymos-pages-${CACHE_VERSION}`;
const ALL_CACHES    = [STATIC_CACHE, PAGES_CACHE];

// ---------------------------------------------------------------------------
// Core shell assets that MUST be cached on install.
// Next.js emits JS chunks under /_next/static/ – we cache the entire origin
// at runtime, but these are pre-loaded so the app shell always exists.
// ---------------------------------------------------------------------------
const PRECACHE_ASSETS = [
  '/offline.html',
  '/manifest.json',
  '/icons/favicon.png',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/apple-touch-icon.png',
];

// App routes to warm up so they're available offline immediately after install.
const PRECACHE_ROUTES = [
  '/en/dashboard',
  '/en/members',
  '/en/members/register',
  '/en/check-in',
  '/en/plans',
  '/en/payments',
  '/en/settings/gym',
  '/en/login',
  '/ar/dashboard',
  '/ar/members',
  '/ar/members/register',
  '/ar/check-in',
  '/ar/plans',
  '/ar/payments',
  '/ar/settings/gym',
  '/ar/login',
];

// ─── INSTALL ────────────────────────────────────────────────────────────────
self.addEventListener('install', (event) => {
  self.skipWaiting(); // Activate immediately without waiting for old tabs to close.

  event.waitUntil(
    (async () => {
      const staticCache = await caches.open(STATIC_CACHE);

      // Cache core shell assets (must succeed).
      await staticCache.addAll(PRECACHE_ASSETS).catch((err) => {
        console.warn('[SW] Some precache assets failed (non-fatal):', err);
      });

      // Warm up page routes (best-effort, failures are non-fatal).
      const pagesCache = await caches.open(PAGES_CACHE);
      await Promise.allSettled(
        PRECACHE_ROUTES.map((route) =>
          fetch(route, { credentials: 'include' })
            .then((res) => {
              if (res.ok) pagesCache.put(route, res);
            })
            .catch(() => {/* offline during install — skip */})
        )
      );
    })()
  );
});

// ─── ACTIVATE ───────────────────────────────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => !ALL_CACHES.includes(key))
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim()) // Take control of all open tabs now.
  );
});

// ─── FETCH ──────────────────────────────────────────────────────────────────
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Only handle same-origin GET requests.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  // ── Sync API: always pass through (IndexedDB handles offline mutations). ──
  if (url.pathname.startsWith('/api/')) {
    // Return a synthetic 200 for sync API when offline so the app doesn't crash.
    if (url.pathname.startsWith('/api/sync')) {
      event.respondWith(
        fetch(req).catch(() =>
          new Response(JSON.stringify({ success: false, offline: true, pulled: [], pushed: 0 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        )
      );
    }
    return; // All other API calls pass through normally.
  }

  // ── Next.js static chunks: Cache-First (they're content-hashed, safe forever) ──
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(STATIC_CACHE).then((c) => c.put(req, clone));
          }
          return res;
        });
      })
    );
    return;
  }

  // ── Next.js image optimisation ──────────────────────────────────────────
  if (url.pathname.startsWith('/_next/image')) {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req).then((res) => {
        if (res.ok) caches.open(STATIC_CACHE).then((c) => c.put(req, res.clone()));
        return res;
      }).catch(() => cached || new Response('', { status: 404 })))
    );
    return;
  }

  // ── Static public assets (icons, images, fonts) ─────────────────────────
  if (
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/images/') ||
    url.pathname.match(/\.(png|jpg|jpeg|svg|gif|webp|woff2?|ttf|otf|ico)$/)
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok) caches.open(STATIC_CACHE).then((c) => c.put(req, res.clone()));
          return res;
        }).catch(() => cached || new Response('', { status: 404 }));
      })
    );
    return;
  }

  // ── HTML Navigation: Network-First → Cached Page → Cached Root → Offline Shell ──
  if (req.mode === 'navigate' || req.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(req, { credentials: 'include' })
        .then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(PAGES_CACHE).then((c) => c.put(req, clone));
          }
          return res;
        })
        .catch(async () => {
          // 1. Try the exact cached page
          const exactMatch = await caches.match(req);
          if (exactMatch) return exactMatch;

          // 2. Try a locale-equivalent dashboard (e.g. user navigated to /en/members)
          const pathParts = url.pathname.split('/').filter(Boolean);
          if (pathParts.length >= 1) {
            const locale = pathParts[0]; // 'en' or 'ar'
            const dashboardMatch = await caches.match(`/${locale}/dashboard`);
            if (dashboardMatch) return dashboardMatch;
          }

          // 3. Try the root cache
          const rootMatch = await caches.match('/en/dashboard');
          if (rootMatch) return rootMatch;

          // 4. Serve the offline shell (always cached at install time)
          const offlineShell = await caches.match('/offline.html');
          if (offlineShell) return offlineShell;

          // 5. Last resort: inline HTML (should never reach here)
          return new Response(getOfflineHTML(), {
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        })
    );
    return;
  }

  // ── Default: Network-First with cache fallback ───────────────────────────
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(STATIC_CACHE).then((c) => c.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

// ─── Offline HTML Shell (fallback of last resort) ───────────────────────────
function getOfflineHTML() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>GymOS Pro – Offline</title>
  <style>
    *{margin:0;padding:0;box-sizing:border-box}
    body{background:#0B0B0B;color:#fff;font-family:system-ui,sans-serif;min-height:100vh;display:flex;flex-direction:column}
    .topbar{height:56px;background:#111;border-bottom:1px solid #222;display:flex;align-items:center;padding:0 20px;gap:12px}
    .logo{font-weight:700;font-size:18px;color:#FF6B00}
    .badge{background:#1a1a1a;border:1px solid #333;border-radius:20px;padding:4px 12px;font-size:12px;color:#888}
    .layout{display:flex;flex:1}
    .sidebar{width:220px;background:#111;border-right:1px solid #222;padding:20px 12px;display:flex;flex-direction:column;gap:4px}
    .nav-item{padding:10px 14px;border-radius:8px;color:#888;font-size:14px;cursor:pointer;transition:all .2s}
    .nav-item:hover{background:#1a1a1a;color:#fff}
    .nav-item.active{background:#FF6B0015;color:#FF6B00;border:1px solid #FF6B0030}
    .main{flex:1;padding:32px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
    .card{background:#151515;border:1px solid #222;border-radius:20px;padding:48px 40px;max-width:480px;width:100%}
    .icon{font-size:56px;margin-bottom:20px}
    h1{font-size:24px;font-weight:700;color:#FF6B00;margin-bottom:12px}
    p{color:#888;line-height:1.6;margin-bottom:24px}
    .status{display:flex;align-items:center;gap:8px;justify-content:center;color:#666;font-size:13px}
    .dot{width:8px;height:8px;border-radius:50%;background:#ef4444;animation:pulse 2s infinite}
    @keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}
    .btn{background:#FF6B00;color:#fff;border:none;padding:12px 28px;border-radius:10px;font-size:14px;font-weight:600;cursor:pointer;transition:all .2s}
    .btn:hover{background:#e55a00;transform:translateY(-1px)}
    @media(max-width:640px){.sidebar{display:none}.topbar{padding:0 16px}.card{padding:32px 24px}}
  </style>
</head>
<body>
  <div class="topbar">
    <span class="logo">⚡ GymOS Pro</span>
    <span class="badge">📴 Offline Mode</span>
  </div>
  <div class="layout">
    <div class="sidebar">
      <div class="nav-item active">📊 Dashboard</div>
      <div class="nav-item">👥 Members</div>
      <div class="nav-item">✅ Check-In</div>
      <div class="nav-item">💳 Payments</div>
      <div class="nav-item">📋 Plans</div>
      <div class="nav-item">⚙️ Settings</div>
    </div>
    <div class="main">
      <div class="card">
        <div class="icon">📴</div>
        <h1>You're Offline</h1>
        <p>GymOS Pro is still fully functional. All your data is stored locally on this device. Check-ins, member registration, and payments all work offline.</p>
        <div class="status">
          <div class="dot"></div>
          <span>No internet connection detected</span>
        </div>
        <br/>
        <button class="btn" onclick="window.location.reload()">Try Reconnecting</button>
      </div>
    </div>
  </div>
  <script>
    // Try to auto-redirect to cached dashboard once SW is ready
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(() => {
        const locale = navigator.language.startsWith('ar') ? 'ar' : 'en';
        // Small delay then try dashboard (may already be cached)
        setTimeout(() => {
          fetch('/' + locale + '/dashboard', { method: 'HEAD' })
            .then(() => window.location.href = '/' + locale + '/dashboard')
            .catch(() => {});
        }, 800);
      });
    }

    // Auto-reload when connection is restored
    window.addEventListener('online', () => {
      window.location.reload();
    });
  </script>
</body>
</html>`;
}
