// terron 14.10 (требование владельца: «загрузка везде, где может быть ожидание
// ответа сервера»). ОДИН механизм на весь клиент, а не крутилка у каждой кнопки:
// перехватываем fetch и, если запрос к нашему серверу висит дольше BUSY_DELAY_MS,
// показываем крутилку по центру экрана. Ответ пришёл (или упал) —
// крутилка гаснет. Фоновые опросы и телеметрию не считаем: игрок их не ждёт,
// иначе крутилка мигала бы постоянно.
//
// Отдельные долгие действия (покупка в App Store/Google Play) по-прежнему
// рисуют свой экран ожидания поверх — крутилка этому не мешает.

/** Сколько запрос должен висеть, чтобы мы показали крутилку (быстрые не мигают). */
export const BUSY_DELAY_MS = 300;
/** Раз показали — держим не меньше, иначе мелькание. */
const MIN_VISIBLE_MS = 250;

/** Фон: опросы, телеметрия, счётчики. Игрок этого не ждёт. */
const BACKGROUND_RE =
  /\/(lobbies\/public|traffic\/|client\/health|push\/event|pay\/event|lobby\/event|referral\/event|stats\/games24h|me\/presence|realtime\/token|news\.json|cosmetics\.json|online|ios\/report|me\/friends\/lobbies|guest\/progress|version|me\/daily|me\/rewards\/claim|me\/friends\/claim|auth\/refresh)(\b|$|\?)/;

/** Ждёт ли игрок этот запрос: наш API или HTTP-ручки игрового сервера, кроме фона. */
export function isUserFacingRequest(url: string, base: string): boolean {
  let u: URL;
  try {
    u = new URL(url, base);
  } catch {
    return false;
  }
  const ours = u.hostname.startsWith("api.") || /^\/w\d+\/api\//.test(u.pathname);
  if (!ours) return false;
  return !BACKGROUND_RE.test(u.pathname + u.search);
}

let pending = 0;
let showTimer: ReturnType<typeof setTimeout> | null = null;
let shownAt = 0;
let bar: HTMLDivElement | null = null;

function ensureBar(): HTMLDivElement {
  if (bar && bar.isConnected) return bar;
  if (!document.getElementById("terron-net-busy-style")) {
    const st = document.createElement("style");
    st.id = "terron-net-busy-style";
    // terron 14.10 (владелец: «должно крутиться перед лицом», полоса не годится):
    // крутилка ПО ЦЕНТРУ экрана. Клики не перехватывает — ожидание не должно
    // блокировать интерфейс, оно только показывает, что запрос идёт.
    st.textContent =
      "@keyframes terron-net-busy{to{transform:rotate(360deg)}}" +
      "#terron-net-busy{position:fixed;left:50%;top:50%;width:64px;height:64px;margin:-32px 0 0 -32px;" +
      "z-index:2147483000;pointer-events:none;opacity:0;transition:opacity .15s;" +
      "background:rgba(28,27,23,.82);border-radius:14px;box-shadow:0 6px 24px rgba(0,0,0,.35);" +
      "display:flex;align-items:center;justify-content:center}" +
      "#terron-net-busy.on{opacity:1}" +
      "#terron-net-busy>i{display:block;width:30px;height:30px;border-radius:50%;" +
      "border:3px solid rgba(255,255,255,.25);border-top-color:#fff;" +
      "animation:terron-net-busy .8s linear infinite}";
    document.head.appendChild(st);
  }
  bar = document.createElement("div");
  bar.id = "terron-net-busy";
  bar.setAttribute("aria-hidden", "true");
  bar.appendChild(document.createElement("i"));
  document.body.appendChild(bar);
  return bar;
}

function begin(): void {
  pending++;
  if (pending === 1 && showTimer === null && !bar?.classList.contains("on")) {
    showTimer = setTimeout(() => {
      showTimer = null;
      if (pending > 0) {
        ensureBar().classList.add("on");
        shownAt = Date.now();
      }
    }, BUSY_DELAY_MS);
  }
}

function end(): void {
  pending = Math.max(0, pending - 1);
  if (pending > 0) return;
  if (showTimer !== null) {
    clearTimeout(showTimer);
    showTimer = null;
  }
  if (bar?.classList.contains("on")) {
    const left = Math.max(0, MIN_VISIBLE_MS - (Date.now() - shownAt));
    setTimeout(() => {
      if (pending === 0) bar?.classList.remove("on");
    }, left);
  }
}

let installed = false;
/** Подменить fetch один раз за страницу. */
export function installNetBusy(): void {
  if (installed || typeof window === "undefined" || typeof window.fetch !== "function") return;
  installed = true;
  const orig = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    let url = "";
    try {
      url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    } catch {
      /* ignore */
    }
    // keepalive — уходящие при закрытии страницы отчёты, их никто не ждёт.
    if (init?.keepalive || !isUserFacingRequest(url, location.href)) return orig(input, init);
    begin();
    return orig(input, init).finally(end);
  }) as typeof window.fetch;
}

/** Только для тестов. */
export function __netBusyState(): { pending: number; visible: boolean } {
  return { pending, visible: !!bar?.classList.contains("on") };
}
