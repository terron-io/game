// terron 08.10: БАЛАНС В ШАПКЕ САЙТА — одна плитка (стиль .t-balance-chip, как
// в шапке магазина): число ведёт в историю начислений, «+» — в пополнение.
//
// Повод: денег не было видно нигде, кроме магазина, и игроки не догадывались,
// что алмазы вообще можно пополнить (разбор владельца 08.10). Данные — из
// WalletStore (одна цифра на весь сайт); плитки нет у гостя и пока баланс
// не загружен.
import { html, TemplateResult } from "lit";
import { L } from "../../Utils";
import {
  currentWallet,
  openShop,
  topupAllowedHere,
  topupBonusActive,
} from "../../WalletStore";
import { coin } from "./coin";

export function navBalance(opts: { compact?: boolean } = {}): TemplateResult | "" {
  const w = currentWallet();
  if (!w) return "";
  const n = (v: number) => v.toLocaleString("ru-RU");
  const canTopup = topupAllowedHere();
  const bonus = canTopup && topupBonusActive();
  const plusTitle = bonus
    ? L(
        "Пополнить алмазы — первое пополнение в этом месяце ×2",
        "Top up diamonds — first top-up this month is ×2",
      )
    : L("Пополнить алмазы", "Top up diamonds");
  return html`<span class="t-balance t-balance-chip nav-balance">
    <button
      title=${L("История начислений", "Balance history")}
      @click=${() => openShop("history")}
    >
      ${opts.compact
        ? ""
        : html`<span class="nav-balance-part">${coin("lts", 15)} ${n(w.lts)}</span>`}
      <span class="nav-balance-part">${coin("pts", 15)} ${n(w.pts)}</span>
    </button>
    ${canTopup
      ? html`<button
          class="t-balance-plus"
          title=${plusTitle}
          aria-label=${plusTitle}
          @click=${() => openShop("topup")}
        >
          +${bonus ? html`<span class="nav-balance-x2">×2</span>` : ""}
        </button>`
      : ""}
  </span>`;
}
