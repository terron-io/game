// terron 07.10 (Android 1.0.33): связка веб-клиента с нативным плагином
// TerronNative (android-native/, код закрытый). Всё здесь — no-op вне нашей
// Android-апки с мостом: на сайте, в iOS и в старой оболочке без плагина
// `plugin()` пустой, и ни одна функция ничего не делает.
//
//   • страна Google Play → PlayCountry (RU → Pally, иначе Google Play Billing);
//   • покупка: окно Google → POST /gp/play/claim (сервер проверяет у Google и
//     гасит) — клиент ничего не начисляет сам;
//   • добор непогашенных покупок при открытии витрины;
//   • отзыв в Play и предложение обновиться — по правилам с сервера
//     (/app/android/config), без пересборки апки;
//   • счётчик смертей процесса отрисовки (MainActivity) → хелс.
import { getApiBase } from "./Api";
import { getAuthHeader } from "./Auth";
import { clientPlatform } from "./Analytics";
import { setHapticsDisabled } from "./Haptics";
import { reportHealth } from "./Health";
import { initNativePush } from "./NativePush";
import { payHostHeaders } from "./PayGate";
import { platformAuthHeaders } from "./PlatformContext";
import { setPlayCountry } from "./PlayCountry";

export interface PlayProduct {
  sku: string;
  price: string;
  micros: number;
  currency: string;
}

interface NativePurchase {
  skus: string[];
  token: string;
  orderId: string | null;
  /** 1 — оплачено, 2 — ожидает оплаты */
  state: number;
}

interface TerronNative {
  billingCountry(): Promise<{ country: string | null }>;
  products(o: { skus: string[] }): Promise<{ products: PlayProduct[]; code: number }>;
  purchase(o: { sku: string; accountTag: string }): Promise<{
    status: "ok" | "canceled" | "owned" | "error";
    code: number;
    purchases?: NativePurchase[];
  }>;
  pendingPurchases(): Promise<{ purchases: NativePurchase[] }>;
  requestReview(): Promise<{ shown: boolean }>;
  checkUpdate(): Promise<{ available: boolean; versionCode?: number; stalenessDays?: number }>;
  startUpdate(): Promise<{ started: boolean }>;
  openExternal(o: { url: string }): Promise<void>;
  renderGoneInfo(): Promise<{ count: number; at: number; crash: boolean; pending: boolean }>;
  googleSignIn(o: { serverClientId: string }): Promise<{
    status: "ok" | "canceled" | "error";
    idToken?: string;
    error?: string;
  }>;
}

function plugin(): TerronNative | null {
  try {
    const p = (
      window as unknown as {
        Capacitor?: { Plugins?: { TerronNative?: TerronNative } };
      }
    ).Capacitor?.Plugins?.TerronNative;
    return p ?? null;
  } catch {
    return null;
  }
}

/** Наша Android-апка с нативным плагином (а не сайт и не старая оболочка). */
export function androidNativeApp(): boolean {
  try {
    return clientPlatform() === "native-android" && plugin() !== null;
  } catch {
    return false;
  }
}

/** Спросить страну у Google (без кэша между запусками — так велит Google). */
export async function refreshPlayCountry(): Promise<string | null> {
  const p = plugin();
  if (!p || !androidNativeApp()) return null;
  try {
    const { country } = await p.billingCountry();
    setPlayCountry(country);
    return country;
  } catch {
    // Play недоступен (нет сервисов Google, не вошёл в Play): страна неизвестна →
    // Pally не показываем (иностранцу её показывать нельзя).
    setPlayCountry(null);
    return null;
  }
}

export async function playProducts(skus: string[]): Promise<PlayProduct[]> {
  const p = plugin();
  if (!p) return [];
  try {
    return (await p.products({ skus })).products ?? [];
  } catch {
    return [];
  }
}

export interface PlayClaim {
  credited: boolean;
  pts: number;
  sku: string;
  /** Покупка ждёт оплаты (наличные/перевод) — придёт позже, добором. */
  pending?: boolean;
  refused?: string;
}

async function claim(sku: string, purchaseToken: string): Promise<PlayClaim> {
  try {
    const r = await fetch(getApiBase() + "/gp/play/claim", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: await getAuthHeader(),
        ...payHostHeaders(),
        ...platformAuthHeaders(),
      },
      credentials: "include",
      body: JSON.stringify({ sku, purchaseToken }),
    });
    if (r.status === 202) return { credited: false, pts: 0, sku, pending: true };
    const j = (await r.json().catch(() => ({}))) as {
      credited?: boolean;
      pts?: number;
      error?: unknown;
    };
    if (!r.ok) {
      return { credited: false, pts: 0, sku, refused: `${r.status} ${String(j.error ?? "")}`.trim() };
    }
    return { credited: !!j.credited, pts: Number(j.pts ?? 0), sku };
  } catch {
    return { credited: false, pts: 0, sku, refused: "network" };
  }
}

async function claimAll(list: NativePurchase[]): Promise<PlayClaim[]> {
  const out: PlayClaim[] = [];
  for (const pu of list) {
    const sku = pu.skus[0];
    if (!sku || !pu.token) continue;
    out.push(await claim(sku, pu.token));
  }
  return out;
}

export type PlayBuyResult =
  | { status: "canceled" | "error" | "unavailable" }
  | { status: "done"; claims: PlayClaim[] };

/** Окно оплаты Google → зачисление сервером. */
export async function playBuy(sku: string, accountTag: string): Promise<PlayBuyResult> {
  const p = plugin();
  if (!p) return { status: "unavailable" };
  try {
    const r = await p.purchase({ sku, accountTag });
    if (r.status === "canceled") return { status: "canceled" };
    if (r.status === "owned") {
      // Прошлая покупка не погашена — добираем её, тот же пакет станет доступен.
      return { status: "done", claims: await recoverPlayPurchases() };
    }
    if (r.status !== "ok" || !r.purchases) return { status: "error" };
    return { status: "done", claims: await claimAll(r.purchases) };
  } catch {
    return { status: "error" };
  }
}

/** Оплаченные, но не зачисленные (claim не дошёл / апку закрыли). Идемпотентно. */
export async function recoverPlayPurchases(): Promise<PlayClaim[]> {
  const p = plugin();
  if (!p) return [];
  try {
    const { purchases } = await p.pendingPurchases();
    return await claimAll((purchases ?? []).filter((x) => x.state === 1));
  } catch {
    return [];
  }
}

/** Pally для РФ: системный браузер, а не WebView апки. */
/**
 * terron 07.10: вход через Google в апке — Credential Manager выдаёт ID-токен,
 * выписанный на наш веб-клиент (serverClientId); дальше тот же POST /auth/google,
 * что и на сайте. null — игрок отменил, аккаунтов Google нет или сбой.
 */
export async function googleIdToken(serverClientId: string): Promise<string | null> {
  const p = plugin();
  if (!p || !androidNativeApp()) return null;
  try {
    const r = await p.googleSignIn({ serverClientId });
    if (r.status === "ok" && r.idToken) return r.idToken;
    if (r.status === "error") console.warn("[android] google sign-in:", r.error);
    return null;
  } catch (e) {
    console.warn("[android] google sign-in failed", e);
    return null;
  }
}

export async function openExternal(url: string): Promise<boolean> {
  const p = plugin();
  if (!p) return false;
  try {
    await p.openExternal({ url });
    return true;
  } catch {
    return false;
  }
}

// ---- правила с сервера ------------------------------------------------------

interface AndroidConfig {
  review: {
    enabled: boolean;
    minMatches: number;
    afterWin: boolean;
    minAppDays: number;
    cooldownDays: number;
    maxAsks: number;
    sampleRate: number;
  };
  update: { promptStalenessDays: number };
  haptics: { enabled: boolean };
}

let config: AndroidConfig | null = null;

async function loadConfig(): Promise<AndroidConfig | null> {
  try {
    const r = await fetch(getApiBase() + "/app/android/config");
    if (!r.ok) return null;
    config = (await r.json()) as AndroidConfig;
    return config;
  } catch {
    return null;
  }
}

const STATE_KEY = "terron_android_state";

interface LocalState {
  firstRunAt: number;
  matches: number;
  asks: number;
  lastAskAt: number;
  /** Устойчивое число 0..1 на установку — для доли раската sampleRate. */
  bucket: number;
}

function readState(now: number): LocalState {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<LocalState>;
      if (typeof s.firstRunAt === "number") {
        return {
          firstRunAt: s.firstRunAt,
          matches: Number(s.matches ?? 0),
          asks: Number(s.asks ?? 0),
          lastAskAt: Number(s.lastAskAt ?? 0),
          bucket: typeof s.bucket === "number" ? s.bucket : Math.random(),
        };
      }
    }
  } catch {
    /* битое хранилище — начнём заново */
  }
  return { firstRunAt: now, matches: 0, asks: 0, lastAskAt: 0, bucket: Math.random() };
}

function writeState(s: LocalState): void {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(s));
  } catch {
    /* без хранилища просто не попросим отзыв */
  }
}

const DAY = 86_400_000;

/** Пора ли просить отзыв (чистая функция — под тест). */
export function reviewDue(
  rules: AndroidConfig["review"],
  s: LocalState,
  won: boolean,
  now: number,
): boolean {
  if (!rules.enabled) return false;
  if (s.bucket >= rules.sampleRate) return false;
  if (s.asks >= rules.maxAsks) return false;
  if (rules.afterWin && !won) return false;
  if (s.matches < rules.minMatches) return false;
  if (now - s.firstRunAt < rules.minAppDays * DAY) return false;
  if (s.lastAskAt > 0 && now - s.lastAskAt < rules.cooldownDays * DAY) return false;
  return true;
}

/** Исход матча — счётчик и, если правила велят, окно оценки Play. */
export function noteMatchEnd(outcome: string): void {
  if (!androidNativeApp()) return;
  const now = Date.now();
  const s = readState(now);
  const finished = outcome === "won" || outcome === "lost" || outcome === "died";
  if (finished) s.matches += 1;
  const won = outcome === "won";
  const rules = config?.review;
  if (rules && reviewDue(rules, s, won, now)) {
    s.asks += 1;
    s.lastAskAt = now;
    writeState(s);
    // Пауза: окно поверх экрана победы, а не поверх салюта первой секунды.
    window.setTimeout(() => {
      void plugin()
        ?.requestReview()
        .then((r) => reportHealth("android_review_asked", r.shown ? "flow" : "fail", { matches: s.matches }))
        .catch(() => undefined);
    }, 2500);
    return;
  }
  writeState(s);
}

interface CapApp {
  addListener(
    ev: "backButton",
    cb: (e: { canGoBack: boolean }) => void,
  ): Promise<unknown> | unknown;
  minimizeApp(): Promise<void>;
}

/**
 * Кнопка «назад» Android (жалобы беты: «назад» выкидывал из матча). Пока есть
 * свой обработчик, Capacitor поведение по умолчанию не применяет.
 *   • в матче — ничего: случайный жест не должен стоить партии (выход — меню);
 *   • есть куда вернуться — шаг назад по истории (страницы и окна сайта на ней);
 *   • на главной — свернуть апку, а не закрыть.
 */
function wireBackButton(): void {
  const app = (
    window as unknown as { Capacitor?: { Plugins?: { App?: CapApp } } }
  ).Capacitor?.Plugins?.App;
  if (!app) return;
  void app.addListener("backButton", ({ canGoBack }) => {
    if (document.body?.classList.contains("in-game")) return;
    if (canGoBack || window.location.pathname !== "/") {
      window.history.back();
      return;
    }
    void app.minimizeApp();
  });
}

/** Старт апки: страна, правила, обновление, сводка о смерти отрисовки. */
export async function initAndroidApp(): Promise<void> {
  if (!androidNativeApp()) return;
  const p = plugin()!;
  wireBackButton();
  initNativePush("fcm:");
  writeState(readState(Date.now()));
  void refreshPlayCountry();
  const cfg = await loadConfig();
  if (cfg) setHapticsDisabled(!cfg.haptics.enabled);
  try {
    const g = await p.renderGoneInfo();
    if (g.pending) {
      reportHealth("android_render_gone", g.crash ? "crash" : "killed", {
        count: g.count,
        ago: Math.round((Date.now() - g.at) / 1000),
      });
    }
  } catch {
    /* старый плагин */
  }
  try {
    const u = await p.checkUpdate();
    const need = cfg?.update.promptStalenessDays ?? 2;
    if (u.available && (u.stalenessDays ?? 0) >= need) await p.startUpdate();
  } catch {
    /* нет Play — нет обновлений */
  }
}
