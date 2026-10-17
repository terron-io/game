// terron: единый источник правды по офлайн-состоянию клиента + событие смены.
// Используется, чтобы: (1) показать предупреждение «офлайн — без наград» в
// одиночной игре, (2) погасить мультиплеер (он всё равно требует сервер),
// (3) подсветить недоступные офлайн карты.

export const OFFLINE_CHANGE_EVENT = "terron-offline-change";

// terron: navigator.onLine ВРЁТ (Windows + виртуальные адаптеры: браузер считает
// себя офлайн при живой сети) → у игроков лобби форсилось в «Оффлайн», а
// Приватно/Публично дизейблились («онлайн нельзя», жалобы 16.07). Лечим
// доказательством жизни: лобби-сокет репортит фактический трафик
// (reportNetworkAlive) — если он свежий, мы ОНЛАЙН, что бы ни думал браузер.
// Настоящий офлайн ловится по старению отметки (сокет молчит > окна).
let lastNetworkAliveAt = 0;
const NETWORK_ALIVE_WINDOW_MS = 15_000;

export function isOffline(): boolean {
  if (typeof navigator === "undefined" || navigator.onLine !== false) {
    return false;
  }
  return Date.now() - lastNetworkAliveAt > NETWORK_ALIVE_WINDOW_MS;
}

/** Зовётся из живых сетевых каналов (лобби-сокет) при реальном трафике. */
export function reportNetworkAlive(): void {
  const wasOffline = isOffline();
  lastNetworkAliveAt = Date.now();
  // navigator.onLine=false, но трафик пошёл → мнение isOffline() сменилось,
  // будим подписчиков (GameModeSelector, HostLobbyModal), как при событии online.
  if (wasOffline && typeof window !== "undefined" && isOffline() === false) {
    window.dispatchEvent(
      new CustomEvent(OFFLINE_CHANGE_EVENT, { detail: { offline: false } }),
    );
    // Телеметрия: сколько игроков реально ловят враньё navigator.onLine
    // (класс бага «онлайн нельзя» 16.07). Динамический импорт — разрыв цикла
    // Offline ← LobbySocket и нулевая цена на здоровом пути.
    void import("./Health").then(({ reportHealth }) =>
      reportHealth("online_lie"),
    );
  }
}

// terron: карты, ВШИТЫЕ в нативный офлайн-бандл (scripts/build-offline-bundle.sh).
// В апке это локальные файлы → фетчатся офлайн, даже если их нет в MapCache.
// Ключ — lowercase-имя папки карты (как folderOf / mapKey.toLowerCase()).
declare const __OFFLINE_MAPS__: string | undefined;

const DEFAULT_OFFLINE_MAPS = [
  "world",
  "europe",
  "northamerica",
  "southamerica",
  "asia",
  "africa",
  "japan",
];

// terron 07.10: список задаёт сборка (OFFLINE_MAPS, через запятую) — Android
// шипит одну карту, iOS семь. Он ОБЯЗАН совпадать с прунингом в
// build-offline-bundle.sh: иначе офлайн предложим карту, файлов которой нет.
export function offlineMapsFrom(raw: string | undefined): string[] {
  const list = (raw ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z0-9_]+$/.test(s));
  return list.length > 0 ? list : DEFAULT_OFFLINE_MAPS;
}

export const BUNDLED_OFFLINE_MAPS = new Set(
  offlineMapsFrom(
    typeof __OFFLINE_MAPS__ === "string" ? __OFFLINE_MAPS__ : undefined,
  ),
);

// Доступна ли карта офлайн за счёт вшитого бандла.
// ⚠️ Наборов ДВА, и путать их нельзя: в мобильной апке вшиты 7 карт (там лимит
// на вес приложения), в десктопной обёртке (Steam) — ВСЕ, и она сообщает об этом
// сама (`terronDesktop.bundledMaps === "all"`, см. desktop/preload.js). Спрашивать
// у клиента, «а какая тут платформа», второй раз незачем — источник один.
export function isBundledOfflineMap(key: string): boolean {
  try {
    const w = window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
      terronDesktop?: { bundledMaps?: string };
    };
    if (w.terronDesktop?.bundledMaps === "all") return true;
    return !!w.Capacitor?.isNativePlatform?.() && BUNDLED_OFFLINE_MAPS.has(key);
  } catch {
    return false;
  }
}

if (typeof window !== "undefined") {
  const emit = () =>
    window.dispatchEvent(
      new CustomEvent(OFFLINE_CHANGE_EVENT, {
        detail: { offline: isOffline() },
      }),
    );
  window.addEventListener("online", emit);
  window.addEventListener("offline", emit);
}

/** Подписаться на смену онлайн/офлайн. Возвращает функцию отписки. */
export function onOfflineChange(cb: (offline: boolean) => void): () => void {
  const handler = () => cb(isOffline());
  window.addEventListener(OFFLINE_CHANGE_EVENT, handler);
  return () => window.removeEventListener(OFFLINE_CHANGE_EVENT, handler);
}
