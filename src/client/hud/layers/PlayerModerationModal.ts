import { confirmDialog } from "../../Toast";
import { html, LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import { assetUrl } from "../../../core/AssetUrls";
import { EventBus } from "../../../core/EventBus";
import { PlayerType } from "../../../core/game/Game";
import { PlayerView } from "../../../core/game/GameView";
import { SendKickPlayerIntentEvent } from "../../Transport";
import { translateText } from "../../Utils";
import { TSM_STYLE } from "../SettingsUi";
const kickIcon = assetUrl("images/ExitIconWhite.svg");
const shieldIcon = assetUrl("images/ShieldIconWhite.svg");

@customElement("player-moderation-modal")
export class PlayerModerationModal extends LitElement {
  @property({ attribute: false }) eventBus: EventBus | null = null;
  @property({ attribute: false }) myPlayer: PlayerView | null = null;
  @property({ attribute: false }) target: PlayerView | null = null;

  @property({ type: Boolean }) open: boolean = false;
  @property({ type: Boolean }) alreadyKicked: boolean = false;
  @property({ type: Boolean }) isAdmin: boolean = false;

  createRenderRoot() {
    return this;
  }

  updated(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) {
      queueMicrotask(() =>
        (this.querySelector('[role="dialog"]') as HTMLElement | null)?.focus(),
      );
    }
  }

  private closeModal() {
    this.dispatchEvent(new CustomEvent("close"));
  }

  private handleKeydown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      this.closeModal();
    }
  };

  private canKick(my: PlayerView, other: PlayerView): boolean {
    return (
      (my.isLobbyCreator() || this.isAdmin) &&
      other !== my &&
      other.type() === PlayerType.Human &&
      !!other.clientID()
    );
  }

  private handleKickClick = async (e: MouseEvent) => {
    e.stopPropagation();

    const my = this.myPlayer;
    const other = this.target;
    const eventBus = this.eventBus;

    if (!my || !other) return;
    if (!this.canKick(my, other) || this.alreadyKicked) return;
    if (!eventBus) return;

    const targetClientID = other.clientID();
    if (!targetClientID || targetClientID.length === 0) return;

    const confirmed = await confirmDialog(
      translateText("player_panel.kick_confirm", { name: other.displayName() }),
    );
    if (!confirmed) return;

    eventBus.emit(new SendKickPlayerIntentEvent(targetClientID));
    this.dispatchEvent(
      new CustomEvent("kicked", { detail: { playerId: String(other.id()) } }),
    );
    this.closeModal();
  };

  render() {
    if (!this.open) return html``;

    const my = this.myPlayer;
    const other = this.target;
    if (!my || !other) return html``;

    const canKick = this.canKick(my, other);
    const alreadyKicked = this.alreadyKicked;

    const moderationTitle = translateText("player_panel.moderation");
    const kickTitle = alreadyKicked
      ? translateText("player_panel.kicked")
      : translateText("player_panel.kick");

    return html`
      ${TSM_STYLE}
      <style>
        .pmm-root {
          font-family: var(--t-body);
        }
        .pmm-root .pmm-backdrop {
          position: absolute;
          inset: 0;
          background: rgba(43, 42, 36, 0.35);
        }
        .pmm-root .tsm-panel.pmm-panel {
          max-width: none;
          max-height: 90vh;
          overflow-y: auto;
        }
        .pmm-root .pmm-title img {
          width: 20px;
          height: 20px;
        }
        .pmm-root .pmm-close {
          font-size: 18px;
        }
        .pmm-root .pmm-inner {
          padding: 10px 14px 14px;
          border-top: 1px solid var(--t-line);
        }
        .pmm-root .pmm-name {
          margin-bottom: 14px;
          padding: 8px 12px;
          font: 600 14px/1.25 var(--t-body);
          color: var(--t-ink);
          background: var(--t-parchment);
          border: 1px solid var(--t-ink);
          box-shadow: var(--t-shadow-sm);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .pmm-root .tsm-exit.pmm-kick {
          width: 100%;
          margin: 0;
        }
        .pmm-root .tsm-exit.pmm-kick img {
          width: 20px;
          height: 20px;
        }
        .pmm-root .tsm-exit.pmm-kick:disabled,
        .pmm-root .tsm-exit.pmm-kick:disabled:hover {
          opacity: 0.45;
          cursor: not-allowed;
          color: var(--t-red);
          background: var(--t-parchment);
        }
        .pmm-root .tsm-exit.pmm-kick:disabled:hover img {
          filter: invert(1) brightness(0.25);
        }
      </style>
      <div
        class="tsm-root pmm-root absolute inset-0 z-1200 flex items-center justify-center p-4"
      >
        <div class="pmm-backdrop" @click=${() => this.closeModal()}></div>

        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="moderation-title"
          class="relative z-10 w-full max-w-120 focus:outline-hidden"
          tabindex="0"
          @keydown=${this.handleKeydown}
        >
          <div
            class="tsm-panel pmm-panel"
            @click=${(e: MouseEvent) => e.stopPropagation()}
          >
            <div class="tsm-head">
              <div class="tsm-title pmm-title">
                <img src=${shieldIcon} alt="" aria-hidden="true" />
                <h2 id="moderation-title">${moderationTitle}</h2>
              </div>

              <button
                type="button"
                @click=${() => this.closeModal()}
                class="tsm-close pmm-close"
                aria-label=${translateText("common.close")}
                title=${translateText("common.close")}
              >
                ✕
              </button>
            </div>

            <div class="pmm-inner">
              <div class="pmm-name" title=${other.displayName()}>
                ${other.displayName()}
              </div>

              <button
                @click=${this.handleKickClick}
                class="tsm-exit pmm-kick"
                title="${kickTitle}"
                type="button"
                aria-label="${kickTitle}"
                ?disabled=${alreadyKicked || !canKick}
              >
                <img src=${kickIcon} alt="Kick" aria-hidden="true" />
                <span>${kickTitle}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }
}
