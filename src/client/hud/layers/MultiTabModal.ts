import { LitElement, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ClientEnv } from "src/client/ClientEnv";
import { GameEnv } from "../../../core/configuration/Config";
import { GameType } from "../../../core/game/Game";
import { GameView } from "../../../core/game/GameView";
import { Controller } from "../../Controller";
import { MultiTabDetector } from "../../MultiTabDetector";
import { translateText } from "../../Utils";
import { TSM_STYLE } from "../SettingsUi";

@customElement("multi-tab-modal")
export class MultiTabModal extends LitElement implements Controller {
  public game: GameView;

  private detector: MultiTabDetector;

  @property({ type: Number }) duration: number = 5000;
  @state() private countdown: number = 5;
  @state() private isVisible: boolean = false;
  @state() private fakeIp: string = "";
  @state() private deviceFingerprint: string = "";
  @state() private reported: boolean = true;

  private intervalId?: number;

  // Disable shadow DOM to allow Tailwind classes to work
  createRenderRoot() {
    return this;
  }

  tick() {
    if (
      this.game.inSpawnPhase() ||
      this.game.config().gameConfig().gameType === GameType.Singleplayer ||
      ClientEnv.env() === GameEnv.Dev ||
      this.game.config().isReplay()
    ) {
      return;
    }
    if (!this.detector) {
      this.detector = new MultiTabDetector();
      this.detector.startMonitoring((duration: number) => {
        this.show(duration);
      });
    }
  }

  init() {
    this.fakeIp = this.generateFakeIp();
    this.deviceFingerprint = this.generateDeviceFingerprint();
    this.reported = true;
  }

  // Generate fake IP in format xxx.xxx.xxx.xxx
  private generateFakeIp(): string {
    return Array.from({ length: 4 }, () =>
      Math.floor(Math.random() * 255),
    ).join(".");
  }

  // Generate fake device fingerprint (32 character hex)
  private generateDeviceFingerprint(): string {
    return Array.from({ length: 32 }, () =>
      Math.floor(Math.random() * 16).toString(16),
    ).join("");
  }

  // Show the modal with penalty information
  public show(duration: number): void {
    if (!this.game.myPlayer()?.isAlive()) {
      return;
    }
    this.duration = duration;
    this.countdown = Math.ceil(duration / 1000);
    this.isVisible = true;

    // Start countdown timer
    this.intervalId = window.setInterval(() => {
      this.countdown--;

      if (this.countdown <= 0) {
        this.hide();
      }
    }, 1000);

    this.requestUpdate();
  }

  // Hide the modal
  public hide(): void {
    this.isVisible = false;

    if (this.intervalId) {
      window.clearInterval(this.intervalId);
      this.intervalId = undefined;
    }

    // Dispatch event when modal is closed
    this.dispatchEvent(
      new CustomEvent("penalty-complete", {
        bubbles: true,
        composed: true,
      }),
    );

    this.requestUpdate();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.intervalId) {
      window.clearInterval(this.intervalId);
    }
  }

  render() {
    if (!this.isVisible) {
      return html``;
    }

    const pct = Math.max(
      0,
      Math.min(100, (this.countdown / (this.duration / 1000)) * 100),
    );
    return html`
      ${TSM_STYLE}
      <style>
        /* terron 16.10: штраф за вторую вкладку — лист в стиле главной, но с
           красной рамкой: это предупреждение, не обычное окно. */
        .tsm-overlay.tsm-root.mtm-root {
          background: rgba(168, 67, 43, 0.22);
          overflow: auto;
        }
        .mtm-root .tsm-panel {
          border-color: var(--t-red);
        }
        .mtm-root .tsm-title {
          color: var(--t-red);
          font-size: 20px;
        }
        .mtm-root .mtm-rec {
          flex: 0 0 auto;
          padding: 4px 8px;
          font: 600 11px/1 var(--t-mono);
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #fff;
          background: var(--t-red);
          animation: mtm-blink 1.2s infinite ease-in-out;
        }
        @keyframes mtm-blink {
          0%,
          100% {
            opacity: 1;
          }
          50% {
            opacity: 0.45;
          }
        }
        .mtm-root .mtm-body {
          padding: 4px 16px 16px;
        }
        .mtm-root .mtm-p {
          margin: 0 0 12px;
          font: 400 14px/1.4 var(--t-body);
          color: var(--t-ink);
        }
        .mtm-root .mtm-p.mtm-soft {
          font-size: 12.5px;
          color: var(--t-ink-soft);
        }
        .mtm-root .mtm-p.mtm-warn {
          margin: 10px 0 0;
          font: 600 12px/1.35 var(--t-body);
          color: var(--t-red);
        }
        .mtm-root .mtm-log {
          margin: 0 0 12px;
          padding: 10px 12px;
          border: 1px solid var(--t-line);
          background: var(--t-parchment);
          font: 400 12px/1.5 var(--t-mono);
        }
        .mtm-root .mtm-log-row {
          display: flex;
          justify-content: space-between;
          gap: 12px;
        }
        .mtm-root .mtm-log-k {
          flex: 0 0 auto;
          color: var(--t-ink-soft);
        }
        .mtm-root .mtm-log-v {
          min-width: 0;
          overflow-wrap: anywhere;
          text-align: right;
          color: var(--t-red);
        }
        .mtm-root .mtm-count {
          font: 600 22px/1 var(--t-display);
          color: var(--t-red);
        }
        .mtm-root .mtm-bar {
          height: 8px;
          margin: 0 0 12px;
          border: 1px solid var(--t-ink);
          background: var(--t-parchment);
        }
        .mtm-root .mtm-bar-fill {
          height: 100%;
          background: var(--t-red);
          transition: width 1s linear;
        }
      </style>
      <div class="tsm-overlay tsm-root mtm-root">
        <div class="tsm-panel">
          <div class="tsm-head">
            <h2 class="tsm-title">${translateText("multi_tab.warning")}</h2>
            <div class="mtm-rec">${translateText("multi_tab.recording")}</div>
          </div>

          <div class="mtm-body">
            <p class="mtm-p">${translateText("multi_tab.detected")}</p>

            <div class="mtm-log">
              <div class="mtm-log-row">
                <span class="mtm-log-k">IP:</span>
                <span class="mtm-log-v">${this.fakeIp}</span>
              </div>
              <div class="mtm-log-row">
                <span class="mtm-log-k"
                  >${translateText("multi_tab.fingerprint")}</span
                >
                <span class="mtm-log-v">${this.deviceFingerprint}</span>
              </div>
              <div class="mtm-log-row">
                <span class="mtm-log-k"
                  >${translateText("multi_tab.reported")}</span
                >
                <span class="mtm-log-v"
                  >${this.reported ? "TRUE" : "FALSE"}</span
                >
              </div>
            </div>

            <p class="mtm-p">
              ${translateText("multi_tab.please_wait")}
              <span class="mtm-count">${this.countdown}</span>
              ${translateText("multi_tab.seconds")}
            </p>

            <div class="mtm-bar">
              <div class="mtm-bar-fill" style="width: ${pct}%"></div>
            </div>

            <p class="mtm-p mtm-soft">
              ${translateText("multi_tab.explanation")}
            </p>

            <p class="mtm-p mtm-warn">
              Repeated violations may result in permanent account suspension.
            </p>
          </div>
        </div>
      </div>
    `;
  }
}
