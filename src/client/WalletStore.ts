// terron 08.10: ОДИН ИСТОЧНИК БАЛАНСА ДЛЯ ВСЕГО САЙТА.
//
// Повод (разбор владельца 08.10): игроки не понимали, что баланс вообще можно
// пополнить — денег не было видно нигде, кроме шапки магазина. За 30 дней
// витрину пополнения открыли 337 человек, на пакет нажали 35. Теперь баланс
// живёт в шапке сайта (components/ui/navBalance.ts), а «не хватает алмазов»
// предлагает пополнение с точной нехваткой (TopupOffer.ts).
//
// Здесь только состояние и чистые правила; рисуют другие. Обновление:
// вход/выход, возврат на вкладку (не чаще раза в минуту), конец матча и любая
// операция в магазине (ShopPage кладёт сюда то, что и так получил).
import {
  getPayPacks,
  getWalletStatus,
  type PayPacks,
  type PtsPack,
  type WalletBalances,
} from "./Api";
import { isAndroidNativeHost, isIosNativeHost, ourPaymentsAllowed } from "./PayGate";

export const WALLET_EVENT = "terron-wallet-changed";
const REFRESH_EVERY_MS = 60_000;

let wallet: WalletBalances | null = null;
let packs: PayPacks | null = null;
let lastRefresh = 0;
let inflight: Promise<void> | null = null;
let started = false;

function emit(): void {
  window.dispatchEvent(new CustomEvent(WALLET_EVENT));
}

/** Текущий баланс; null — гость или ещё не загрузили. */
export function currentWallet(): WalletBalances | null {
  return wallet;
}

/** Положить свежий баланс, полученный кем-то другим (магазин, награда). */
export function setWallet(w: WalletBalances | null): void {
  const same =
    w === wallet ||
    (w !== null && wallet !== null && w.lts === wallet.lts && w.pts === wallet.pts);
  // Пришло больше алмазов (пополнение) — бонус первой покупки мог погаснуть.
  if (w && wallet && w.pts > wallet.pts) packs = null;
  wallet = w;
  lastRefresh = Date.now();
  if (!same) emit();
}

/** Перечитать баланс с сервера (дедуп параллельных вызовов). */
export function refreshWallet(): Promise<void> {
  if (inflight) return inflight;
  inflight = (async () => {
    const ws = await getWalletStatus();
    if (ws.wallet) setWallet(ws.wallet);
    else if (ws.signedOut) setWallet(null);
    // сбой сети — цифры не трогаем
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

/** Пакеты пополнения (раз за сессию; после покупки — forget). Только там,
 *  где своя платёжка разрешена (client/PayGate.ts), иначе null. */
export async function payPacks(): Promise<PayPacks | null> {
  if (!ourPaymentsAllowed()) return null;
  if (packs) return packs;
  const p = await getPayPacks();
  if (p?.enabled) {
    packs = p;
    emit(); // шапке нужен признак «первое пополнение ×2»
  }
  return packs;
}

/** Бонус и состав пакетов меняются после покупки — забыть кэш. */
export function forgetPayPacks(): void {
  packs = null;
}

/** Действует ли сейчас «первое пополнение в месяц ×N». Без загрузки — false. */
export function topupBonusActive(): boolean {
  return packs?.bonus === true && (packs.multiplier ?? 1) > 1;
}

/** Можно ли с этого хоста вести игрока в пополнение: наша платёжка или,
 *  в Android-апке с мостом, Google Play (terron 14.10 — без этого у баланса в
 *  апке не было «+», хотя витрина Google работает). Плагин проверяем прямо по
 *  window: AndroidApp грузится лениво и тянуть его в основной чанк незачем. */
export function topupAllowedHere(): boolean {
  if (ourPaymentsAllowed()) return true;
  const android = isAndroidNativeHost();
  // terron 14.10: и iOS-апка с плагином App Store (TerronStore).
  if (!android && !isIosNativeHost()) return false;
  try {
    const w = window as unknown as {
      Capacitor?: { Plugins?: { TerronNative?: unknown; TerronStore?: unknown } };
    };
    return android ? !!w.Capacitor?.Plugins?.TerronNative : !!w.Capacitor?.Plugins?.TerronStore;
  } catch {
    return false;
  }
}

/** Сколько ПТС реально придёт за пакет (с бонусом первой покупки). */
export function packYield(p: PtsPack, pay: PayPacks | null): number {
  const mult = pay?.bonus === true ? (pay.multiplier ?? 1) : 1;
  return p.pts * mult;
}

/**
 * Самый дешёвый пакет, который закрывает нехватку. Нехватка больше любого
 * пакета — самый крупный (лучше, чем ничего не предложить).
 */
export function nearestPack(
  pay: PayPacks | null,
  shortfall: number,
): PtsPack | null {
  const list = [...(pay?.packs ?? [])].sort((a, b) => a.pts - b.pts);
  if (list.length === 0) return null;
  return (
    list.find((p) => packYield(p, pay) >= shortfall) ?? list[list.length - 1]
  );
}

/** Цена пакета так, как её покажет витрина первым способом оплаты. */
export function packPriceLabel(p: PtsPack, pay: PayPacks | null): string {
  if (pay?.providers?.[0]?.id === "xsolla") {
    const x = p.xsollaPrice;
    if (x?.currency === "RUB") return `${x.amount.toLocaleString("ru-RU")} ₽`;
    const usd = x?.currency === "USD" ? x.amount : p.priceUsd;
    if (usd) return `$${usd.toFixed(2)}`;
  }
  return `${p.priceRub.toLocaleString("ru-RU")} ₽`;
}

/** Открыть магазин на вкладке (без перезагрузки; слушает ShopPage). */
export function openShop(tab: "topup" | "history" | "earn" | "catalog"): void {
  window.dispatchEvent(new CustomEvent("terron-open-shop", { detail: tab }));
}

/** Подписки на вход/выход и возврат на вкладку. Идемпотентно. */
export function startWalletStore(): void {
  if (started) return;
  started = true;
  window.addEventListener("terron-auth-changed", () => {
    forgetPayPacks();
    void refreshWallet();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (wallet === null) return; // гость — спрашивать нечего
    if (Date.now() - lastRefresh < REFRESH_EVERY_MS) return;
    void refreshWallet();
  });
}
