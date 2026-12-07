/* Simple Hisab — Service Worker (cache v197) */
const CACHE = 'simple-hisab-v197';

/* অ্যাপ চালাতে যা যা লাগে (সব ফাইল অ্যাপের ফোল্ডারেই আছে) */
const PRECACHE = [
  './',
  './index.html',
  './privacy.html',
  './manifest.json',
  './favicon-32.png',
  './favicon-64.png',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      /* একটি ফাইল না পেলেও বাকিগুলো ক্যাশ হবে */
      return Promise.all(PRECACHE.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  /* Google, Drive, সাইন-ইন ও অন্য সব বাইরের অনুরোধ কখনো ক্যাশ হয় না */
  if (url.origin !== self.location.origin) return;

  /* পাতা খোলা: আগে ক্যাশ থেকে সাথে সাথে খোলে (নেটওয়ার্কের জন্য অপেক্ষা নেই),
     পেছনে নেটওয়ার্ক থেকে নতুন কপি এনে ক্যাশ আপডেট করে — পরের বার নতুন সংস্করণ। */
  if (req.mode === 'navigate') {
    var key = /privacy\.html$/.test(url.pathname) ? './privacy.html' : './index.html';
    event.respondWith(
      caches.match(key).then(function (hit) {
        var net = fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) { c.put(key, copy); }).catch(function () {});
          }
          return res;
        });
        if (hit) { net.catch(function () {}); event.waitUntil(net.catch(function () {})); return hit; }
        return net.catch(function () { return caches.match('./index.html'); });
      })
    );
    return;
  }

  /* আইকন, manifest ইত্যাদি: আগে ক্যাশ, না থাকলে নেটওয়ার্ক */
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        }
        return res;
      });
    })
  );
});

/* ---------- রিমাইন্ডার (অ্যাপের সেটিংস → "মনে করিয়ে দিও") ----------
   অ্যাপ IndexedDB 'ahRemind' → 'kv' এ 'cfg' = {on, days, last, en} রাখে এবং
   'ahRemindNotified' এ শেষ নোটিশের তারিখ রাখে। */
function idbOpen() {
  return new Promise(function (resolve, reject) {
    var r = indexedDB.open('ahRemind', 1);
    r.onupgradeneeded = function () {
      if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv');
    };
    r.onsuccess = function () { resolve(r.result); };
    r.onerror = function () { reject(r.error); };
  });
}
function idbGet(db, key) {
  return new Promise(function (resolve) {
    try {
      var q = db.transaction('kv', 'readonly').objectStore('kv').get(key);
      q.onsuccess = function () { resolve(q.result); };
      q.onerror = function () { resolve(undefined); };
    } catch (e) { resolve(undefined); }
  });
}
function idbPut(db, key, val) {
  return new Promise(function (resolve) {
    try {
      var tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(val, key);
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { resolve(); };
    } catch (e) { resolve(); }
  });
}
function p2(n) { return (n < 10 ? '0' : '') + n; }
function todayStr() {
  var d = new Date();
  return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
}
function bnDigits(n) {
  return String(n).replace(/\d/g, function (d) { return '০১২৩৪৫৬৭৮৯'.charAt(+d); });
}

function remindIfDue() {
  return idbOpen().then(function (db) {
    return Promise.all([idbGet(db, 'cfg'), idbGet(db, 'ahRemindNotified')]).then(function (v) {
      var cfg = v[0], notified = v[1], today = todayStr();
      if (!cfg || !cfg.on || !cfg.last || notified === today) return;
      var ds = Math.round((new Date(today + 'T00:00:00') - new Date(cfg.last + 'T00:00:00')) / 864e5);
      if (isNaN(ds) || ds < (cfg.days || 2)) return;
      var en = !!cfg.en;
      var body = en
        ? 'Nothing added for ' + ds + ' days — add today’s expenses'
        : bnDigits(ds) + ' দিন হিসাব লেখা হয়নি — আজকের খরচ লিখে ফেলুন';
      return self.registration.showNotification('Simple hisab', {
        body: body,
        icon: './icon-192.png',
        badge: './icon-192.png',
        tag: 'ah-remind'
      }).then(function () { return idbPut(db, 'ahRemindNotified', today); });
    });
  }).catch(function () {});
}

self.addEventListener('periodicsync', function (event) {
  if (event.tag === 'ah-remind') event.waitUntil(remindIfDue());
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if ('focus' in list[i]) return list[i].focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('./');
    })
  );
});
