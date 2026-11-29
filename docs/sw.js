/* Dark Horse SW v82 — instant cached HTML shell + non-destructive cache migration.
 * Preserves previously cached static assets across SW upgrades instead of wiping
 * the user's cache on every version bump.
 */
const CACHE = 'darkhorse-v82';

// One definition of "this is an HTML document", shared by the migration and the
// fetch handler so the two can never drift apart.
function isDocumentPath(pathname) {
  return /index\.html$/i.test(pathname) ||
    /privacy\.html$/i.test(pathname) ||
    pathname === '/' ||
    /\/docs\/?$/.test(pathname);
}

function isDocumentRequest(req) {
  var url;
  try { url = new URL(req.url); } catch (err) { return false; }
  if (url.origin !== self.location.origin) return false;
  if (isDocumentPath(url.pathname)) return true;
  try {
    var dest = req.destination;
    if (dest === 'document') return true;
  } catch (err) {}
  return /\.html$/i.test(url.pathname);
}

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (nextCache) {
      return caches.keys().then(function (keys) {
        var oldKeys = keys.filter(function (k) { return k !== CACHE; });
        return Promise.all(oldKeys.map(function (oldKey) {
          return caches.open(oldKey).then(function (oldCache) {
            if (typeof oldCache.keys !== 'function') return null;
            return oldCache.keys().then(function (requests) {
              // Documents are never migrated. A cached index.html/privacy.html
              // from an older deploy is exactly what made a published footer
              // invisible, so those entries are dropped and re-fetched instead.
              // Static assets (icons, fonts, versioned scripts) are still kept,
              // which is the point of the non-destructive migration.
              var keep = requests.filter(function (req) {
                return !isDocumentRequest(req);
              });
              return Promise.all(keep.map(function (req) {
                return nextCache.match(req).then(function (already) {
                  if (already) return null;
                  return oldCache.match(req).then(function (res) {
                    return res ? nextCache.put(req, res).catch(function () {}) : null;
                  });
                });
              }));
            });
          }).catch(function () {}).then(function () {
            return caches.delete(oldKey);
          });
        }));
      });
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (e) {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/api/') !== -1) {
    e.respondWith(fetch(req));
    return;
  }

  // Only public static boot dependencies may fall back after a slow network.
  // Keep fresh network-first semantics, but never block forever behind it.
  if (/\/spark_game\.js$/i.test(url.pathname) ||
      /\/data\/(micro_motives|questions_v2|trait_map_v3)\.json$/i.test(url.pathname) ||
      /\/trait_map_v3\.json$/i.test(url.pathname)) {
    var options = { cache: 'no-store', credentials: 'omit', redirect: 'error' };
    var staticNetwork = fetch(req, options).then(function (res) {
      if (!res || res.status !== 200 || res.type !== 'basic') throw new Error('Static asset unavailable');
      return caches.open(CACHE).then(function (c) {
        return c.put(req, res.clone()).catch(function () {});
      }).catch(function () {}).then(function () { return res; });
    });
    // A late successful response still refreshes the cache for the next visit.
    e.waitUntil(staticNetwork.then(function () {}, function () {}));
    e.respondWith(caches.match(req).catch(function () { return null; }).then(function (cached) {
      var timer;
      var deadline = new Promise(function (_, reject) {
        timer = setTimeout(function () { reject(new Error('Static asset timeout')); }, cached ? 1500 : 8000);
      });
      return Promise.race([staticNetwork, deadline]).catch(function (error) {
        if (cached) return cached;
        throw error; // Never substitute HTML or API data for a missing JS/JSON asset.
      }).finally(function () { clearTimeout(timer); });
    }));
    return;
  }

  // The release descriptor decides whether the app says "a newer version is
  // ready". It must never come from a cache: a stale answer would either hide a
  // real update or invent one. Network only, with no cache fallback.
  if (/\/app_release\.json$/i.test(url.pathname)) {
    e.respondWith(fetch(req, { cache: 'no-store' }));
    return;
  }

  var isJson = /\.json$/i.test(url.pathname);

  // HTML documents: network-first. A 200 from the network is what the reader
  // sees, never a stored copy - the old cache-first shell is what served a
  // pre-deploy index.html after the deploy succeeded. The cache is now only a
  // fallback for a failed or non-200 response, so offline still opens the app.
  // Other JSON retains no-store network-first; the public boot allowlist above
  // additionally has a bounded cache fallback.
  if (isDocumentPath(url.pathname)) {
    var htmlNetwork = fetch(req, { cache: 'no-store' });
    e.respondWith(
      htmlNetwork.then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          var copy;
          try { copy = res.clone(); } catch (err) { copy = null; }
          if (copy) {
            e.waitUntil(caches.open(CACHE).then(function (c) {
              return c.put(req, copy).catch(function () {});
            }).catch(function () {}));
          }
        }
        return res;
      }).catch(function () {
        return caches.match(req).then(function (r) {
          return r || caches.match('./index.html');
        });
      })
    );
    return;
  }

  // Versioned assets (?v=), fonts, and static media: instant cache hit; allow browser HTTP cache on miss.
  if (!isJson && (/[?&]v=/.test(url.search) || /\.(png|jpe?g|svg|webp|woff2?)$/i.test(url.pathname))) {
    e.respondWith(
      caches.open(CACHE).then(function (c) {
        return c.match(req).then(function (cached) {
          var net = fetch(req).then(function (res) {
            if (res && res.status === 200 && res.type === 'basic') {
              c.put(req, res.clone()).catch(function () {});
            }
            return res;
          });
          if (cached) {
            e.waitUntil(net.catch(function () {}));
            return cached;
          }
          return net;
        });
      })
    );
    return;
  }

  // Everything else (including JSON with no-store): network-first with cache fallback.
  var networkFetch = isJson ? fetch(req, { cache: 'no-store' }) : fetch(req);
  e.respondWith(
    networkFetch.then(function (res) {
      if (res && res.status === 200 && res.type === 'basic') {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (r) { return r || caches.match('./index.html'); });
    })
  );
});
