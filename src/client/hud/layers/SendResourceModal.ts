import { html, LitElement } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { EventBus } from "../../../core/EventBus";
import { GameView, PlayerView } from "../../../core/game/GameView";
import { within } from "../../../core/Util";
import {
  SendDonateGoldIntentEvent,
  SendDonateTroopsIntentEvent,
} from "../../Transport";
import { UIState } from "../../UIState";
import { renderTroops, translateText } from "../../Utils";
import { TSM_STYLE } from "../SettingsUi";

@customElement("send-resource-modal")
export class SendResourceModal extends LitElement {
  @property({ attribute: false }) eventBus: EventBus | null = null;

  @property({ type: Boolean }) open: boolean = false;
  @property({ type: String }) mode: "troops" | "gold" = "troops";

  @property({ type: Object }) total: number | bigint = 0;
  @property({ type: Object }) uiState: UIState | null = null; // to seed initial %
  @property({ attribute: false }) format: (n: number) => string = renderTroops;

  @property({ attribute: false }) myPlayer: PlayerView | null = null;
  @property({ attribute: false }) target: PlayerView | null = null;
  @property({ attribute: false }) gameView: GameView | null = null;

  @property({ type: String }) heading: string | null = null;

  @state() private sendAmount: number = 0;
  @state() private selectedPercent: number | null = null;

  private PRESETS = [10, 25, 50, 75, 100] as const;

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    const initPct =
      this.uiState && typeof this.uiState.attackRatio === "number"
        ? Math.round(this.uiState.attackRatio * 100)
        : 100;
    this.selectedPercent = this.sanitizePercent(initPct);

    const basis = this.getPercentBasis();
    this.sendAmount = this.clampSend(
      Math.floor((basis * this.selectedPercent) / 100),
    );
  }

  updated(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) {
      // If either side is dead, just close and do nothing
      if (!this.isSenderAlive() || !this.isTargetAlive()) {
        this.closeModal();
        return;
      }
      queueMicrotask(() =>
        (this.querySelector('[role="dialog"]') as HTMLElement | null)?.focus(),
      );
    }

    if (
      changed.has("total") ||
      changed.has("mode") ||
      changed.has("target") ||
      changed.has("gameView")
    ) {
      const basis = this.getPercentBasis();
      if (this.selectedPercent !== null) {
        const pct = this.sanitizePercent(this.selectedPercent);
        const raw = Math.floor((basis * pct) / 100);
        this.sendAmount = this.clampSend(raw);
      } else {
        this.sendAmount = this.clampSend(this.sendAmount);
      }
    }
  }

  private closeModal() {
    this.dispatchEvent(new CustomEvent("close"));
  }

  private confirm() {
    if (!this.isSenderAlive() || !this.isTargetAlive() || !this.eventBus) {
      return;
    }

    const myPlayer = this.myPlayer;
    const target = this.target;
    const amount = this.limitAmount(this.sendAmount);

    if (!myPlayer || !target || amount <= 0) return;

    if (this.mode === "troops") {
      const myTroops = Number(myPlayer.troops());
      if (amount > myTroops) return;
      this.eventBus.emit(new SendDonateTroopsIntentEvent(target, amount));
    } else {
      const myGold = Number(myPlayer.gold());
      if (amount > myGold) return;
      this.eventBus.emit(new SendDonateGoldIntentEvent(target, BigInt(amount)));
    }

    this.dispatchEvent(
      new CustomEvent("confirm", {
        detail: { amount, closePanel: true, success: true },
      }),
    );

    this.closeModal();
  }

  private handleKeydown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      this.closeModal();
    }
    if (e.key === "Enter") {
      e.preventDefault();
      this.confirm();
    }
  };

  private toNum(x: unknown): number {
    if (typeof x === "bigint") return Number(x);
    return Number(x ?? 0);
  }

  private getTotalNumber(): number {
    const base = this.toNum(this.total);
    return this.isSenderAlive() ? base : 0;
  }

  private sanitizePercent(p: number) {
    return within(p, 0, 100);
  }

  /** Internal capacity only for troops; gold is unlimited. */
  private getCapacityLeft(): number | null {
    if (!this.isTargetAlive()) return 0;
    if (this.mode !== "troops") return null;
    if (!this.gameView || !this.target) return null;
    const current = this.toNum(this.target.troops());
    const max = this.toNum(this.gameView.config().maxTroops(this.target));
    return Math.max(0, max - current);
  }

  private getPercentBasis(): number {
    return this.getTotalNumber();
  }

  private limitAmount(proposed: number): number {
    const cap = this.getCapacityLeft();
    const total = this.getTotalNumber();
    const hardMax = cap === null ? total : Math.min(total, cap);
    return within(proposed, 0, hardMax);
  }

  private clampSend(n: number) {
    const total = this.getTotalNumber();
    const byTotal = within(n, 0, total);
    return this.limitAmount(byTotal);
  }

  private percentOfBasis(n: number): number {
    const basis = this.getPercentBasis();
    return basis ? Math.round((n / basis) * 100) : 0;
  }

  private keepAfter(allowed: number): number {
    const total = this.getTotalNumber();
    return Math.max(0, total - allowed);
  }

  private getFillColor(): string {
    return this.mode === "troops"
      ? "rgb(168 85 247)" /* purple */
      : "rgb(234 179 8)" /* amber */;
  }

  private getMinKeepRatio(): number {
    return this.mode === "troops" ? 0.3 : 0;
  }

  private isTargetAlive(): boolean {
    return this.target?.isAlive() ?? false;
  }

  private isSenderAlive(): boolean {
    return this.myPlayer?.isAlive() ?? false;
  }

  private i18n = {
    title: (name: string) =>
      this.mode === "troops"
        ? translateText("send_troops_modal.title_with_name", { name })
        : translateText("send_gold_modal.title_with_name", { name }),

    availableChip: () => translateText("common.available"),

    availableTooltip: () =>
      this.mode === "troops"
        ? translateText("send_troops_modal.available_tooltip")
        : translateText("send_gold_modal.available_tooltip"),

    max: () => translateText("common.preset_max"),

    ariaSlider: () =>
      this.mode === "troops"
        ? translateText("send_troops_modal.aria_slider")
        : translateText("send_gold_modal.aria_slider"),

    summarySend: () => translateText("common.summary_send"),
    summaryKeep: () => translateText("common.summary_keep"),

    closeLabel: () => translateText("common.close"),
    cancel: () => translateText("common.cancel"),
    send: () => translateText("common.send"),

    cap: () => translateText("common.cap_label"),
    capTooltip: () => translateText("common.cap_tooltip"),

    sliderTooltip: (percent: number, amountStr: string) =>
      this.mode === "troops"
        ? translateText("send_troops_modal.slider_tooltip", {
            percent,
            amount: amountStr,
          })
        : translateText("send_gold_modal.slider_tooltip", {
            percent,
            amount: amountStr,
          }),

    capacityNote: (amountStr: string) =>
      translateText("send_troops_modal.capacity_note", { amount: amountStr }),

    targetDeadTitle: () => translateText("common.target_dead"),
    targetDeadNote: () => translateText("common.target_dead_note"),
  };

  private renderHeader() {
    const name = this.target?.name?.() ?? "";
    return html`
      <div class="tsm-head">
        <h2 id="send-title" class="tsm-title srm-title">
          ${this.heading ?? this.i18n.title(name)}
        </h2>
        <!-- Close button -->
        <button
          type="button"
          @click=${() => this.closeModal()}
          class="tsm-close srm-close"
          aria-label=${this.i18n.closeLabel()}
          title=${this.i18n.closeLabel()}
        >
          ✕
        </button>
      </div>
    `;
  }

  private renderAvailable() {
    const total = this.getTotalNumber();

    return html`
      <div class="srm-avail">
        <!-- Available -->
        <span class="srm-chip" title=${this.i18n.availableTooltip()}>
          <span class="srm-chip-lbl">${this.i18n.availableChip()}</span>
          <span class="srm-chip-val">${this.format(total)}</span>
        </span>
      </div>
    `;
  }

  private renderPresets(percentNow: number) {
    const basis = this.getTotalNumber();
    const dead = !this.isSenderAlive() || !this.isTargetAlive();

    return html`
      <div class="srm-presets">
        ${this.PRESETS.map((p) => {
          const pct = this.sanitizePercent(p);
          const active = (this.selectedPercent ?? percentNow) === pct;
          const label = pct === 100 ? this.i18n.max() : `${pct}%`;
          return html`
            <button
              ?disabled=${dead}
              class="srm-preset ${active && !dead ? "srm-preset-on" : ""}"
              @click=${() => {
                if (dead) return;
                this.selectedPercent = pct;
                const raw = Math.floor((basis * pct) / 100);
                this.sendAmount = this.clampSend(raw);
              }}
              ?aria-pressed=${active}
              title="${pct}%"
            >
              ${label}
            </button>
          `;
        })}
      </div>
    `;
  }

  private renderSlider(percentNow: number) {
    const basis = this.getTotalNumber();
    const cap = this.getCapacityLeft();
    const hardMax = cap === null ? basis : Math.min(basis, cap);
    const dead = !this.isSenderAlive() || !this.isTargetAlive();

    // Where to draw the cap marker (as % of Available)
    const capPercent =
      cap === null
        ? null
        : Math.max(
            0,
            Math.min(
              100,
              Math.round((Math.min(cap, basis) / (basis || 1)) * 100),
            ),
          );

    const fill = this.getFillColor();
    const disabled = basis <= 0 || dead;
    const sliderOuterMb = capPercent !== null ? "mb-8" : "mb-2";

    return html`
      <div class="${sliderOuterMb}">
        <div class="srm-slider relative px-1 overflow-visible">
          <input
            type="range"
            min="0"
            .max=${basis}
            .value=${this.sendAmount}
            ?disabled=${disabled}
            @input=${(e: Event) => {
              if (dead) return;
              const raw = Number((e.target as HTMLInputElement).value);
              const pctRaw = basis ? Math.round((raw / basis) * 100) : 0;
              this.selectedPercent = this.sanitizePercent(pctRaw);
              const clamped = Math.min(raw, hardMax);
              this.sendAmount = this.clampSend(clamped);
            }}
            class="w-full appearance-none bg-transparent range-x focus:outline-hidden"
            aria-label=${this.i18n.ariaSlider()}
            aria-valuemin="0"
            aria-valuemax=${hardMax}
            aria-valuetext=${this.i18n.sliderTooltip(
              percentNow,
              this.format(this.sendAmount),
            )}
            style="--percent:${percentNow}%; --fill:${fill}; --track: rgba(43,42,36,.14); --thumb-ring: var(--t-ink);"
          />

          <!-- Tooltip -->
          <div
            class="pointer-events-none absolute -top-6 -translate-x-1/2 select-none left-(--pos)"
            style="--pos: ${percentNow}%"
          >
            <div class="srm-tip">
              ${percentNow}% • ${this.format(this.sendAmount)}
            </div>
          </div>

          <!-- Cap marker -->
          ${capPercent !== null
            ? html`
                <div
                  class="srm-cap-mark pointer-events-none absolute top-1/2 -translate-y-1/2 left-(--pos)"
                  style="--pos:${capPercent}%;"
                  title=${this.i18n.capTooltip()}
                ></div>
                <div
                  class="pointer-events-none absolute top-full mt-1.5 -translate-x-1/2 select-none left-(--pos)"
                  style="--pos:${capPercent}%"
                >
                  <div class="srm-cap-lbl">${this.i18n.cap()}</div>
                </div>
              `
            : html``}
        </div>
      </div>
    `;
  }

  private renderCapacityNote(allowed: number) {
    const capped = allowed !== this.sendAmount;
    if (!capped) return html``;
    return html`<p class="srm-warn-note">
      ${this.i18n.capacityNote(this.format(allowed))}
    </p>`;
  }

  private renderSummary(allowed: number) {
    const total = this.getTotalNumber();
    const keep = this.keepAfter(allowed);
    const belowMinKeep =
      this.getMinKeepRatio() > 0 &&
      keep < Math.floor(total * this.getMinKeepRatio());

    return html`
      <div class="srm-summary">
        ${this.i18n.summarySend()}
        <span class="srm-num">${this.format(allowed)}</span>
        · ${this.i18n.summaryKeep()}
        <span class="srm-num ${belowMinKeep ? "srm-num-warn" : "srm-num-ok"}">
          ${this.format(keep)}
        </span>
      </div>
    `;
  }

  private renderActions() {
    const total = this.getTotalNumber();
    const dead = !this.isSenderAlive() || !this.isTargetAlive();
    const disabled = total <= 0 || this.clampSend(this.sendAmount) <= 0 || dead;
    return html`
      <div class="srm-actions">
        <button
          class="tsm-exit tsm-reset srm-act"
          @click=${() => this.closeModal()}
        >
          ${this.i18n.cancel()}
        </button>
        <button
          class="tsm-exit tsm-reset srm-act srm-go"
          ?disabled=${disabled}
          @click=${() => this.confirm()}
        >
          ${this.i18n.send()}
        </button>
      </div>
    `;
  }

  private renderDeadNote() {
    return html`
      <div class="srm-dead">
        <div class="srm-dead-title">${this.i18n.targetDeadTitle()}</div>
        <div>${this.i18n.targetDeadNote()}</div>
      </div>
    `;
  }

  private renderSliderStyles() {
    return html`
      <style>
        .srm-root {
          font-family: var(--t-body);
        }
        .srm-root .srm-backdrop {
          position: absolute;
          inset: 0;
          background: rgba(43, 42, 36, 0.35);
        }
        .srm-root .tsm-panel.srm-panel {
          max-width: none;
          max-height: 90vh;
          overflow-y: auto;
        }
        .srm-root .srm-title {
          font-size: 16px;
          line-height: 1.15;
        }
        .srm-root .srm-close {
          font-size: 18px;
        }
        .srm-root .srm-inner {
          padding: 4px 14px 14px;
          border-top: 1px solid var(--t-line);
        }
        .srm-root .srm-avail {
          margin: 10px 0 14px;
        }
        .srm-root .srm-chip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 8px;
          border: 1px solid var(--t-ink);
          background: var(--t-parchment);
          box-shadow: var(--t-shadow-sm);
          color: var(--t-ink);
        }
        .srm-root .srm-chip-lbl {
          font: 500 11px/1 var(--t-mono);
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--t-ink-soft);
        }
        .srm-root .srm-chip-val,
        .srm-root .srm-num {
          font: 600 13px/1 var(--t-mono);
          font-variant-numeric: tabular-nums;
          color: var(--t-ink);
        }
        .srm-root .srm-presets {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          gap: 6px;
          margin-bottom: 32px;
        }
        .srm-root .srm-preset {
          padding: 8px 4px;
          font: 500 13px/1 var(--t-display);
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: var(--t-ink);
          background: var(--t-parchment);
          border: 1px solid var(--t-ink);
          box-shadow: var(--t-shadow-sm);
        }
        .srm-root .srm-preset:hover:not(:disabled) {
          background: rgba(43, 42, 36, 0.08);
        }
        .srm-root .srm-preset.srm-preset-on,
        .srm-root .srm-preset.srm-preset-on:hover {
          color: var(--t-parchment);
          background: var(--t-ink);
        }
        .srm-root .srm-preset:disabled {
          opacity: 0.45;
          cursor: not-allowed;
          box-shadow: none;
        }
        .srm-root .srm-slider:focus-within {
          outline: 2px solid var(--t-ink-soft);
          outline-offset: 4px;
        }
        .srm-root .srm-tip {
          padding: 2px 6px;
          font: 500 12px/1.2 var(--t-mono);
          white-space: nowrap;
          width: max-content;
          color: var(--t-parchment);
          background: var(--t-ink);
          box-shadow: var(--t-shadow-sm);
        }
        .srm-root .srm-cap-mark {
          height: 12px;
          width: 2px;
          background: #b06d00;
        }
        .srm-root .srm-cap-lbl {
          padding: 2px 4px;
          font: 500 11px/1.2 var(--t-mono);
          white-space: nowrap;
          color: #8a5400;
          background: var(--t-parchment);
          border: 1px solid #b06d00;
        }
        .srm-root .srm-warn-note {
          margin-top: 4px;
          font: 400 12px/1.35 var(--t-body);
          color: #8a5400;
        }
        .srm-root .srm-summary {
          margin-top: 12px;
          text-align: center;
          font: 400 14px/1.4 var(--t-body);
          color: var(--t-ink);
        }
        .srm-root .srm-num-ok {
          color: var(--t-green);
        }
        .srm-root .srm-num-warn {
          color: #8a5400;
        }
        .srm-root .srm-actions {
          margin-top: 18px;
          display: flex;
          justify-content: flex-end;
          gap: 8px;
        }
        .srm-root .tsm-exit.srm-act {
          margin: 0;
          min-width: 96px;
          padding: 10px 14px;
        }
        .srm-root .tsm-exit.srm-go {
          color: var(--t-parchment);
          background: var(--t-ink);
        }
        .srm-root .tsm-exit.srm-go:disabled,
        .srm-root .tsm-exit.srm-go:disabled:hover {
          opacity: 0.45;
          cursor: not-allowed;
          color: var(--t-parchment);
          background: var(--t-ink);
        }
        .srm-root .srm-dead {
          margin-bottom: 10px;
          padding: 8px 12px;
          font: 400 13px/1.35 var(--t-body);
          color: var(--t-ink);
          background: rgba(176, 109, 0, 0.1);
          border: 1px solid #b06d00;
        }
        .srm-root .srm-dead-title {
          font: 600 13px/1.2 var(--t-display);
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: #8a5400;
        }
        .srm-root .range-x {
          -webkit-appearance: none;
          appearance: none;
          height: 8px;
          outline: none;
          background: transparent;
        }
        .srm-root .range-x::-webkit-slider-runnable-track {
          height: 8px;
          border-radius: 0;
          border: 1px solid var(--t-ink-soft);
          background: linear-gradient(
            90deg,
            var(--fill) 0,
            var(--fill) var(--percent),
            /* allowed (clamped) fill */ var(--track) var(--percent),
            var(--track) 100%
          );
        }
        .srm-root .range-x::-webkit-slider-thumb {
          -webkit-appearance: none;
          height: 18px;
          width: 18px;
          border-radius: 0;
          background: var(--fill);
          border: 2px solid var(--thumb-ring);
          margin-top: -6px;
        }
        .srm-root .range-x::-moz-range-track {
          height: 8px;
          border-radius: 0;
          border: 1px solid var(--t-ink-soft);
          background: var(--track);
        }
        .srm-root .range-x::-moz-range-progress {
          height: 8px;
          border-radius: 0;
          background: var(--fill);
        }
        .srm-root .range-x::-moz-range-thumb {
          height: 16px;
          width: 16px;
          border-radius: 0;
          background: var(--fill);
          border: 2px solid var(--thumb-ring);
        }
        .srm-root .range-x:disabled {
          opacity: 0.5;
        }
      </style>
    `;
  }

  render() {
    if (!this.open) return html``;

    const percent = this.percentOfBasis(this.sendAmount);
    const allowed = this.limitAmount(this.sendAmount);

    return html`
      ${TSM_STYLE}
      <div
        class="tsm-root srm-root absolute inset-0 z-1100 flex items-center justify-center p-4"
      >
        <div class="srm-backdrop" @click=${() => this.closeModal()}></div>

        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="send-title"
          class="relative z-10 w-full max-w-135 focus:outline-hidden"
          tabindex="0"
          @keydown=${this.handleKeydown}
        >
          <div
            class="tsm-panel srm-panel"
            @click=${(e: MouseEvent) => e.stopPropagation()}
          >
            ${this.renderHeader()}
            <div class="srm-inner">
              ${this.renderAvailable()}
              ${!this.isTargetAlive() ? this.renderDeadNote() : html``}
              ${this.renderPresets(percent)} ${this.renderSlider(percent)}
              ${this.mode === "troops"
                ? this.renderCapacityNote(allowed)
                : html``}
              ${this.renderSummary(allowed)} ${this.renderActions()}
            </div>
            ${this.renderSliderStyles()}
          </div>
        </div>
      </div>
    `;
  }
}
