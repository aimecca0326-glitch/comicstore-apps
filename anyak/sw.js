/* 안약 타이머 - 오프라인 캐시 + 백그라운드 알림(가능한 범위에서) */
const CACHE = "eyedrop-v10";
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
      // 옛 버전 페이지 캐시만 지운다.
      // 타이머 상태 저장소(eyedrop-state)까지 지우면 남은 시간을 못 읽어서
      // 조용한 갱신 신호를 전부 알람으로 착각해 소리를 낸다.
      .then(keys => Promise.all(
        keys.filter(k => k.indexOf("eyedrop-v") === 0 && k !== CACHE)
            .map(k => caches.delete(k))
      ))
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

  // 푸시가 이미 울렸으면 두 번 울리지 않는다
  const st = await readState();
  if (st && st.done) return;
  if (st) await markDone(st);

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
/* 푸시에는 내용이 실려 있지 않다. 대신 앱이 적어둔 끝나는 시각을 읽어서
   남은 시간을 스스로 계산한다. 이렇게 하면 본문 암호화가 필요 없다. */
const STATE_CACHE = "eyedrop-state";
const STATE_KEY = "./timer-state";

async function readState() {
  try {
    const c = await caches.open(STATE_CACHE);
    const r = await c.match(STATE_KEY);
    return r ? await r.json() : null;
  } catch (e) { return null; }
}

async function markDone(st) {
  try {
    const c = await caches.open(STATE_CACHE);
    await c.put(STATE_KEY, new Response(JSON.stringify({ endAt: st.endAt, done: true }),
                { headers: { "Content-Type": "application/json" } }));
  } catch (e) {}
}

function hhmm(ms) {
  const d = new Date(ms);
  return d.getHours() + "시 " + String(d.getMinutes()).padStart(2, "0") + "분";
}

/* 조용한 알림 — 소리도 진동도 없이 내용만 바꾼다 */
function quiet(body) {
  return self.registration.showNotification("안약 타이머", {
    body,
    icon: "icon-192.png",
    badge: "icon-192.png",
    tag: "eyedrop",
    renotify: false,
    silent: true,
    requireInteraction: true,
    vibrate: [0]
  });
}

self.addEventListener("push", e => {
  e.waitUntil((async () => {
    const st = await readState();

    // 적어둔 게 없으면 절대 알람을 울리지 않는다. 조용히 넘어간다.
    if (!st || !st.endAt) return quiet("타이머가 진행 중이 아닙니다");

    // 이미 울린 뒤에 늦게 도착한 신호 — 다시 울리지 않는다
    if (st.done) return quiet("시간이 됐습니다. 안약을 넣으세요");

    const left = st.endAt - Date.now();

    // 아직 남았다 -> 남은 시간만 조용히 고쳐 띄운다
    if (left > 3000) {
      return quiet(Math.ceil(left / 60000) + "분 남았습니다  ·  " + hhmm(st.endAt) + " 알람");
    }

    // 시간이 다 됐다 -> 소리와 진동이 있는 진짜 알람 (한 번만)
    await markDone(st);
    return self.registration.showNotification("안약 시간", {
      body: "시간이 됐습니다. 다음 안약을 넣으세요.",
      icon: "icon-192.png",
      badge: "icon-192.png",
      tag: "eyedrop",
      renotify: true,
      requireInteraction: true,
      vibrate: [500, 200, 500, 200, 500]
    });
  })());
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
