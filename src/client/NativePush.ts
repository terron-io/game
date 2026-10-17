// terron 14.10: ПУШИ НАТИВНЫХ АПОК — общий код Android (FCM) и iOS (APNs).
// Вынесено из AndroidApp.ts: на iOS работает тот же плагин
// @capacitor/push-notifications, разница только в транспорте на сервере
// (префикс адреса подписки). Наружу — мост window.__terronNativePush для
// PushNotify.ts.
import { getApiBase } from "./Api";

// ─────────────────────────── пуши (FCM) ────────────────────────────────────
// terron 07.10: в WebView нет Push API, поэтому апка берёт токен FCM через
// @capacitor/push-notifications и отдаёт его серверу как подписку "fcm:<токен>"
// (тот же /push/subscribe, те же темы). Наружу — мост для PushNotify.ts.

type PushState = "unsupported" | "default" | "granted" | "denied";
type PushTopic = "diamond" | "golden" | "dm";

interface CapPush {
  checkPermissions(): Promise<{ receive: string }>;
  requestPermissions(): Promise<{ receive: string }>;
  register(): Promise<void>;
  addListener(ev: string, cb: (x: never) => void): Promise<unknown> | unknown;
}

const FCM_TOKEN_KEY = "terron_fcm_token";
const FCM_TOPICS_KEY = "terron_fcm_topics";
let pushPerm: PushState = "default";
let pushWired = false;
let tokenWaiters: Array<(t: string | null) => void> = [];

function capPush(): CapPush | null {
  try {
    return (
      (window as unknown as { Capacitor?: { Plugins?: { PushNotifications?: CapPush } } })
        .Capacitor?.Plugins?.PushNotifications ?? null
    );
  } catch {
    return null;
  }
}

function lsGet(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function lsSet(k: string, v: string): void {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* без хранилища подписка просто не переживёт перезапуск */
  }
}

function storedTopics(): PushTopic[] {
  try {
    const t = JSON.parse(lsGet(FCM_TOPICS_KEY) ?? "[]");
    return Array.isArray(t)
      ? t.filter((x): x is PushTopic => x === "diamond" || x === "golden" || x === "dm")
      : [];
  } catch {
    return [];
  }
}

function mapPerm(p: string): PushState {
  if (p === "granted") return "granted";
  if (p === "denied") return "denied";
  return "default"; // prompt / prompt-with-rationale
}

function flushToken(t: string | null): void {
  const w = tokenWaiters;
  tokenWaiters = [];
  for (const f of w) f(t);
}

/** Тап по уведомлению: отметка открытия (адаптивная частота) и переход. */
function onPushTap(data: Record<string, unknown>): void {
  const id = typeof data.id === "string" ? data.id : "";
  if (/^[0-9a-f-]{36}$/i.test(id)) {
    void fetch(`${getApiBase()}/push/opened`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
      keepalive: true,
    }).catch(() => undefined);
  }
  const url = typeof data.url === "string" ? data.url : "";
  // В матче не уводим: тап по уведомлению не должен стоить партии.
  if (!url.startsWith("/") || url.startsWith("//")) return;
  if (document.body?.classList.contains("in-game")) return;
  if (window.location.pathname === url) return;
  window.location.href = url;
}

function wirePush(p: CapPush): void {
  if (pushWired) return;
  pushWired = true;
  void p.addListener("registration", (t: { value?: string }) => {
    const token = t?.value ?? "";
    if (!token) return flushToken(null);
    const prev = lsGet(FCM_TOKEN_KEY);
    lsSet(FCM_TOKEN_KEY, token);
    flushToken(token);
    // Токен сменился (переустановка данных, ротация FCM) — переподписываем
    // старые темы: новая строка на сервере, старая отвалится по UNREGISTERED.
    const topics = storedTopics();
    if (prev !== token && topics.length) {
      void import("./PushNotify")
        .then((m) => m.sendNativeSubscription(token, topics))
        .catch(() => undefined);
    }
  });
  void p.addListener("registrationError", () => flushToken(null));
  void p.addListener("pushNotificationActionPerformed", (a: {
    notification?: { data?: Record<string, unknown> };
  }) => onPushTap(a?.notification?.data ?? {}));
}

async function nativePushToken(ask: boolean): Promise<string | null> {
  const p = capPush();
  if (!p) return null;
  wirePush(p);
  try {
    let perm = (await p.checkPermissions()).receive;
    if (perm !== "granted" && ask && perm !== "denied") {
      perm = (await p.requestPermissions()).receive;
    }
    pushPerm = mapPerm(perm);
    if (perm !== "granted") return null;
    const got = new Promise<string | null>((res) => {
      tokenWaiters.push(res);
      setTimeout(() => res(null), 15_000);
    });
    await p.register();
    return await got;
  } catch (e) {
    console.warn("[push] FCM:", e);
    return null;
  }
}

/** Мост для PushNotify.ts + обновление подписки на старте. */
/** Старт пушей апки. prefix — транспорт на сервере: "fcm:" (Android) или
 *  "apns:" (iOS — Capacitor отдаёт там токен Apple, а не FCM). */
export function initNativePush(prefix: "fcm:" | "apns:"): void {
  const p = capPush();
  if (!p) return;
  wirePush(p);
  (window as unknown as { __terronNativePush?: unknown }).__terronNativePush = {
    prefix: () => prefix,
    state: () => pushPerm,
    token: (ask: boolean) => nativePushToken(ask),
    topics: () => storedTopics(),
    setTopics: (t: PushTopic[]) => lsSet(FCM_TOPICS_KEY, JSON.stringify(t)),
    currentToken: () => lsGet(FCM_TOKEN_KEY),
  };
  void (async () => {
    try {
      pushPerm = mapPerm((await p.checkPermissions()).receive);
    } catch {
      return;
    }
    // Подписан — освежаем токен и строку на сервере (last_seen, привязка к
    // аккаунту, если вошёл позже подписки). Без разрешения — ничего не спрашиваем.
    const topics = storedTopics();
    if (pushPerm !== "granted" || !topics.length) return;
    const token = await nativePushToken(false);
    if (!token) return;
    const m = await import("./PushNotify");
    await m.sendNativeSubscription(token, topics).catch(() => undefined);
  })();
}
