import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { assetUrl } from "../../../core/AssetUrls";
import { EventBus } from "../../../core/EventBus";
import { Gold } from "../../../core/game/Game";
import { GameUpdateType } from "../../../core/game/GameUpdates";
import { GameView } from "../../../core/game/GameView";
import { UserSettings } from "../../../core/game/UserSettings";
import { ClientID } from "../../../core/Schemas";
import { Controller } from "../../Controller";
import { AttackRatioEvent } from "../../InputHandler";
import { UIState } from "../../UIState";
import {
  renderNumber,
  renderSignedNumber,
  renderTroops,
} from "../../Utils";
const goldCoinIcon = assetUrl("images/GoldCoinIcon.svg");
const soldierIcon = assetUrl("images/SoldierIcon.svg");
const swordIcon = assetUrl("images/SwordIcon.svg");

/**
 * terron 12.09: доля атаки подкрашивается по риску — решение владельца после
 * теста, где он две минуты атаковал на 1 % и решил, что «не может расти»:
 *  • меньше 5 % — красный: атака почти ничего не отправляет;
 *  • больше 50 % — жёлтый: заметно оголяешь тыл;
 *  • больше 70 % — красный, как было.
 * Одна функция на обе раскладки (десктоп и телефон) — раньше порог «> 0.7» был
 * записан в пяти местах.
 */
export type AttackRatioTone = "low" | "normal" | "high" | "max";
export function attackRatioTone(ratio: number): AttackRatioTone {
  if (ratio > 0.7) return "max";
  if (ratio > 0.5) return "high";
  // 5 % включительно (владелец 13.09). Ползунок шагает целыми процентами,
  // сравниваем по ним — 0.05 в float мог прийти как 0.05000000000000001.
  if (Math.round(ratio * 100) <= 5) return "low";
  return "normal";
}
const ATTACK_TONE_BADGE: Record<AttackRatioTone, string> = {
  low: "border-red-500 text-red-400",
  normal: "border-gray-600 text-white",
  high: "border-yellow-400 text-yellow-300",
  max: "border-red-500 text-red-400",
};
const ATTACK_TONE_ACCENT: Record<AttackRatioTone, string> = {
  low: "accent-red-500",
  normal: "accent-aquarius",
  high: "accent-yellow-400",
  max: "accent-red-500",
};
const ATTACK_TONE_TEXT: Record<AttackRatioTone, string> = {
  low: "text-red-400",
  normal: "text-white",
  high: "text-yellow-300",
  max: "text-red-400",
};

@customElement("control-panel")
export class ControlPanel extends LitElement implements Controller {
  public game: GameView;
  public clientID: ClientID;
  public eventBus: EventBus;
  public uiState: UIState;

  // terron: один инстанс — читаем дефолт в init() и персистим живые изменения
  // ползунка обратно (см. onAttackRatioChange), чтобы % атаки сохранялся между
  // играми/вкладками (localStorage-ключ settings.attackRatio).
  private userSettings = new UserSettings();

  @state()
  private attackRatio: number = 0.2;

  @state()
  private _maxTroops: number;

  @state()
  private troopRate: number;

  @state()
  private _troops: number;

  @state()
  private _isVisible = false;

  @state()
  private _gold: Gold;

  @state()
  private _attackingTroops: number = 0;

  @state()
  private _goldGain: bigint | null = null;
  @state()
  private _goldGainPulseId: number = 0;
  private _goldGainTimeoutId: ReturnType<typeof setTimeout> | null = null;

  private _troopRateIsIncreasing: boolean = true;

  private _lastTroopIncreaseRate: number;

  // terron: приток населения от Мин правды. ultStats().stolenGained — кумулятивный
  // счётчик переманенного; министерство даёт «лампой» раз в секунду, поэтому
  // усредняем прибавку по скользящему ~3с окну и вливаем в «+X/с» роста населения.
  private _ministryRate = 0;
  private _stolenHist: { t: number; v: number }[] = [];

  // Показываемый прирост населения = базовый рост + приток министерства.
  private get shownTroopRate(): number {
    return this.troopRate + this._ministryRate;
  }

  init() {
    this.attackRatio = this.userSettings.attackRatio();
    this.uiState.attackRatio = this.attackRatio;
    this.eventBus.on(AttackRatioEvent, (event) => {
      let newAttackRatio = this.attackRatio + event.attackRatio / 100;

      if (newAttackRatio < 0.01) {
        newAttackRatio = 0.01;
      }

      if (newAttackRatio > 1) {
        newAttackRatio = 1;
      }

      if (newAttackRatio === 0.11 && this.attackRatio === 0.01) {
        // If we're changing the ratio from 1%, then set it to 10% instead of 11% to keep a consistency
        newAttackRatio = 0.1;
      }

      this.attackRatio = newAttackRatio;
      this.onAttackRatioChange(this.attackRatio);
    });
  }

  // terron perf (Р1): 5 Lit-рендеров/с вместо 10 — глаз разницы в цифрах
  // золота/войск не видит, main-поток разгружается (особенно мобила).
  getTickIntervalMs(): number {
    return 200;
  }

  tick() {
    if (!this._isVisible && !this.game.inSpawnPhase()) {
      this.setVisibile(true);
    }

    const player = this.game.myPlayer();
    if (player === null || !player.isAlive()) {
      this.setVisibile(false);
      return;
    }

    this.updateTroopIncrease();

    this._maxTroops = this.game.config().maxTroops(player);
    this._gold = player.gold();
    this._troops = player.troops();
    this._attackingTroops = player
      .outgoingAttacks()
      .map((a) => a.troops)
      .reduce((a, b) => a + b, 0);
    this.troopRate = this.game.config().troopIncreaseRate(player) * 10;
    this.updateMinistryRate(player);

    const updates = this.game.updatesSinceLastTick();
    if (updates) {
      const myID = player.id();
      const bonusEvents = updates[GameUpdateType.BonusEvent];
      if (bonusEvents) {
        for (const ev of bonusEvents) {
          if (ev.player === myID && ev.gold > 0) {
            this.addGoldGain(BigInt(ev.gold));
          }
        }
      }
      const conquestEvents = updates[GameUpdateType.ConquestEvent];
      if (conquestEvents) {
        for (const ev of conquestEvents) {
          if (ev.conquerorId === myID && ev.gold > 0n) {
            this.addGoldGain(ev.gold);
          } else if (ev.shares) {
            // terron: моя доля за «шаринг» тоже в индикатор прироста золота
            const mine = ev.shares.find((s) => s.id === myID);
            if (mine && mine.gold > 0n) this.addGoldGain(mine.gold);
          }
        }
      }
      const donateEvents = updates[GameUpdateType.DonateEvent];
      if (donateEvents) {
        for (const ev of donateEvents) {
          if (
            ev.donationType === "gold" &&
            ev.recipientId === myID &&
            ev.amount > 0n
          ) {
            this.addGoldGain(ev.amount);
          }
        }
      }
    }

    this.requestUpdate();
  }

  // Last-wins: when multiple gold events arrive in one tick, the pip shows
  // only the most recent amount (not a sum) — each gain restarts the pulse.
  private addGoldGain(amount: bigint) {
    this._goldGain = amount;
    this._goldGainPulseId++;
    if (this._goldGainTimeoutId !== null) {
      clearTimeout(this._goldGainTimeoutId);
    }
    this._goldGainTimeoutId = setTimeout(() => {
      this._goldGain = null;
      this._goldGainTimeoutId = null;
      this.requestUpdate();
    }, 2000);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._goldGainTimeoutId !== null) {
      clearTimeout(this._goldGainTimeoutId);
      this._goldGainTimeoutId = null;
    }
  }

  private updateTroopIncrease() {
    const player = this.game?.myPlayer();
    if (player === null) return;
    const troopIncreaseRate = this.game.config().troopIncreaseRate(player);
    this._troopRateIsIncreasing =
      troopIncreaseRate >= this._lastTroopIncreaseRate;
    this._lastTroopIncreaseRate = troopIncreaseRate;
  }

  // Приток населения от Мин правды в войск/с (усреднение по ~3с окну кумулятивного
  // stolenGained). Нет министерства → stolenGained не растёт → rate затухает к 0.
  private updateMinistryRate(
    player: NonNullable<ReturnType<GameView["myPlayer"]>>,
  ): void {
    const stolen = player.ultStats().stolenGained;
    const now = Date.now();
    this._stolenHist.push({ t: now, v: stolen });
    const cutoff = now - 3000;
    while (this._stolenHist.length > 2 && this._stolenHist[0].t < cutoff) {
      this._stolenHist.shift();
    }
    const first = this._stolenHist[0];
    const span = (now - first.t) / 1000;
    this._ministryRate =
      span > 0.5 ? Math.max(0, (stolen - first.v) / span) : 0;
  }

  onAttackRatioChange(newRatio: number) {
    // ⚠️ 01.09 (боевой хелс, «this.uiState is undefined» у ползунка атаки):
    // элемент живёт в index.html и может принять ввод РАНЬШЕ, чем GameRenderer
    // раздал слоям uiState. Раньше это роняло обработчик — ползунок замирал
    // прямо под пальцем. Потерять тут нечего: доля хранится и в самом слое, и в
    // настройках, а init() перепишет uiState, как только он появится.
    if (this.uiState !== undefined) this.uiState.attackRatio = newRatio;
    // terron: запоминаем последний выбранный % атаки → дефолт следующей игры/вкладки.
    this.userSettings.setAttackRatio(newRatio);
  }

  setVisibile(visible: boolean) {
    this._isVisible = visible;
    this.requestUpdate();
  }

  private handleRatioSliderInput(e: Event) {
    const input = e.target as HTMLInputElement;
    const value = Number(input.value);
    this.attackRatio = value / 100;
    this.onAttackRatioChange(this.attackRatio);
  }

  private handleRatioSliderPointerUp(e: Event) {
    (e.target as HTMLInputElement).blur();
  }

  private calculateTroopBar(): { greenPercent: number; orangePercent: number } {
    const base = Math.max(this._maxTroops, 1);
    const greenPercentRaw = (this._troops / base) * 100;
    const orangePercentRaw = (this._attackingTroops / base) * 100;

    const greenPercent = Math.max(0, Math.min(100, greenPercentRaw));
    const orangePercent = Math.max(
      0,
      Math.min(100 - greenPercent, orangePercentRaw),
    );

    return { greenPercent, orangePercent };
  }

  private renderMobileTroopBar() {
    const { greenPercent, orangePercent } = this.calculateTroopBar();
    return html`
      <div
        class="w-full h-6 border border-gray-600 rounded-md bg-gray-900/60 overflow-hidden relative"
      >
        <div class="h-full flex">
          ${greenPercent > 0
            ? html`<div
                class="h-full bg-malibu-blue transition-[width] duration-200"
                style="width: ${greenPercent}%;"
              ></div>`
            : ""}
          ${orangePercent > 0
            ? html`<div
                class="h-full bg-aquarius transition-[width] duration-200"
                style="width: ${orangePercent}%;"
              ></div>`
            : ""}
        </div>
        <!-- terron 15.10 вечер (скрин владельца: «шрифты наплывают»): войска,
             прирост и потолок — ОДНОЙ строкой, а не двумя слоями поверх друг
             друга; на узкой полосе ужимается прирост, числа не наезжают. -->
        <div
          class="absolute inset-0 flex items-center justify-between gap-1 px-1.5 text-xs font-bold leading-none pointer-events-none"
          translate="no"
        >
          <span
            class="shrink-0 text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]"
            >${renderTroops(this._troops)}</span
          >
          <span
            class="min-w-0 flex items-center gap-0.5 overflow-hidden whitespace-nowrap"
          >
            <img
              src=${soldierIcon}
              alt=""
              aria-hidden="true"
              width="12"
              height="12"
              class="shrink-0 brightness-0 invert drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]"
            />
            <span
              class="truncate text-[10px] font-bold drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)] ${this
                ._troopRateIsIncreasing
                ? "text-green-400"
                : "text-orange-400"}"
              >+${renderTroops(this.shownTroopRate)}/s</span
            >
          </span>
          <span
            class="shrink-0 text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]"
            >${renderTroops(this._maxTroops)}</span
          >
        </div>
      </div>
    `;
  }

  private renderDesktopTroopBar() {
    const { greenPercent, orangePercent } = this.calculateTroopBar();
    return html`
      <div
        class="w-full h-6 border border-gray-600 rounded-md bg-gray-900/60 overflow-hidden relative"
      >
        <div class="h-full flex">
          ${greenPercent > 0
            ? html`<div
                class="h-full bg-malibu-blue transition-[width] duration-200"
                style="width: ${greenPercent}%;"
              ></div>`
            : ""}
          ${orangePercent > 0
            ? html`<div
                class="h-full bg-aquarius transition-[width] duration-200"
                style="width: ${orangePercent}%;"
              ></div>`
            : ""}
        </div>
        <div
          class="absolute inset-0 flex items-center text-lg font-bold leading-none pointer-events-none"
          translate="no"
        >
          <span class="flex-1 flex justify-end h-full items-center pr-0.5">
            <span class="text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]"
              >${renderTroops(this._troops)}</span
            >
          </span>
          <span
            class="h-full flex items-center px-0.5 text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]"
            >/</span
          >
          <span
            class="flex-1 flex justify-start h-full items-center pl-0.5 gap-0.5"
          >
            <span
              class="text-white tabular-nums w-[3.5rem] drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]"
              >${renderTroops(this._maxTroops)}</span
            >
            <img
              src=${soldierIcon}
              alt=""
              aria-hidden="true"
              width="22"
              height="22"
              class="shrink-0 brightness-0 invert drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)] ml-1.5"
            />
          </span>
        </div>
      </div>
    `;
  }

  private renderDesktop() {
    return html`
      <!-- Row 1: troop rate | troop bar | gold -->
      <div class="flex gap-1.5 items-center mb-1">
        <!-- Troop rate -->
        <div
          class="flex items-center gap-1 shrink-0 border rounded-md font-bold text-sm py-0.5 px-1 w-[5.5rem] ${this
            ._troopRateIsIncreasing
            ? "border-green-400"
            : "border-orange-400"}"
          translate="no"
        >
          <img
            src=${soldierIcon}
            alt=""
            aria-hidden="true"
            width="13"
            height="13"
            class="shrink-0"
            style="filter: ${this._troopRateIsIncreasing
              ? "brightness(0) saturate(100%) invert(74%) sepia(44%) saturate(500%) hue-rotate(83deg) brightness(103%)"
              : "brightness(0) saturate(100%) invert(65%) sepia(60%) saturate(600%) hue-rotate(330deg) brightness(105%)"}"
          />
          <span
            class="text-sm font-bold tabular-nums ${this._troopRateIsIncreasing
              ? "text-green-400"
              : "text-orange-400"}"
            >+${renderTroops(this.shownTroopRate)}/s</span
          >
        </div>
        <!-- Troop bar -->
        <div class="flex-1 min-w-0">${this.renderDesktopTroopBar()}</div>
        <!-- Gold. terron: min-w вместо фикс-ширины — большие суммы (6751.7M) не
             вылезают за бокс/экран, растут по контенту; полоса войск (flex-1) ужимается. -->
        <div
          class="flex items-center justify-center gap-1 shrink-0 border rounded-md border-yellow-400 font-bold text-yellow-400 text-sm py-0.5 px-1 min-w-[4.5rem] relative"
          translate="no"
        >
          ${this._goldGain !== null
            ? keyed(
                this._goldGainPulseId,
                html`<span
                  class="gold-gain-pop absolute -top-5 right-[5px] min-[1015px]:right-[9px] text-green-400 text-sm font-extrabold tabular-nums whitespace-nowrap pointer-events-none drop-shadow-[0_2px_3px_rgba(0,0,0,0.9)]"
                  >+${renderNumber(this._goldGain)}</span
                >`,
              )
            : ""}
          <img src=${goldCoinIcon} width="13" height="13" class="shrink-0" />
          <span
            class="tabular-nums ${this._gold < 0n ? "text-red-400" : ""}"
            >${renderSignedNumber(this._gold)}</span
          >
        </div>
      </div>
      <!-- Row 2: attack ratio | slider. terron: цвет по риску — attackRatioTone(). -->
      <div class="flex items-center gap-1.5" translate="no">
        <div
          class="flex items-center gap-1 shrink-0 border rounded-md px-1 py-0.5 text-sm font-bold cursor-pointer w-[8rem] ${ATTACK_TONE_BADGE[
            attackRatioTone(this.attackRatio)
          ]}"
        >
          <img
            src=${swordIcon}
            alt=""
            aria-hidden="true"
            width="12"
            height="12"
            style="filter: brightness(0) invert(1);"
          />
          <span
            >${(this.attackRatio * 100).toFixed(0)}%
            (${renderTroops(
              (this.game?.myPlayer()?.troops() ?? 0) * this.attackRatio,
            )})</span
          >
        </div>
        <input
          type="range"
          min="1"
          max="100"
          .value=${String(Math.round(this.attackRatio * 100))}
          @input=${(e: Event) => this.handleRatioSliderInput(e)}
          @pointerup=${(e: Event) => this.handleRatioSliderPointerUp(e)}
          class="flex-1 h-1.5 cursor-pointer ${ATTACK_TONE_ACCENT[
            attackRatioTone(this.attackRatio)
          ]}"
        />
      </div>
    `;
  }

  private renderMobile() {
    return html`
      <div class="flex gap-2 items-center">
        <!-- Gold -->
        <div
          class="flex items-center justify-center p-1 gap-0.5 border rounded-md border-yellow-400 font-bold text-yellow-400 text-xs w-1/5 shrink-0 relative"
          translate="no"
        >
          ${this._goldGain !== null
            ? keyed(
                this._goldGainPulseId,
                html`<span
                  class="gold-gain-pop absolute -top-5 right-[5px] min-[1015px]:right-[9px] text-green-400 text-xs font-extrabold tabular-nums whitespace-nowrap pointer-events-none drop-shadow-[0_2px_3px_rgba(0,0,0,0.9)]"
                  >+${renderNumber(this._goldGain)}</span
                >`,
              )
            : ""}
          <img src=${goldCoinIcon} width="13" height="13" />
          <span class="px-0.5 ${this._gold < 0n ? "text-red-400" : ""}"
            >${renderSignedNumber(this._gold)}</span
          >
        </div>
        <!-- Troop bar -->
        <div class="w-[40%] shrink-0 flex items-center">
          ${this.renderMobileTroopBar()}
        </div>
        <!-- Sword + % label -->
        <div
          class="flex flex-col items-center shrink-0 gap-0.5 w-8"
          translate="no"
        >
          <img
            src=${swordIcon}
            alt=""
            aria-hidden="true"
            width="10"
            height="10"
            style="filter: brightness(0) invert(1);"
          />
          <span
            class="text-xs font-bold tabular-nums ${ATTACK_TONE_TEXT[
              attackRatioTone(this.attackRatio)
            ]}"
            >${(this.attackRatio * 100).toFixed(0)}%</span
          >
        </div>
        <!-- Attack ratio slider. terron: цвет по риску — attackRatioTone(). -->
        <div class="flex-1" translate="no">
          <input
            type="range"
            min="1"
            max="100"
            .value=${String(Math.round(this.attackRatio * 100))}
            @input=${(e: Event) => this.handleRatioSliderInput(e)}
            @pointerup=${(e: Event) => this.handleRatioSliderPointerUp(e)}
            class="w-full h-1.5 cursor-pointer ${ATTACK_TONE_ACCENT[
              attackRatioTone(this.attackRatio)
            ]}"
          />
        </div>
      </div>
    `;
  }

  render() {
    return html`
      <style>
        @keyframes gold-gain-pop {
          0% {
            transform: translateY(4px);
            opacity: 0;
          }
          100% {
            transform: translateY(0);
            opacity: 1;
          }
        }
        .gold-gain-pop {
          animation: gold-gain-pop 0.25s ease-out;
        }
      </style>
      <div
        class="relative pointer-events-auto ${this._isVisible
          ? "relative w-full text-sm px-2 py-1"
          : "hidden"}"
        @contextmenu=${(e: MouseEvent) => e.preventDefault()}
      >
        <div class="lg:hidden">${this.renderMobile()}</div>
        <div class="hidden lg:block">${this.renderDesktop()}</div>
      </div>
    `;
  }

  createRenderRoot() {
    return this; // Disable shadow DOM to allow Tailwind styles
  }
}
