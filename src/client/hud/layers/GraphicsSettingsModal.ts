import { html, LitElement } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { crazyGamesSDK } from "src/client/CrazyGamesSDK";
import { PauseGameIntentEvent } from "src/client/Transport";
import { assetUrl } from "../../../core/AssetUrls";
import { EventBus } from "../../../core/EventBus";
import { UserSettings } from "../../../core/game/UserSettings";
import { Controller } from "../../Controller";
import { L, translateText } from "../../Utils";
import { TSM_STYLE, tsmSliderRow, tsmToggleRow } from "../SettingsUi";
import { ShowSettingsModalEvent } from "./SettingsModal";
import type { GraphicsOverrides } from "../../render/gl";
import renderDefaults from "../../render/gl/render-settings.json";


const NAME_SCALE_MIN = 0.2;
const NAME_SCALE_MAX = 1.5;
const NAME_SCALE_STEP = 0.05;

const NAME_CULL_MIN = 0;
const NAME_CULL_MAX = 0.05;
const NAME_CULL_STEP = 0.001;

const HIGHLIGHT_FILL_MIN = 0;
const HIGHLIGHT_FILL_MAX = 1;
const HIGHLIGHT_FILL_STEP = 0.01;

const HIGHLIGHT_BRIGHTEN_MIN = 0;
const HIGHLIGHT_BRIGHTEN_MAX = 1;
const HIGHLIGHT_BRIGHTEN_STEP = 0.01;

const HIGHLIGHT_THICKEN_MIN = 0;
const HIGHLIGHT_THICKEN_MAX = 5;
const HIGHLIGHT_THICKEN_STEP = 1;

// Train track "draw distance" is presented inverted: a higher slider value means
// tracks stay visible when more zoomed out, i.e. a lower railMinZoom.
const RAIL_ZOOM_MIN = 0;
const RAIL_ZOOM_MAX = 10;
const RAIL_ZOOM_STEP = 0.1;

export class ShowGraphicsSettingsModalEvent {
  constructor(
    public readonly isVisible: boolean = true,
    public readonly shouldPause: boolean = false,
    public readonly isPaused: boolean = false,
  ) {}
}

@customElement("graphics-settings-modal")
export class GraphicsSettingsModal extends LitElement implements Controller {
  public eventBus: EventBus;
  public userSettings: UserSettings;

  @state()
  private isVisible: boolean = false;

  @query(".modal-overlay")
  private modalOverlay!: HTMLElement;

  @property({ type: Boolean })
  shouldPause = false;

  @property({ type: Boolean })
  wasPausedWhenOpened = false;

  init() {
    this.eventBus.on(ShowGraphicsSettingsModalEvent, (event) => {
      this.isVisible = event.isVisible;
      this.shouldPause = event.shouldPause;
      this.wasPausedWhenOpened = event.isPaused;
      this.pauseGame(true);
      this.requestUpdate();
    });
  }

  private pauseGame(pause: boolean) {
    if (this.shouldPause && !this.wasPausedWhenOpened) {
      if (pause) {
        crazyGamesSDK.gameplayStop();
      } else {
        crazyGamesSDK.gameplayStart();
      }
      this.eventBus.emit(new PauseGameIntentEvent(pause));
    }
  }

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("click", this.handleOutsideClick, true);
    window.addEventListener("keydown", this.handleKeyDown);
  }

  disconnectedCallback() {
    window.removeEventListener("click", this.handleOutsideClick, true);
    window.removeEventListener("keydown", this.handleKeyDown);
    super.disconnectedCallback();
  }

  private handleOutsideClick = (event: MouseEvent) => {
    if (
      this.isVisible &&
      this.modalOverlay &&
      event.target === this.modalOverlay
    ) {
      this.closeModal();
    }
  };

  private handleKeyDown = (event: KeyboardEvent) => {
    if (this.isVisible && event.key === "Escape") {
      this.closeModal();
    }
  };

  public closeModal() {
    this.isVisible = false;
    this.requestUpdate();
    this.pauseGame(false);
  }

  private currentNameScale(): number {
    return (
      this.userSettings.graphicsOverrides().name?.nameScaleFactor ??
      renderDefaults.name.nameScaleFactor
    );
  }

  private currentNameCull(): number {
    return (
      this.userSettings.graphicsOverrides().name?.cullThreshold ??
      renderDefaults.name.cullThreshold
    );
  }

  private patchName(patch: Partial<GraphicsOverrides["name"]>) {
    const current = this.userSettings.graphicsOverrides();
    this.userSettings.setGraphicsOverrides({
      ...current,
      name: { ...current.name, ...patch },
    });
    this.requestUpdate();
  }

  private patchStructure(patch: Partial<GraphicsOverrides["structure"]>) {
    const current = this.userSettings.graphicsOverrides();
    this.userSettings.setGraphicsOverrides({
      ...current,
      structure: { ...current.structure, ...patch },
    });
    this.requestUpdate();
  }

  private patchMapOverlay(patch: Partial<GraphicsOverrides["mapOverlay"]>) {
    const current = this.userSettings.graphicsOverrides();
    this.userSettings.setGraphicsOverrides({
      ...current,
      mapOverlay: { ...current.mapOverlay, ...patch },
    });
    this.requestUpdate();
  }

  private patchRailroad(patch: Partial<GraphicsOverrides["railroad"]>) {
    const current = this.userSettings.graphicsOverrides();
    this.userSettings.setGraphicsOverrides({
      ...current,
      railroad: { ...current.railroad, ...patch },
    });
    this.requestUpdate();
  }

  private currentHighlightFill(): number {
    return (
      this.userSettings.graphicsOverrides().mapOverlay?.highlightFillBrighten ??
      renderDefaults.mapOverlay.highlightFillBrighten
    );
  }

  private currentHighlightBrighten(): number {
    return (
      this.userSettings.graphicsOverrides().mapOverlay?.highlightBrighten ??
      renderDefaults.mapOverlay.highlightBrighten
    );
  }

  private currentHighlightThicken(): number {
    return (
      this.userSettings.graphicsOverrides().mapOverlay?.highlightThicken ??
      renderDefaults.mapOverlay.highlightThicken
    );
  }

  private currentRailMinZoom(): number {
    return (
      this.userSettings.graphicsOverrides().railroad?.railMinZoom ??
      renderDefaults.railroad.railMinZoom
    );
  }

  private onHighlightFillChange(event: Event) {
    const value = parseFloat((event.target as HTMLInputElement).value);
    this.patchMapOverlay({ highlightFillBrighten: value });
  }

  private onHighlightBrightenChange(event: Event) {
    const value = parseFloat((event.target as HTMLInputElement).value);
    this.patchMapOverlay({ highlightBrighten: value });
  }

  private onHighlightThickenChange(event: Event) {
    const value = parseFloat((event.target as HTMLInputElement).value);
    this.patchMapOverlay({ highlightThicken: value });
  }

  private onRailDrawDistanceChange(event: Event) {
    const drawDistance = parseFloat((event.target as HTMLInputElement).value);
    // Invert: higher draw distance => tracks visible when more zoomed out.
    this.patchRailroad({ railMinZoom: RAIL_ZOOM_MAX - drawDistance });
  }

  private currentClassicIcons(): boolean {
    return (
      this.userSettings.graphicsOverrides().structure?.classicIcons ?? false
    );
  }

  private onToggleClassicIcons() {
    this.patchStructure({ classicIcons: !this.currentClassicIcons() });
  }

  private patchPassEnabled(patch: Partial<GraphicsOverrides["passEnabled"]>) {
    const current = this.userSettings.graphicsOverrides();
    this.userSettings.setGraphicsOverrides({
      ...current,
      passEnabled: { ...current.passEnabled, ...patch },
    });
    this.requestUpdate();
  }

  private currentSpecialEffects(): boolean {
    return (
      this.userSettings.graphicsOverrides().passEnabled?.fx ??
      renderDefaults.passEnabled.fx
    );
  }

  private onToggleSpecialEffects() {
    this.patchPassEnabled({ fx: !this.currentSpecialEffects() });
  }

  private onNameScaleChange(event: Event) {
    const value = parseFloat((event.target as HTMLInputElement).value);
    this.patchName({ nameScaleFactor: value });
  }

  private onNameCullChange(event: Event) {
    const value = parseFloat((event.target as HTMLInputElement).value);
    this.patchName({ cullThreshold: value });
  }

  private currentDarkNames(): boolean {
    return (
      this.userSettings.graphicsOverrides().name?.darkNames ??
      !renderDefaults.name.fillUsePlayerColor
    );
  }

  private onToggleNamesColored() {
    this.patchName({ darkNames: !this.currentDarkNames() });
  }

  private onResetClick() {
    this.userSettings.setGraphicsOverrides({});
    this.requestUpdate();
  }

  /**
   * terron 16.10 (владелец: «и где здесь кнопка назад»): окно графики
   * открывается из настроек — назад возвращает на их вкладку «Графика»,
   * пауза матча не снимается.
   */
  private onBack() {
    this.isVisible = false;
    this.requestUpdate();
    this.eventBus.emit(
      new ShowSettingsModalEvent(
        true,
        this.shouldPause,
        this.wasPausedWhenOpened,
        "graphics",
      ),
    );
  }

  render() {
    if (!this.isVisible) return null;

    const nameScale = this.currentNameScale();
    const nameCull = this.currentNameCull();
    const namesColored = !this.currentDarkNames();
    const classicIcons = this.currentClassicIcons();
    const highlightFill = this.currentHighlightFill();
    const highlightBrighten = this.currentHighlightBrighten();
    const highlightThicken = this.currentHighlightThicken();
    const railDrawDistance = RAIL_ZOOM_MAX - this.currentRailMinZoom();

    return html`
      ${TSM_STYLE}
      <div
        class="modal-overlay tsm-overlay tsm-root"
        @contextmenu=${(e: Event) => e.preventDefault()}
      >
        <div class="tsm-panel">
          <div class="tsm-head">
            <div class="tsm-title">
              <button class="tsm-back" @click=${() => this.onBack()}>
                ‹ ${L("Назад", "Back")}
              </button>
              ${translateText("graphics_setting.title")}
            </div>
            <button
              class="tsm-close"
              aria-label=${L("Закрыть", "Close")}
              @click=${() => this.closeModal()}
            >
              ×
            </button>
          </div>
          <div class="tsm-body" style="border-top:1px solid #3c4630">
            <div class="tsm-sec">
              ${translateText("graphics_setting.section_name_labels")}
            </div>
            ${tsmSliderRow(
              translateText("graphics_setting.name_scale_label"),
              "",
              NAME_SCALE_MIN,
              NAME_SCALE_MAX,
              NAME_SCALE_STEP,
              nameScale,
              nameScale.toFixed(2),
              (e) => this.onNameScaleChange(e),
            )}
            ${tsmSliderRow(
              translateText("graphics_setting.name_cull_label"),
              translateText("graphics_setting.name_cull_desc"),
              NAME_CULL_MIN,
              NAME_CULL_MAX,
              NAME_CULL_STEP,
              nameCull,
              nameCull.toFixed(3),
              (e) => this.onNameCullChange(e),
            )}
            ${tsmToggleRow(
              null,
              translateText("graphics_setting.colored_names_label"),
              translateText("graphics_setting.colored_names_desc"),
              namesColored,
              () => this.onToggleNamesColored(),
            )}
            <div class="tsm-sec">
              ${translateText("graphics_setting.section_structure_icons")}
            </div>
            ${tsmToggleRow(
              null,
              translateText("graphics_setting.classic_icons_label"),
              translateText("graphics_setting.classic_icons_desc"),
              classicIcons,
              () => this.onToggleClassicIcons(),
            )}
            <div class="tsm-sec">
              ${translateText("graphics_setting.section_map")}
            </div>
            ${tsmSliderRow(
              translateText("graphics_setting.highlight_fill_label"),
              translateText("graphics_setting.highlight_fill_desc"),
              HIGHLIGHT_FILL_MIN,
              HIGHLIGHT_FILL_MAX,
              HIGHLIGHT_FILL_STEP,
              highlightFill,
              highlightFill.toFixed(2),
              (e) => this.onHighlightFillChange(e),
            )}
            ${tsmSliderRow(
              translateText("graphics_setting.highlight_brighten_label"),
              translateText("graphics_setting.highlight_brighten_desc"),
              HIGHLIGHT_BRIGHTEN_MIN,
              HIGHLIGHT_BRIGHTEN_MAX,
              HIGHLIGHT_BRIGHTEN_STEP,
              highlightBrighten,
              highlightBrighten.toFixed(2),
              (e) => this.onHighlightBrightenChange(e),
            )}
            ${tsmSliderRow(
              translateText("graphics_setting.highlight_thicken_label"),
              translateText("graphics_setting.highlight_thicken_desc"),
              HIGHLIGHT_THICKEN_MIN,
              HIGHLIGHT_THICKEN_MAX,
              HIGHLIGHT_THICKEN_STEP,
              highlightThicken,
              highlightThicken.toFixed(0),
              (e) => this.onHighlightThickenChange(e),
            )}
            ${tsmSliderRow(
              translateText("graphics_setting.rail_distance_label"),
              translateText("graphics_setting.rail_distance_desc"),
              RAIL_ZOOM_MIN,
              RAIL_ZOOM_MAX,
              RAIL_ZOOM_STEP,
              railDrawDistance,
              railDrawDistance.toFixed(1),
              (e) => this.onRailDrawDistanceChange(e),
            )}
            <div class="tsm-sec">
              ${translateText("graphics_setting.section_effects")}
            </div>
            ${tsmToggleRow(
              null,
              translateText("user_setting.special_effects_label"),
              translateText("user_setting.special_effects_desc"),
              this.currentSpecialEffects(),
              () => this.onToggleSpecialEffects(),
            )}
          </div>
          <button class="tsm-exit tsm-reset" @click=${() => this.onResetClick()}>
            <span>${translateText("graphics_setting.reset_label")}</span>
          </button>
        </div>
      </div>
    `;
  }
}
