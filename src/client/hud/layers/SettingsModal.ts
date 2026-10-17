import { html, LitElement, TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { crazyGamesSDK } from "src/client/CrazyGamesSDK";
import { PauseGameIntentEvent } from "src/client/Transport";
import { EventBus } from "../../../core/EventBus";
import { GameView } from "../../../core/game/GameView";
import { AimLayout, UserSettings } from "../../../core/game/UserSettings";
import { aimLayoutsForSettings } from "../../AimLayouts";
import { Controller } from "../../Controller";
import {
  AlternateViewEvent,
  RefreshGraphicsEvent,
  ToggleRenderDebugGuiEvent,
} from "../../InputHandler";
import { isNativeApp } from "../../Platform";
import { softHome } from "../../SoftNavigate";
import {
  launchTutorial,
  shouldShowTutorialEntry,
  tutorialButton,
} from "../../Tutorial";
import { L, translateText } from "../../Utils";
import { isMuted, setMutedByUser } from "../../sound/AudioBus";
import {
  SetBackgroundMusicVolumeEvent,
  SetSoundEffectsVolumeEvent,
} from "../../sound/Sounds";
import { uiIcon } from "../../components/ui/UiIcon";
import { TSM_STYLE, tsmIcon, tsmToggleRow } from "../SettingsUi";
import { ShowGraphicsSettingsModalEvent } from "./GraphicsSettingsModal";

// terron: подписи раскладок управления (ленивые — L() читает язык в момент вызова)


export class ShowSettingsModalEvent {
  constructor(
    public readonly isVisible: boolean = true,
    public readonly shouldPause: boolean = false,
    public readonly isPaused: boolean = false,
    /** с какой вкладки открыть (возврат «‹ Назад» из графики) */
    public readonly tab: "main" | "graphics" | "other" = "main",
  ) {}
}

@customElement("settings-modal")
export class SettingsModal extends LitElement implements Controller {
  public eventBus: EventBus;
  public userSettings: UserSettings;
  public game?: GameView; // terron: для escape-открытия в фазе спавна

  @state()
  private isVisible: boolean = false;

  @state()
  private alternateView: boolean = false;

  // terron: mute хранится в UserSettings (settings.musicMuted/soundEffectsMuted) —
  // персистит между сессиями; позиция ползунка громкости — отдельно.

  @query(".modal-overlay")
  private modalOverlay!: HTMLElement;

  @property({ type: Boolean })
  shouldPause = false;

  @property({ type: Boolean })
  wasPausedWhenOpened = false;

  init() {
    this.eventBus.on(ShowSettingsModalEvent, (event) => {
      this.isVisible = event.isVisible;
      this.shouldPause = event.shouldPause;
      this.wasPausedWhenOpened = event.isPaused;
      this.tab = event.tab;
      this.pauseGame(true);
    });
  }

  createRenderRoot() {
    return this;
  }

  private onPlatformAudio = () => {
    this.requestUpdate();
  };

  connectedCallback() {
    super.connectedCallback();
    // Площадка сменила звук → иконки показывают факт (правило 01.08).
    window.addEventListener("platform-audio-changed", this.onPlatformAudio);
    window.addEventListener("click", this.handleOutsideClick, true);
    window.addEventListener("keydown", this.handleKeyDown);
  }

  disconnectedCallback() {
    window.removeEventListener("platform-audio-changed", this.onPlatformAudio);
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
    if (event.key !== "Escape") return;
    // terron: единое ESC-меню = WinModal («Меню»: Продолжить/Покинуть + громкость).
    // Эти настройки по ESC НЕ открываем (иначе лезут два окна). Только закрываем,
    // если уже открыты (например через кнопку Graphics Settings внутри «Меню»).
    if (this.isVisible) {
      this.closeModal();
    }
  };

  public openModal() {
    this.isVisible = true;
    this.requestUpdate();
  }

  public closeModal({ keepPause = false }: { keepPause?: boolean } = {}) {
    this.isVisible = false;
    this.requestUpdate();
    if (!keepPause) this.pauseGame(false);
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

  private onTerrainButtonClick() {
    this.alternateView = !this.alternateView;
    this.eventBus.emit(new AlternateViewEvent(this.alternateView));
    this.requestUpdate();
  }

  private onToggleEmojisButtonClick() {
    this.userSettings.toggleEmojis();
    this.requestUpdate();
  }

  private onToggleAlertFrameButtonClick() {
    this.userSettings.toggleAlertFrame();
    this.requestUpdate();
  }

  private onToggleDarkModeButtonClick() {
    this.userSettings.toggleDarkMode();
    this.eventBus.emit(new RefreshGraphicsEvent());
    this.requestUpdate();
  }

  private onToggleRandomNameModeButtonClick() {
    this.userSettings.toggleRandomName();
    this.requestUpdate();
  }

  // terron: схема управления (эксперимент) — см. layers/AimControl.ts

  private onPickAimLayout(layout: AimLayout) {
    this.userSettings.setAimLayout(layout);
    this.requestUpdate();
  }

  private onToggleLeftClickOpensMenu() {
    this.userSettings.toggleLeftClickOpenMenu();
    this.requestUpdate();
  }

  private onToggleCursorCostLabelButtonClick() {
    this.userSettings.toggleCursorCostLabel();
    this.requestUpdate();
  }

  private onToggleSkinTrueColors() {
    this.userSettings.toggleSkinTrueColors();
    this.requestUpdate();
  }

  private onToggleLightGraphics() {
    this.userSettings.toggleLightGraphics();
    this.requestUpdate();
  }

  private onToggleAttackingTroopsOverlayButtonClick() {
    this.userSettings.toggleAttackingTroopsOverlay();
    this.requestUpdate();
  }

  private onTogglePerformanceOverlayButtonClick() {
    this.userSettings.togglePerformanceOverlay();
    this.requestUpdate();
  }

  private onRenderDebugGuiButtonClick() {
    this.eventBus.emit(new ToggleRenderDebugGuiEvent());
    this.closeModal();
  }

  private onGraphicsSettingsButtonClick() {
    this.eventBus.emit(
      new ShowGraphicsSettingsModalEvent(
        true,
        this.shouldPause,
        this.wasPausedWhenOpened,
      ),
    );
    this.closeModal({ keepPause: true });
  }

  private onExitButtonClick() {
    // ⚠️ Внутри площадки перезагрузка запрещена (переинициализирует их SDK —
    // прелоадер, разрыв синхронизации, потеря сохранений; жалоба модерации
    // «проиграл забег → вернулся в меню → опять прелоадер»). Мягкий уход
    // останавливает матч и правит адрес через history. Вне площадки — как было.
    if (softHome("/")) return;
    window.location.href = "/";
  }

  private onVolumeChange(event: Event) {
    const volume = parseFloat((event.target as HTMLInputElement).value) / 100;
    this.userSettings.setMusicMuted(false); // драг слайдера снимает mute
    this.userSettings.setBackgroundMusicVolume(volume);
    this.eventBus.emit(new SetBackgroundMusicVolumeEvent(volume));
    this.requestUpdate();
  }

  private onSoundEffectsVolumeChange(event: Event) {
    const volume = parseFloat((event.target as HTMLInputElement).value) / 100;
    this.userSettings.setSoundEffectsMuted(false);
    this.userSettings.setSoundEffectsVolume(volume);
    this.eventBus.emit(new SetSoundEffectsVolumeEvent(volume));
    this.requestUpdate();
  }

  // клик по иконке: mute/unmute — громкость в 0 или назад на позицию слайдера,
  // САМ слайдер (userSettings.*Volume) не меняем.
  private toggleMusicMute() {
    // terron 01.08: ГРОМКОСТЬ ЗДЕСЬ НЕ ТРОГАЕМ. Раньше мут гасил её в ноль —
    // и снятие мута площадкой (оно поднимает только Howl.mute) оставляло
    // нулевую громкость: «включил музыку обратно, а её нет». Мут живёт в шине,
    // громкость — только на ползунке.
    setMutedByUser("music", !isMuted("music")); // шина: плееры + иконки + площадка
    this.requestUpdate();
  }

  private toggleSfxMute() {
    setMutedByUser("sfx", !isMuted("sfx")); // шина: плееры + иконки + площадка
    this.requestUpdate();
  }

  // ── terron 16.10: настройки в НАШЕМ дизайне (владелец: «в нашем дизайне,
  // а не опенфронта; 2–3 таба; на основной — то, что нужно прям щас: звук и
  // управление; таблетки вместо текста включено/выключено»). Стиль — тот же
  // язык, что у прицельного HUD: тёмное стекло, квадратные углы, золото.
  @state()
  private tab: "main" | "graphics" | "other" = "main";

  private toggleRow(
    icon: string | TemplateResult,
    label: string,
    desc: string,
    on: boolean,
    onClick: () => void,
  ) {
    return tsmToggleRow(icon, label, desc, on, onClick);
  }

  private volumeRow(
    kind: "music" | "sfx",
    label: string,
    value: number,
    onInput: (e: Event) => void,
  ) {
    const muted = isMuted(kind);
    const icon =
      kind === "music"
        ? html`<span style="display:inline-flex;opacity:${muted ? 0.35 : 1}"
            >${uiIcon("music", 20)}</span
          >`
        : html`<svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="currentColor"
            style="opacity:${muted ? 0.35 : 1}"
          >
            <path d="M4 9v6h4l5 4V5L8 9H4z" />
            <path
              d="M16 8.5a4.5 4.5 0 010 7"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
            />
            <path
              d="M18.5 6a8 8 0 010 12"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
            />
          </svg>`;
    return html`<div class="tsm-row tsm-static">
      <button
        class="tsm-mute"
        title=${muted ? L("Включить звук", "Unmute") : L("Выключить звук", "Mute")}
        @click=${() =>
          kind === "music" ? this.toggleMusicMute() : this.toggleSfxMute()}
      >
        ${icon}
        ${muted ? html`<span class="tsm-strike"></span>` : ""}
      </button>
      <div class="tsm-txt">
        <div class="tsm-lbl">${label}</div>
        <input
          class="tsm-range"
          type="range"
          min="0"
          max="100"
          .value=${String(value * 100)}
          @input=${onInput}
        />
      </div>
      <div class="tsm-val">${Math.round(value * 100)}%</div>
    </div>`;
  }

  private renderMain() {
    const layouts = aimLayoutsForSettings();
    const cur = this.userSettings.aimLayout();
    return html`
      ${shouldShowTutorialEntry()
        ? tutorialButton(() => {
            this.closeModal();
            void launchTutorial(this);
          })
        : ""}
      <div class="tsm-sec">${L("Звук", "Sound")}</div>
      ${this.volumeRow(
        "music",
        translateText("user_setting.background_music_volume"),
        this.userSettings.backgroundMusicVolume(),
        (e) => this.onVolumeChange(e),
      )}
      ${this.volumeRow(
        "sfx",
        translateText("user_setting.sound_effects_volume"),
        this.userSettings.soundEffectsVolume(),
        (e) => this.onSoundEffectsVolumeChange(e),
      )}
      <div class="tsm-sec">${L("Управление", "Controls")}</div>
      <div class="tsm-seg">
        ${layouts.map(
          ([id, label]) =>
            html`<button
              class="tsm-seg-btn ${cur === id ? "tsm-seg-on" : ""}"
              @click=${() => this.onPickAimLayout(id)}
            >
              ${label()}
            </button>`,
        )}
      </div>
      <div class="tsm-note">
        ${L(
          "Быстрое — прицел и строка кнопок под рукой. Классика — радиальное меню, как раньше.",
          "Quick: a crosshair and a row of buttons at hand. Classic: the radial menu, as before.",
        )}
      </div>
      ${isNativeApp()
        ? ""
        : this.toggleRow(
            uiIcon("mouse", 20),
            translateText("user_setting.left_click_menu"),
            translateText("user_setting.left_click_desc"),
            this.userSettings.leftClickOpensMenu(),
            () => this.onToggleLeftClickOpensMenu(),
          )}
    `;
  }

  private renderGraphics() {
    return html`
      <button class="tsm-row" @click=${this.onGraphicsSettingsButtonClick}>
        ${tsmIcon(uiIcon("adjustments", 20))}
        <div class="tsm-txt">
          <div class="tsm-lbl">
            ${translateText("user_setting.graphics_settings_label")}
          </div>
          <div class="tsm-desc">
            ${translateText("user_setting.graphics_settings_desc")}
          </div>
        </div>
        <span class="tsm-go">›</span>
      </button>
      ${this.toggleRow(
        uiIcon("feather", 20),
        L("Лёгкая графика", "Light graphics"),
        L(
          "Меньше разрешение, без света и свечения — если лагает или сбоит видеокарта. Со следующего матча.",
          "Lower resolution, no lighting or glow — if it lags or the GPU fails. From the next match.",
        ),
        this.userSettings.lightGraphics(),
        () => this.onToggleLightGraphics(),
      )}
      ${this.toggleRow(
        uiIcon("mountain", 20),
        translateText("user_setting.toggle_terrain"),
        translateText("user_setting.toggle_view_desc"),
        this.alternateView,
        () => this.onTerrainButtonClick(),
      )}
      ${this.toggleRow(
        uiIcon("moon", 20),
        translateText("user_setting.dark_mode_label"),
        translateText("user_setting.dark_mode_desc"),
        this.userSettings.darkMode(),
        () => this.onToggleDarkModeButtonClick(),
      )}
      ${this.toggleRow(
        uiIcon("palette", 20),
        L("Истинные цвета скинов", "True skin colors"),
        L(
          "Флаги и скины в чистом цвете — без затемнения и тинта территории",
          "Flags and skins in pure color — no territory dimming or tint",
        ),
        this.userSettings.skinTrueColors(),
        () => this.onToggleSkinTrueColors(),
      )}
      ${this.toggleRow(
        uiIcon("bellRinging", 20),
        translateText("user_setting.alert_frame_label"),
        translateText("user_setting.alert_frame_desc"),
        this.userSettings.alertFrame(),
        () => this.onToggleAlertFrameButtonClick(),
      )}
      ${this.toggleRow(
        uiIcon("swords", 20),
        translateText("user_setting.attacking_troops_overlay_label"),
        translateText("user_setting.attacking_troops_overlay_desc"),
        this.userSettings.attackingTroopsOverlay(),
        () => this.onToggleAttackingTroopsOverlayButtonClick(),
      )}
      ${this.toggleRow(
        uiIcon("tag", 20),
        translateText("user_setting.cursor_cost_label_label"),
        translateText("user_setting.cursor_cost_label_desc"),
        this.userSettings.cursorCostLabel(),
        () => this.onToggleCursorCostLabelButtonClick(),
      )}
    `;
  }

  private renderOther() {
    return html`
      ${this.toggleRow(
        uiIcon("mood", 20),
        translateText("user_setting.emojis_label"),
        translateText("user_setting.emojis_desc"),
        this.userSettings.emojis(),
        () => this.onToggleEmojisButtonClick(),
      )}
      ${this.toggleRow(
        uiIcon("incognito", 20),
        translateText("user_setting.anonymous_names_label"),
        translateText("user_setting.anonymous_names_desc"),
        this.userSettings.anonymousNames(),
        () => this.onToggleRandomNameModeButtonClick(),
      )}
      ${isNativeApp()
        ? ""
        : html`<div class="tsm-sec">
              ${translateText("user_setting.development_only")}
            </div>
            ${this.toggleRow(
              uiIcon("activity", 20),
              translateText("user_setting.performance_overlay_label"),
              translateText("user_setting.performance_overlay_desc"),
              this.userSettings.performanceOverlay(),
              () => this.onTogglePerformanceOverlayButtonClick(),
            )}
            <button class="tsm-row" @click=${this.onRenderDebugGuiButtonClick}>
              ${tsmIcon(uiIcon("bug", 20))}
              <div class="tsm-txt">
                <div class="tsm-lbl">
                  ${translateText("user_setting.render_debug_gui")}
                </div>
                <div class="tsm-desc">
                  ${translateText("user_setting.render_debug_gui_desc")}
                </div>
              </div>
              <span class="tsm-go">›</span>
            </button>`}
    `;
  }

  render() {
    if (!this.isVisible) {
      return null;
    }
    const tabs: ["main" | "graphics" | "other", string][] = [
      ["main", L("Основное", "Main")],
      ["graphics", L("Графика", "Graphics")],
      ["other", L("Прочее", "Other")],
    ];
    return html`
      ${TSM_STYLE}
      <div
        class="modal-overlay tsm-overlay tsm-root"
        @contextmenu=${(e: Event) => e.preventDefault()}
      >
        <div class="tsm-panel">
          <div class="tsm-head">
            <div class="tsm-title">
              ${uiIcon("settings", 18)}
              ${L("Настройки", "Settings")}
            </div>
            <button
              class="tsm-close"
              aria-label=${L("Закрыть", "Close")}
              @click=${() => this.closeModal()}
            >
              ×
            </button>
          </div>
          <div class="tsm-tabs">
            ${tabs.map(
              ([id, label]) =>
                html`<button
                  class="tsm-tab ${this.tab === id ? "tsm-tab-on" : ""}"
                  @click=${() => (this.tab = id)}
                >
                  ${label}
                </button>`,
            )}
          </div>
          <div class="tsm-body">
            ${this.tab === "main"
              ? this.renderMain()
              : this.tab === "graphics"
                ? this.renderGraphics()
                : this.renderOther()}
          </div>
          <button class="tsm-exit" @click=${this.onExitButtonClick}>
            ${uiIcon("logout", 18)}
            <span>${translateText("user_setting.exit_game_label")}</span>
          </button>
        </div>
      </div>
    `;
  }
}
