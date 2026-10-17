// terron 08.10: «НЕ ХВАТАЕТ АЛМАЗОВ» → СРАЗУ ПРЕДЛОЖЕНИЕ ПОПОЛНИТЬ.
//
// Было: красный тост «Недостаточно средств» — и всё. Это ровно тот момент,
// когда алмазы игроку нужны, а путь к пополнению (магазин → вкладка
// «Пополнить») он не знал (разбор владельца 08.10: из 337 открывших витрину
// за 30 дней на пакет нажали 35). Теперь окно называет нехватку, подбирает
// самый дешёвый пакет, который её закрывает, и ведёт прямо в пополнение.
//
// Там, где своя платёжка запрещена (площадки, апки — client/PayGate.ts),
// окна нет: прежний тост. Вести игрока платить мимо площадки нельзя.
import { html, render } from "lit";
import { coin } from "./components/ui/coin";
import { primeGiftLabel } from "./PrimeLabel";
import { toast } from "./Toast";
import { L } from "./Utils";
import {
  currentWallet,
  nearestPack,
  openShop,
  packPriceLabel,
  packYield,
  payPacks,
  refreshWallet,
  topupAllowedHere,
} from "./WalletStore";

let open = false;

/**
 * Предложить пополнение ПТС. `need` — сколько стоило действие (если известно):
 * тогда окно называет точную нехватку и подбирает пакет под неё.
 */
export async function offerTopup(need?: number): Promise<void> {
  if (!topupAllowedHere()) {
    toast(L("Не хватает алмазов", "Not enough diamonds"), "error");
    return;
  }
  if (open) return;
  open = true;
  try {
    await refreshWallet();
    const have = currentWallet()?.pts ?? 0;
    const shortfall = need !== undefined && need > have ? need - have : 0;
    const pay = await payPacks();
    const pack = nearestPack(pay, Math.max(1, shortfall));
    if (!pack) {
      // Витрина не ответила — хотя бы довести до вкладки пополнения.
      toast(L("Не хватает алмазов", "Not enough diamonds"), "error");
      openShop("topup");
      return;
    }
    const prime = primeGiftLabel(pack.primeDays ?? 0);
    const bonus = pay?.bonus === true && (pay.multiplier ?? 1) > 1;
    const go = await showDialog({
      need,
      have,
      shortfall,
      packPts: packYield(pack, pay),
      price: packPriceLabel(pack, pay),
      bonus: bonus ? (pay?.multiplier ?? 2) : 0,
      prime,
    });
    if (go) openShop("topup");
  } finally {
    open = false;
  }
}

function showDialog(o: {
  need?: number;
  have: number;
  shortfall: number;
  packPts: number;
  price: string;
  bonus: number;
  prime: string;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "topup-offer";
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:100001;display:flex;align-items:center;" +
      "justify-content:center;background:rgba(0,0,0,.55);backdrop-filter:blur(2px)";
    const close = (val: boolean) => {
      window.removeEventListener("keydown", onKey, true);
      overlay.remove();
      resolve(val);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") close(false);
      else if (ev.key === "Enter") close(true);
    };
    overlay.onclick = (e) => {
      if (e.target === overlay) close(false);
    };
    const n = (v: number) => v.toLocaleString("ru-RU");
    render(
      html`<div
        role="dialog"
        aria-modal="true"
        style="background:#fdfcf7;color:#2b2a24;border-radius:14px;padding:20px 22px;max-width:min(92vw,400px);box-shadow:0 20px 60px rgba(0,0,0,.5);font:500 14px/1.45 'Golos Text',system-ui,sans-serif"
      >
        <div
          style="font:700 18px/1.2 var(--t-display, 'Oswald', sans-serif);text-transform:uppercase;letter-spacing:.03em;margin-bottom:8px"
        >
          ${L("Не хватает алмазов", "Not enough diamonds")}
        </div>
        ${o.need !== undefined && o.shortfall > 0
          ? html`<div style="margin-bottom:12px">
              ${L("Нужно", "Needed")} <b>${n(o.need)}</b> ${coin("pts", 14)},
              ${L("у тебя", "you have")} <b>${n(o.have)}</b> —
              ${L("не хватает", "short by")}
              <b style="color:#b3261e">${n(o.shortfall)}</b> ${coin("pts", 14)}
            </div>`
          : html`<div style="margin-bottom:12px">
              ${L("У тебя", "You have")} <b>${n(o.have)}</b> ${coin("pts", 14)}
            </div>`}
        <div
          style="display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid rgba(0,0,0,.15);border-radius:10px;background:#f3eedd;margin-bottom:6px"
        >
          <div style="font:700 20px/1 var(--t-display, 'Oswald', sans-serif)">
            ${n(o.packPts)} ${coin("pts", 18)}
          </div>
          <div style="flex:1;min-width:0;font-size:13px;opacity:.8">
            ${o.shortfall > 0
              ? L("закроет нехватку", "covers the gap")
              : L("самый доступный пакет", "the cheapest pack")}
            ${o.prime
              ? html`<div style="color:#3a7d44;font-weight:600">${o.prime}</div>`
              : ""}
          </div>
          <div style="font-weight:700;white-space:nowrap">${o.price}</div>
        </div>
        ${o.bonus > 0
          ? html`<div style="font-size:12.5px;color:#b3261e;font-weight:600;margin-bottom:6px">
              ${L(
                `Первое пополнение в этом месяце — алмазов ×${o.bonus}`,
                `First top-up this month — ×${o.bonus} diamonds`,
              )}
            </div>`
          : ""}
        <div style="font-size:12px;opacity:.6;margin-bottom:14px">
          ${L(
            "Алмазы идут на скины, ульты и правки скинов. Пакеты — во вкладке «Пополнить» магазина.",
            "Diamonds buy skins, ultimates and skin edits. Packs live in the store's «Top up» tab.",
          )}
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end">
          <button
            data-act="cancel"
            style="padding:8px 16px;border:none;border-radius:9px;cursor:pointer;font-weight:700;background:#e7e1cf;color:#2b2a24"
          >
            ${L("Не сейчас", "Not now")}
          </button>
          <button
            data-act="go"
            style="padding:8px 16px;border:none;border-radius:9px;cursor:pointer;font-weight:700;background:#2b2a24;color:#fdfcf7"
          >
            ${L("Пополнить", "Top up")}
          </button>
        </div>
      </div>`,
      overlay,
    );
    overlay
      .querySelector<HTMLButtonElement>('[data-act="cancel"]')!
      .addEventListener("click", () => close(false));
    const go = overlay.querySelector<HTMLButtonElement>('[data-act="go"]')!;
    go.addEventListener("click", () => close(true));
    window.addEventListener("keydown", onKey, true);
    document.body.appendChild(overlay);
    go.focus();
  });
}
