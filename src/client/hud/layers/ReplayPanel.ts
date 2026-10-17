import { html, LitElement } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { EventBus } from "../../../core/EventBus";
import { GameView } from "../../../core/game/GameView";
import { Controller } from "../../Controller";
import { ReplaySpeedChangeEvent } from "../../InputHandler";
import {
  defaultReplaySpeedMultiplier,
  ReplaySpeedMultiplier,
} from "../../utilities/ReplaySpeedMultiplier";
import { translateText } from "../../Utils";

export class ShowReplayPanelEvent {
  constructor(
    public visible: boolean = true,
    public isSingleplayer: boolean = false,
  ) {}
}

@customElement("replay-panel")
export class ReplayPanel extends LitElement implements Controller {
  public game: GameView | undefined;
  public eventBus: EventBus | undefined;

  @property({ type: Boolean })
  visible: boolean = false;

  @state()
  private _replaySpeedMultiplier: number = defaultReplaySpeedMultiplier;

  @property({ type: Boolean })
  isSingleplayer = false;

  createRenderRoot() {
    return this; // Enable Tailwind CSS
  }

  init() {
    if (this.eventBus) {
      this.eventBus.on(ShowReplayPanelEvent, (event: ShowReplayPanelEvent) => {
        this.visible = event.visible;
        this.isSingleplayer = event.isSingleplayer;
      });
      this.eventBus.on(
        ReplaySpeedChangeEvent,
        (event: ReplaySpeedChangeEvent) => {
          this._replaySpeedMultiplier = event.replaySpeedMultiplier;
          this.requestUpdate();
        },
      );
    }
  }

  getTickIntervalMs() {
    return 1000;
  }

  tick() {
    if (!this.visible) return;
    this.requestUpdate();
  }

  onReplaySpeedChange(value: ReplaySpeedMultiplier) {
    this._replaySpeedMultiplier = value;
    this.eventBus?.emit(new ReplaySpeedChangeEvent(value));
  }

  render() {
    if (!this.visible) return html``;

    return html`
      <style>
        /* terron 16.10: панель скорости в стиле главной — лист, чернильная
           рамка, жёсткая тень, квадратные углы (без затемнения: это не окно). */
        .rpl-panel {
          padding: 8px 9px 9px;
          background: var(--t-sheet);
          color: var(--t-ink);
          border: 1px solid var(--t-ink);
          box-shadow: var(--t-shadow-sm);
          font-family: var(--t-body);
        }
        .rpl-panel .rpl-label {
          display: block;
          margin: 0 0 7px;
          font: 500 11px/1 var(--t-mono);
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--t-ink-soft);
        }
        .rpl-panel .rpl-seg {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          border: 1px solid var(--t-ink);
        }
        .rpl-panel .rpl-btn {
          padding: 6px 6px;
          font: 500 12px/1 var(--t-display);
          letter-spacing: 0.04em;
          text-transform: uppercase;
          white-space: nowrap;
          color: var(--t-ink);
          background: var(--t-parchment);
          transition: background 0.12s;
        }
        .rpl-panel .rpl-btn + .rpl-btn {
          border-left: 1px solid var(--t-ink);
        }
        .rpl-panel .rpl-btn:hover {
          background: rgba(43, 42, 36, 0.08);
        }
        .rpl-panel .rpl-btn.rpl-on {
          color: var(--t-parchment);
          background: var(--t-ink);
        }
      </style>
      <div class="rpl-panel" @contextmenu=${(e: Event) => e.preventDefault()}>
        <label class="rpl-label" translate="no">
          ${this.game?.config()?.isReplay()
            ? translateText("replay_panel.replay_speed")
            : translateText("replay_panel.game_speed")}
        </label>
        <div class="rpl-seg">
          ${this.renderSpeedButton(ReplaySpeedMultiplier.slow, "×0.5")}
          ${this.renderSpeedButton(ReplaySpeedMultiplier.normal, "×1")}
          ${this.renderSpeedButton(ReplaySpeedMultiplier.fast, "×2")}
          ${this.renderSpeedButton(
            ReplaySpeedMultiplier.fastest,
            translateText("replay_panel.fastest_game_speed"),
          )}
        </div>
      </div>
    `;
  }

  private renderSpeedButton(value: ReplaySpeedMultiplier, label: string) {
    const on = this._replaySpeedMultiplier === value ? "rpl-on" : "";

    return html`
      <button
        class="rpl-btn ${on}"
        @click=${() => this.onReplaySpeedChange(value)}
      >
        ${label}
      </button>
    `;
  }
}
