import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { EventBus } from "../../../core/EventBus";
import { AllPlayers } from "../../../core/game/Game";
import { GameView, PlayerView } from "../../../core/game/GameView";
import { TerraNulliusImpl } from "../../../core/game/TerraNulliusImpl";
import { Emoji, flattenedEmojiTable } from "../../../core/Util";
import { CloseViewEvent, ShowEmojiMenuEvent } from "../../InputHandler";
import { TransformHandler } from "../../TransformHandler";
import { SendEmojiIntentEvent } from "../../Transport";

@customElement("emoji-table")
export class EmojiTable extends LitElement {
  @state() public isVisible = false;
  public transformHandler: TransformHandler;
  public game: GameView;

  initEventBus(eventBus: EventBus) {
    eventBus.on(ShowEmojiMenuEvent, (e) => {
      this.isVisible = true;
      const cell = this.transformHandler.screenToWorldCoordinates(e.x, e.y);
      if (!this.game.isValidCoord(cell.x, cell.y)) {
        return;
      }

      const tile = this.game.ref(cell.x, cell.y);
      if (!this.game.hasOwner(tile)) {
        return;
      }

      const targetPlayer = this.game.owner(tile);
      // maybe redundant due to owner check but better safe than sorry
      if (targetPlayer instanceof TerraNulliusImpl) {
        return;
      }

      this.showTable((emoji) => {
        const recipient =
          targetPlayer === this.game.myPlayer()
            ? AllPlayers
            : (targetPlayer as PlayerView);
        eventBus.emit(
          new SendEmojiIntentEvent(
            recipient,
            flattenedEmojiTable.indexOf(emoji as Emoji),
          ),
        );
        this.hideTable();
      });
    });
    eventBus.on(CloseViewEvent, (e) => {
      if (!this.hidden) {
        this.hideTable();
      }
    });
  }

  private onEmojiClicked: (emoji: string) => void = () => {};

  private handleBackdropClick = (e: MouseEvent) => {
    const panelContent = this.querySelector(".etb-panel") as HTMLElement;
    if (panelContent && !panelContent.contains(e.target as Node)) {
      this.hideTable();
    }
  };

  render() {
    if (!this.isVisible) {
      return null;
    }

    return html`
      <style>
        .etb-root {
          background: rgba(43, 42, 36, 0.2);
          font-family: var(--t-body);
        }
        .etb-root .etb-close {
          position: absolute;
          top: -12px;
          right: -12px;
          width: 28px;
          height: 28px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 14px;
          line-height: 1;
          color: var(--t-ink);
          background: var(--t-parchment);
          border: 1px solid var(--t-ink);
          box-shadow: var(--t-shadow-sm);
          z-index: 10004;
        }
        .etb-root .etb-close:hover {
          color: #fff;
          background: var(--t-red);
          border-color: var(--t-red);
        }
        .etb-root .etb-panel {
          background: var(--t-sheet);
          border: 1px solid var(--t-ink);
          box-shadow: var(--t-shadow);
          color: var(--t-ink);
          z-index: 10003;
        }
        .etb-root .etb-emoji {
          display: flex;
          align-items: center;
          justify-content: center;
          aspect-ratio: 1 / 1;
          cursor: pointer;
          background: var(--t-parchment);
          border: 1px solid var(--t-line);
          transition:
            transform 0.3s,
            background 0.15s,
            border-color 0.15s;
        }
        .etb-root .etb-emoji:hover {
          transform: scale(1.1);
          background: rgba(43, 42, 36, 0.06);
          border-color: var(--t-ink);
        }
        .etb-root .etb-emoji:active {
          transform: scale(0.95);
          background: rgba(43, 42, 36, 0.12);
        }
      </style>
      <div
        class="etb-root fixed inset-0 flex items-start sm:items-center justify-center z-10002 pt-4 sm:pt-0"
        @click=${this.handleBackdropClick}
      >
        <div class="relative">
          <!-- Close button -->
          <button class="etb-close" @click=${this.hideTable}>✕</button>

          <div
            class="etb-panel p-2 sm:p-3 w-[calc(100vw-32px)] sm:w-100 max-h-[calc(100vh-60px)] overflow-y-auto"
            @contextmenu=${(e: MouseEvent) => e.preventDefault()}
            @wheel=${(e: WheelEvent) => e.stopPropagation()}
            @click=${(e: MouseEvent) => e.stopPropagation()}
          >
            <div class="grid grid-cols-5 gap-1 sm:gap-2">
              ${flattenedEmojiTable.map(
                (emoji) => html`
                  <button
                    class="etb-emoji text-3xl sm:text-4xl"
                    @click=${() => this.onEmojiClicked(emoji)}
                  >
                    ${emoji}
                  </button>
                `,
              )}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  hideTable() {
    this.isVisible = false;
    this.requestUpdate();
  }

  showTable(oneEmojiClicked: (emoji: string) => void) {
    this.onEmojiClicked = oneEmojiClicked;
    this.isVisible = true;
    this.requestUpdate();
  }

  createRenderRoot() {
    return this; // Disable shadow DOM to allow Tailwind styles
  }
}
