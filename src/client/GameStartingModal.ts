import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { getDailyQuests, type TerronDailyQuest } from "./Api";
import { publicSiteOrigin } from "./GameHost";
import { L, translateText } from "./Utils";

const td = (k: string) => translateText(`dossier.${k}`);
const n = (v: number) => v.toLocaleString("ru-RU");

// terron: единый загрузочный экран в нашем дизайне. Заменил две «благодарности»
// (кредиты + лицензия) на один экран: «Загрузка карты…» + текущие квесты на сегодня.
// AGPL/OpenFront-атрибуция сохранена компактным футером (требование лицензии).
@customElement("game-starting-modal")
export class GameStartingModal extends LitElement {
  @state() isVisible = false;
  @state() private quests: TerronDailyQuest[] | null = null;
  @state() private questsLoading = false;
  @state() private mapName: string | null = null;
  // terron 05.09: стадия загрузки под заголовком. 530 уходов/нед с этого экрана —
  // на слабых видеокартах сборка графики идёт 3–10 с при полной тишине, и игрок
  // решает, что всё зависло. Стадию ставит ClientGameRunner по меткам LoadTrace.
  @state() private stage: string | null = null;
  setStage(text: string | null): void {
    this.stage = text;
  }

  createRenderRoot() {
    return this;
  }

  private renderQuest(q: TerronDailyQuest) {
    const pct = q.threshold > 0 ? Math.min(1, q.progress / q.threshold) : 0;
    const done = q.claimed;
    return html`<div class="gsm-quest ${done ? "gsm-done" : ""}">
      <div class="gsm-q-row">
        <span class="gsm-q-ic">${q.icon}</span>
        <div class="gsm-q-txt">
          <div class="gsm-q-title">${translateText(`daily.${q.id}.title`)}</div>
          <div class="gsm-q-meta">
            ${n(q.progress)} / ${n(q.threshold)} ·
            <b class="gsm-q-reward">+${q.reward} ${td("reward_lts")}</b>
          </div>
        </div>
        ${done
          ? html`<span class="gsm-q-claimed">${td("claimed")} ✓</span>`
          : ""}
      </div>
      <div class="gsm-q-bar">
        <div class="gsm-q-fill" style="width:${Math.round(pct * 100)}%"></div>
      </div>
    </div>`;
  }

  render() {
    const isVisible = this.isVisible;
    const hasQuests = this.quests && this.quests.length > 0;
    return html`
      <style>
        @keyframes terron-load-dots {
          0%,
          80%,
          100% {
            opacity: 0.2;
          }
          40% {
            opacity: 1;
          }
        }
        .terron-load-dot {
          display: inline-block;
          animation: terron-load-dots 1.2s infinite ease-in-out both;
        }
        .terron-load-dot:nth-child(2) {
          animation-delay: 0.15s;
        }
        .terron-load-dot:nth-child(3) {
          animation-delay: 0.3s;
        }
        /* terron 16.10: экран загрузки в стиле главной — лист --t-sheet,
           чернильная рамка, жёсткая тень, квадратные углы. */
        .gsm-scrim {
          background: rgba(43, 42, 36, 0.45);
        }
        .gsm-panel {
          width: min(92vw, 480px);
          padding: 34px 32px 26px;
          text-align: center;
          background: var(--t-sheet);
          color: var(--t-ink);
          border: 1px solid var(--t-ink);
          box-shadow: var(--t-shadow);
          font-family: var(--t-body);
        }
        .gsm-title {
          font: 600 24px/1.1 var(--t-display);
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: var(--t-ink);
        }
        .gsm-map {
          margin-top: 10px;
          font: 500 17px/1.1 var(--t-display);
          letter-spacing: 0.05em;
          text-transform: uppercase;
          color: var(--t-red);
        }
        .gsm-stage {
          margin-top: 12px;
          font: 500 12px/1.3 var(--t-mono);
          letter-spacing: 0.04em;
          color: var(--t-ink-soft);
        }
        .gsm-quests-loading {
          margin-top: 28px;
          font: 400 13px/1.3 var(--t-body);
          color: var(--t-ink-soft);
        }
        .gsm-sec {
          margin: 28px 0 10px;
          text-align: left;
          font: 500 11px/1 var(--t-mono);
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--t-ink-soft);
        }
        .gsm-quest-list {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .gsm-quest {
          --gsm-c: #ba7517;
          padding: 12px 14px;
          background: var(--t-parchment);
          border: 1px solid var(--t-line);
          border-left: 3px solid var(--gsm-c);
          box-shadow: var(--t-shadow-sm);
        }
        .gsm-quest.gsm-done {
          --gsm-c: var(--t-green);
        }
        .gsm-q-row {
          display: flex;
          align-items: center;
          gap: 12px;
        }
        .gsm-q-ic {
          font-size: 20px;
        }
        .gsm-q-txt {
          flex: 1;
          min-width: 0;
          text-align: left;
        }
        .gsm-q-title {
          font: 500 14px/1.25 var(--t-body);
          color: var(--t-ink);
        }
        .gsm-q-meta {
          margin-top: 2px;
          font: 400 12px/1.3 var(--t-mono);
          color: var(--t-ink-soft);
        }
        .gsm-q-reward {
          color: var(--gsm-c);
        }
        .gsm-q-claimed {
          font: 500 12px/1 var(--t-display);
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: var(--t-green);
        }
        .gsm-q-bar {
          height: 6px;
          margin-top: 10px;
          overflow: hidden;
          background: rgba(43, 42, 36, 0.1);
        }
        .gsm-q-fill {
          height: 100%;
          background: var(--gsm-c);
        }
        .gsm-credits {
          display: block;
          margin-top: 24px;
          font: 400 11px/1 var(--t-mono);
          letter-spacing: 0.02em;
          color: var(--t-ink-soft);
          text-decoration: none;
          opacity: 0.75;
        }
        .gsm-credits:hover {
          opacity: 1;
          text-decoration: underline;
        }
      </style>
      <div
        class="gsm-scrim fixed inset-0 backdrop-blur-[2px] z-[9998] transition-all duration-300 ${isVisible
          ? "opacity-100 visible"
          : "opacity-0 invisible"}"
      ></div>
      <div
        class="gsm-panel fixed top-1/2 left-1/2 z-[9999] transition-all duration-300 -translate-x-1/2 ${isVisible
          ? "opacity-100 visible -translate-y-1/2"
          : "opacity-0 invisible -translate-y-[48%]"}"
      >
        <div class="gsm-title">
          ${translateText("game_starting_modal.loading_map")}<span
            class="terron-load-dot"
            >.</span
          ><span class="terron-load-dot">.</span
          ><span class="terron-load-dot">.</span>
        </div>
        ${this.mapName ? html`<div class="gsm-map">${this.mapName}</div>` : ""}
        ${this.stage ? html`<div class="gsm-stage">${this.stage}</div>` : ""}
        ${this.questsLoading
          ? html`<div class="gsm-quests-loading">
              ${translateText("game_starting_modal.quests_title")}…
            </div>`
          : hasQuests
            ? html`<div>
                <div class="gsm-sec">
                  ${translateText("game_starting_modal.quests_title")}
                </div>
                <div class="gsm-quest-list">
                  ${this.quests!.map((q) => this.renderQuest(q))}
                </div>
              </div>`
            : ""}
        <a
          href="${publicSiteOrigin()}/copyrights"
          target="_blank"
          rel="noopener noreferrer"
          class="gsm-credits"
          >${L("Авторство и лицензии", "Credits & licenses")}</a
        >
      </div>
    `;
  }

  show(mapName?: string | null) {
    this.isVisible = true;
    this.mapName = mapName ?? null;
    this.stage = null;
    // подтянуть квесты на сегодня (только если ещё не загружены в этой сессии)
    if (this.quests === null && !this.questsLoading) {
      this.questsLoading = true;
      void getDailyQuests()
        .then((r) => {
          this.quests = r?.quests ?? [];
        })
        .catch(() => {
          this.quests = [];
        })
        .finally(() => {
          this.questsLoading = false;
          this.requestUpdate();
        });
    }
    this.requestUpdate();
  }

  hide() {
    this.isVisible = false;
    this.requestUpdate();
  }
}
