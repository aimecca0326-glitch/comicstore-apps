/* 안약 타이머 - 오프라인 캐시 + 백그라운드 알림(가능한 범위에서) */
const CACHE = "eyedrop-v8";
const FILES = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* 화면(HTML)은 항상 새 것을 먼저 받아온다 -> 앱을 고쳐 올리면 바로 반영된다.
   인터넷이 없으면 캐시로 넘어간다. 아이콘 같은 건 캐시 우선. */
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;

  const isPage = e.request.mode === "navigate" || e.request.destination === "document";
  if (isPage) {
    e.respondWith(
      fetch(e.request)
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      if (res && res.ok && new URL(e.request.url).origin === location.origin) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return res;
    }))
  );
});

/* ---- 백그라운드 알림 (되면 좋고, 보장은 안 되는 보험) ----
   서비스워커는 할 일이 없으면 안드로이드가 재워버린다.
   그러면 이 타이머도 같이 멈춘다. 그래서 화면 켜두기가 여전히 가장 확실하다. */
let alarmTimer = null;
let alarmAt = 0;
let alarmMin = 5;

self.addEventListener("message", e => {
  const d = e.data || {};
  if (d.type === "schedule") {
    alarmAt = d.at || 0;
    alarmMin = d.min || 5;
    clearTimeout(alarmTimer);
    const wait = alarmAt - Date.now();
    if (wait > 0) alarmTimer = setTimeout(ring, wait);
  } else if (d.type === "cancel") {
    alarmAt = 0;
    clearTimeout(alarmTimer);
  }
});

async function ring() {
  if (!alarmAt) return;
  const at = alarmAt;
  alarmAt = 0;

  // 앱 화면이 보이는 중이면 앱이 직접 울리므로 워커는 빠진다
  const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const c of list) {
    if (c.visibilityState === "visible") return;
  }

  await self.registration.showNotification("안약 시간", {
    body: alarmMin + "분 지났습니다. 다음 안약을 넣으세요.",
    icon: "icon-192.png",
    badge: "icon-192.png",
    tag: "eyedrop",
    renotify: true,
    requireInteraction: true,
    vibrate: [500, 200, 500, 200, 500],
    timestamp: at
  });
}

/* ---- 푸시 수신 ----
   서버가 정해진 시각에 푸시를 쏘면, 안드로이드가 이 워커를 강제로 깨운다.
   앱이 꺼져 있어도, 화면이 꺼져 있어도 여기까지는 도달한다. */
self.addEventListener("push", e => {
  let body = "시간이 됐습니다. 다음 안약을 넣으세요.";
  try {
    if (e.data) {
      const d = e.data.json();
      if (d && d.body) body = d.body;
    }
  } catch (err) { /* 본문 없이 오는 게 기본이다 */ }

  e.waitUntil(
    self.registration.showNotification("안약 시간", {
      body,
      icon: "icon-192.png",
      badge: "icon-192.png",
      tag: "eyedrop",
      renotify: true,
      requireInteraction: true,
      vibrate: [500, 200, 500, 200, 500]
    })
  );
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
      for (const c of list) {
        if (c.url.indexOf(self.registration.scope) === 0 && "focus" in c) return c.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow("./index.html");
    })
  );
});
