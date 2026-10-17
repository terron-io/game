import {
  LitElement,
  SVGTemplateResult,
  TemplateResult,
  html,
  nothing,
  svg,
} from "lit";
import { customElement, property } from "lit/decorators.js";
import { assetUrl } from "../../core/AssetUrls";
import {
  Difficulty,
  Duos,
  GameMapType,
  GameMode,
  HumansVsNations,
  Quads,
  Trios,
  Ultimates,
  UnitType,
} from "../../core/game/Game";
import { TeamCountConfig } from "../../core/Schemas";
import "../EqualAreaMaps";
import { unitMeta } from "../UnitCatalog";
import { translateText } from "../Utils";
import "./Difficulties";
import "./FluentSlider";
import "./map/MapPicker";

const ACTIVE_CARD =
  "bg-malibu-blue/20 border-malibu-blue/50 shadow-[var(--shadow-malibu-blue)]";
const INACTIVE_CARD =
  "bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20";

const DISABLED_CARD =
  "w-full rounded-xl border transition-all duration-200 opacity-30 grayscale cursor-not-allowed bg-white/5 border-white/5";

function cardClass(active: boolean, extra = ""): string {
  return `w-full rounded-xl border cursor-pointer transition-all duration-200 active:scale-95 ${extra} ${active ? ACTIVE_CARD : INACTIVE_CARD}`;
}

const CARD_LABEL_CLASS =
  "text-xs uppercase font-bold tracking-wider leading-tight break-words hyphens-auto";

const DIFFICULTY_OPTIONS = Object.entries(Difficulty).filter(([key]) =>
  isNaN(Number(key)),
) as Array<[string, Difficulty]>;
const TEAM_COUNT_OPTIONS: TeamCountConfig[] = [
  2,
  3,
  4,
  5,
  6,
  7,
  Quads,
  Trios,
  Duos,
  HumansVsNations,
];

function stateTextClass(active: boolean): string {
  return active ? "text-white" : "text-white/60";
}

function renderTextCardButton(
  label: string,
  active: boolean,
  onClick: () => void,
  cardExtraClass: string,
): TemplateResult {
  return html`
    <button class="${cardClass(active, cardExtraClass)}" @click=${onClick}>
      <span class="${CARD_LABEL_CLASS} ${stateTextClass(active)}">
        ${label}
      </span>
    </button>
  `;
}

function renderSection(
  iconSvg: SVGTemplateResult,
  colorClass: string,
  bgClass: string,
  titleKey: string,
  content: TemplateResult | TemplateResult[],
  sectionClass = "space-y-6",
  // terron 26.09: элемент справа в заголовке секции («Честные размеры» у карты).
  extra: TemplateResult | typeof nothing = nothing,
): TemplateResult {
  return html`
    <section class=${sectionClass}>
      ${renderSectionHeader(iconSvg, colorClass, bgClass, titleKey, extra)}
      ${content}
    </section>
  `;
}

// terron: карточки отключения юнитов — С ИКОНКАМИ, порядок = панель стройки на
// десктопе (UnitDisplay) + лодка в конце. МИРВ переехал в подсекцию «Ультимейты».
export const unitOptions: {
  type: UnitType;
  translationKey: string;
  icon: string;
}[] = [
  {
    type: UnitType.City,
    translationKey: "unit_type.city",
    icon: assetUrl("images/CityIconWhite.svg"),
  },
  {
    type: UnitType.Factory,
    translationKey: "unit_type.factory",
    icon: assetUrl("images/FactoryIconWhite.svg"),
  },
  {
    type: UnitType.Port,
    translationKey: "unit_type.port",
    icon: assetUrl("images/PortIcon.svg"),
  },
  {
    type: UnitType.DefensePost,
    translationKey: "unit_type.defense_post",
    icon: assetUrl("images/ShieldIconWhite.svg"),
  },
  {
    type: UnitType.Airport,
    translationKey: "unit_type.airport",
    icon: assetUrl("images/AirportIconWhite.svg"),
  },
  {
    type: UnitType.MissileSilo,
    translationKey: "unit_type.missile_silo",
    icon: assetUrl("images/MissileSiloIconWhite.svg"),
  },
  {
    type: UnitType.SAMLauncher,
    translationKey: "unit_type.sam_launcher",
    icon: assetUrl("images/SamLauncherIconWhite.svg"),
  },
  {
    type: UnitType.Warship,
    translationKey: "unit_type.warship",
    icon: assetUrl("images/BattleshipIconWhite.svg"),
  },
  {
    type: UnitType.AtomBomb,
    translationKey: "unit_type.atom_bomb",
    icon: assetUrl("images/NukeIconWhite.svg"),
  },
  {
    type: UnitType.HydrogenBomb,
    translationKey: "unit_type.hydrogen_bomb",
    icon: assetUrl("images/MushroomCloudIconWhite.svg"),
  },
  {
    type: UnitType.TransportShip,
    translationKey: "unit_type.boat",
    icon: assetUrl("images/BoatIconWhite.svg"),
  },
];

// terron: ультимейты — порядок как в чузере на десктопе (Ultimates.types).
// МИРВ — «базовый» ультимейт: при выключенном мастер-рычажке блокировать можно
// только его; остальные принудительно выключены.
// terron: список ульт-тогглов лобби ВЫВОДИТСЯ из реестра доступных ульт
// (Ultimates + UnitCatalog), а НЕ хардкодится — новая ульта появляется тут сама.
export const ultimateOptions: {
  type: UnitType;
  translationKey: string;
  icon: string;
}[] = Ultimates.types.map((t) => {
  const m = unitMeta(t);
  return {
    type: t,
    // ⚠️ Нет записи в каталоге — показываем СЫРОЙ тип и пустую иконку, а не
    // подставляем МИРВ. Фолбэк, который вместо «не знаю» называет другую ульту,
    // читается как правда: ровно так «Небо наше» подписывалось МЕДИЕЙ (31.08).
    // Сегодня ветка мёртвая — её держит тест «ульты описаны в каталоге».
    translationKey: m ? `unit_type.${m.key}` : String(t),
    icon: m?.icon ?? "",
  };
});

const NON_MIRV_ULTS = ultimateOptions
  .map((o) => o.type)
  .filter((t) => t !== UnitType.MIRV);

const MAP_ICON = svg`<path
  d="M21.731 2.269a2.625 2.625 0 00-3.712 0l-1.157 1.157 3.712 3.712 1.157-1.157a2.625 2.625 0 000-3.712zM19.513 8.199l-3.712-3.712-12.15 12.15a5.25 5.25 0 00-1.32 2.214l-.8 2.685a.75.75 0 00.933.933l2.685-.8a5.25 5.25 0 002.214-1.32L19.513 8.2z"
/>`;

const DIFFICULTY_ICON = svg`<path
  fill-rule="evenodd"
  d="M12.97 3.97a.75.75 0 011.06 0l7.5 7.5a.75.75 0 010 1.06l-7.5 7.5a.75.75 0 11-1.06-1.06l6.22-6.22H3a.75.75 0 010-1.5h16.19l-6.22-6.22a.75.75 0 010-1.06z"
  clip-rule="evenodd"
/>`;

const MODE_ICON = svg`<path
  d="M11.25 4.533A9.707 9.707 0 006 3a9.735 9.735 0 00-3.25.555.75.75 0 00-.5.707v14.25a.75.75 0 001 .707A8.237 8.237 0 016 18.75c1.995 0 3.823.707 5.25 1.886V4.533zM12.75 20.636A8.214 8.214 0 0118 18.75c.966 0 1.89.166 2.75.47a.75.75 0 001-.708V4.262a.75.75 0 00-.5-.707A9.735 9.735 0 0018 3a9.707 9.707 0 00-5.25 1.533v16.103z"
/>`;

const OPTIONS_ICON = svg`<path
  fill-rule="evenodd"
  d="M11.078 2.25c-.917 0-1.699.663-1.85 1.567L9.05 4.889c-.02.12-.115.26-.297.348a7.493 7.493 0 00-.986.57c-.166.115-.334.126-.45.083L6.3 5.508a1.875 1.875 0 00-2.282.819l-.922 1.597a1.875 1.875 0 00.432 2.385l.84.692c.095.078.17.229.154.43a7.598 7.598 0 000 1.139c.015.2-.059.352-.153.43l-.841.692a1.875 1.875 0 00-.432 2.385l.922 1.597a1.875 1.875 0 002.282.818l1.019-.382c.115-.043.283-.031.45.082.312.214.641.405.985.57.182.088.277.228.297.35l.178 1.071c.151.904.933 1.567 1.85 1.567h1.844c.916 0 1.699-.663 1.85-1.567l.178-1.072c.02-.12.114-.26.297-.349.344-.165.673-.356.985-.57.167-.114.335-.125.45-.082l1.02.382a1.875 1.875 0 002.28-.819l.922-1.597a1.875 1.875 0 00-.432-2.385l-.84-.692c-.095-.078-.17-.229-.154-.43a7.614 7.614 0 000-1.139c-.016-.2.059-.352.153-.43l.84-.692c.708-.582.891-1.59.433-2.385l-.922-1.597a1.875 1.875 0 00-2.282-.818l-1.02.382c-.114.043-.282.031-.449-.083a7.49 7.49 0 00-.985-.57c-.183-.087-.277-.227-.297-.348l-.179-1.072a1.875 1.875 0 00-1.85-1.567h-1.843zM12 15.75a3.75 3.75 0 100-7.5 3.75 3.75 0 000 7.5z"
  clip-rule="evenodd"
/>`;

const HOST_CHEATS_ICON = svg`<path
  fill-rule="evenodd"
  d="M10.788 3.21c.448-1.077 1.976-1.077 2.424 0l2.082 5.006 5.404.434c1.164.093 1.636 1.545.749 2.305l-4.117 3.527 1.257 5.273c.271 1.136-.964 2.033-1.96 1.425L12 18.354 7.373 21.18c-.996.608-2.231-.29-1.96-1.425l1.257-5.273-4.117-3.527c-.887-.76-.415-2.212.749-2.305l5.404-.434 2.082-5.005Z"
  clip-rule="evenodd"
/>`;

const ENABLES_ICON = svg`<path
  fill-rule="evenodd"
  d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25zm0 8.625a1.125 1.125 0 100 2.25 1.125 1.125 0 000-2.25zM15.375 12a1.125 1.125 0 112.25 0 1.125 1.125 0 01-2.25 0zM7.5 10.875a1.125 1.125 0 100 2.25 1.125 1.125 0 000-2.25z"
  clip-rule="evenodd"
/>`;

function renderSectionHeader(
  iconSvg: SVGTemplateResult,
  colorClass: string,
  bgClass: string,
  titleKey: string,
  extra: TemplateResult | typeof nothing = nothing,
): TemplateResult {
  return html`
    <div class="flex items-center gap-4 pb-2 border-b border-white/10">
      <div
        class="w-8 h-8 rounded-lg flex items-center justify-center ${bgClass} ${colorClass}"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="currentColor"
          class="w-5 h-5"
        >
          ${iconSvg}
        </svg>
      </div>
      <h3 class="text-lg font-bold text-white uppercase tracking-wider">
        ${translateText(titleKey)}
      </h3>
      ${extra}
    </div>
  `;
}

export interface ToggleOptionConfig {
  labelKey: string;
  checked: boolean;
  hidden?: boolean;
}

export interface GameConfigSettingsData {
  map: {
    selected: GameMapType;
    useRandom: boolean;
    randomMapDivider?: boolean;
    showMedals?: boolean;
    mapWins?: Map<GameMapType, Set<Difficulty>>;
  };
  difficulty: {
    selected: Difficulty;
    disabled: boolean;
  };
  gameMode: {
    selected: GameMode;
  };
  teamCount: {
    selected: TeamCountConfig;
  };
  options: {
    titleKey: string;
    bots: {
      value: number;
      labelKey: string;
      disabledKey: string;
    };
    nations?: {
      value: number;
      defaultValue?: number;
      labelKey: string;
      disabledKey: string;
      hidden?: boolean;
    };
    toggles: ToggleOptionConfig[];
    inputCards: TemplateResult[];
  };
  hostCheats?: {
    titleKey: string;
    visible: boolean;
    toggles: ToggleOptionConfig[];
    inputCards: TemplateResult[];
  };
  unitTypes: {
    titleKey: string;
    disabledUnits: UnitType[];
  };
}

@customElement("game-config-settings")
export class GameConfigSettings extends LitElement {
  @property({ attribute: false }) settings?: GameConfigSettingsData;
  @property({ attribute: false }) sectionGapClass = "space-y-6";
  // terron спидран: лобби открыто из рейтинга — конфиг зафиксирован, чтобы
  // забег ТОЧНО зачёлся. Гасим все секции, КРОМЕ сложности: сложность — это
  // ось категорий топа, её менять можно. Разлочка — кнопкой в HostLobbyModal.
  @property({ attribute: false }) lockedExceptDifficulty = false;

  createRenderRoot() {
    return this;
  }

  private emit<T>(name: string, detail: T) {
    this.dispatchEvent(
      new CustomEvent(name, {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handleSelectMap = (map: GameMapType) => {
    this.emit("map-selected", { map });
  };

  private handleSelectRandom = () => {
    this.emit("random-map-selected", {});
  };

  private handleDifficultySelect = (difficulty: Difficulty) => {
    this.emit("difficulty-selected", { difficulty });
  };

  private handleGameModeSelect = (mode: GameMode) => {
    this.emit("game-mode-selected", { mode });
  };

  private handleTeamCountSelect = (count: TeamCountConfig) => {
    this.emit("team-count-selected", { count });
  };

  private handleOptionToggle = (toggle: ToggleOptionConfig) => {
    this.emit("option-toggle-changed", {
      labelKey: toggle.labelKey,
      checked: !toggle.checked,
    });
  };

  private handleBotsChanged = (event: Event) => {
    const customEvent = event as CustomEvent<{ value: number }>;
    this.emit("bots-changed", customEvent.detail);
  };

  private handleNationsChanged = (event: Event) => {
    const customEvent = event as CustomEvent<{ value: number }>;
    this.emit("nations-changed", customEvent.detail);
  };

  private handleHostCheatToggle = (toggle: ToggleOptionConfig) => {
    this.emit("host-cheat-toggle-changed", {
      labelKey: toggle.labelKey,
      checked: !toggle.checked,
    });
  };

  private handleUnitToggle = (unit: UnitType, checked: boolean) => {
    this.emit("unit-toggle-changed", { units: [unit], checked });
  };

  private renderOptionToggle(toggle: ToggleOptionConfig): TemplateResult {
    if (toggle.hidden) return html``;

    return renderTextCardButton(
      translateText(toggle.labelKey),
      toggle.checked,
      () => this.handleOptionToggle(toggle),
      "p-4 text-center",
    );
  }

  // terron: компактная карточка юнита с иконкой (мельче старых, но тыкабельна
  // пальцем: иконка 20px + подпись, p-2).
  private renderUnitCard(
    opt: { type: UnitType; translationKey: string; icon: string },
    disabledUnits: UnitType[],
    locked = false,
  ): TemplateResult {
    const isEnabled = !disabledUnits.includes(opt.type);
    if (locked) {
      return html`
        <div
          class="${DISABLED_CARD} p-2 flex flex-col items-center justify-center gap-1 min-h-[4.5rem]"
        >
          <img src=${opt.icon} class="w-5 h-5 opacity-60" alt="" />
          <span
            class="text-[10px] uppercase font-bold tracking-wide leading-tight text-white/50 text-center"
          >
            ${translateText(opt.translationKey)}
          </span>
        </div>
      `;
    }
    return html`
      <button
        class="${cardClass(
          isEnabled,
          // terron 23.08: ЕДИНАЯ ВЫСОТА. Подписи разной длины («Водородная
          // бомба» переносится на две строки) делали ряды сетки разной высоты
          // — панель выглядела рваной (репорт владельца). min-h + центровка
          // держат карточку одного размера при любой подписи.
          "p-2 flex flex-col items-center justify-center gap-1 min-h-[4.5rem]",
        )}"
        aria-pressed=${isEnabled}
        @click=${() => this.handleUnitToggle(opt.type, isEnabled)}
      >
        <img
          src=${opt.icon}
          class="w-5 h-5 ${isEnabled ? "" : "opacity-40"}"
          alt=""
        />
        <span
          class="text-[10px] uppercase font-bold tracking-wide leading-tight text-center ${stateTextClass(
            isEnabled,
          )}"
        >
          ${translateText(opt.translationKey)}
        </span>
      </button>
    `;
  }

  private renderUnitTypeOptions(disabledUnits: UnitType[]): TemplateResult[] {
    return unitOptions.map((opt) => this.renderUnitCard(opt, disabledUnits));
  }

  // terron: ультимейты — мастер-рычажок + карточки. Мастер OFF = все ульты,
  // кроме «базового» МИРВ, принудительно выключены (их карточки заблокированы).
  private ultimatesMasterOn(disabledUnits: UnitType[]): boolean {
    return !NON_MIRV_ULTS.every((t) => disabledUnits.includes(t));
  }

  // terron 04.10: ОДНО событие на весь мастер-переключатель. Раньше событие
  // уходило на каждую ульту (21 за клик), и лобби на каждое слало конфиг на
  // сервер — датчик config_update_storm ловил это 369 сессиями в неделю.
  private handleUltimatesMaster(disabledUnits: UnitType[]): void {
    const on = this.ultimatesMasterOn(disabledUnits);
    // ON→OFF: выключаем все не-МИРВ; OFF→ON: включаем все не-МИРВ.
    // checked=true в событии значит «был включён, выключить» (как у карточки).
    const units = NON_MIRV_ULTS.filter((t) =>
      on ? !disabledUnits.includes(t) : disabledUnits.includes(t),
    );
    if (units.length > 0)
      this.emit("unit-toggle-changed", { units, checked: on });
  }

  private renderUltimatesBlock(disabledUnits: UnitType[]): TemplateResult {
    const masterOn = this.ultimatesMasterOn(disabledUnits);
    return html`
      <div class="mt-4">
        <div class="flex items-center gap-3 pb-2 border-b border-white/10">
          <h4
            class="text-sm font-bold text-white/80 uppercase tracking-wider flex-1"
          >
            ${translateText("host_modal.ultimates")}
          </h4>
          <button
            role="switch"
            aria-checked=${masterOn}
            title=${translateText("host_modal.ultimates_hint")}
            class="relative w-11 h-6 rounded-full transition-colors duration-200 ${masterOn
              ? "bg-malibu-blue/70"
              : "bg-white/15"}"
            @click=${() => this.handleUltimatesMaster(disabledUnits)}
          >
            <span
              class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform duration-200 ${masterOn
                ? "translate-x-5"
                : ""}"
            ></span>
          </button>
        </div>
        <div class="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2 mt-3">
          ${ultimateOptions.map((opt) =>
            this.renderUnitCard(
              opt,
              disabledUnits,
              !masterOn && opt.type !== UnitType.MIRV,
            ),
          )}
        </div>
      </div>
    `;
  }

  render() {
    if (!this.settings) return nothing;
    const settings = this.settings;
    // Обёртка «только для чтения»: секция видна, но не кликается.
    const lock = (tpl: unknown) =>
      this.lockedExceptDifficulty
        ? html`<div class="pointer-events-none opacity-50 select-none">
            ${tpl}
          </div>`
        : tpl;

    return html`
      <div class=${this.sectionGapClass}>
        ${lock(
          renderSection(
            MAP_ICON,
            "text-aquarius",
            "bg-malibu-blue/20",
            "map.map",
            html`<map-picker
              .selectedMap=${settings.map.selected}
              .useRandomMap=${settings.map.useRandom}
              .randomMapDivider=${settings.map.randomMapDivider ?? false}
              .showMedals=${settings.map.showMedals ?? false}
              .mapWins=${settings.map.mapWins ?? new Map()}
              .onSelectMap=${this.handleSelectMap}
              .onSelectRandom=${this.handleSelectRandom}
            ></map-picker>`,
            "space-y-6",
            html`<equal-area-toggle class="ml-auto"></equal-area-toggle>`,
          ),
        )}
        ${renderSection(
          DIFFICULTY_ICON,
          "text-green-400",
          "bg-green-500/20",
          "difficulty.difficulty",
          html`
            <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
              ${DIFFICULTY_OPTIONS.map(([key, value]) => {
                const isSelected = settings.difficulty.selected === value;
                const isDisabled = settings.difficulty.disabled;
                return html`
                  <button
                    ?disabled=${isDisabled}
                    @click=${() =>
                      !isDisabled &&
                      this.handleDifficultySelect(value as Difficulty)}
                    class="${isDisabled
                      ? `${DISABLED_CARD} flex flex-col items-center p-4 gap-3`
                      : cardClass(
                          isSelected,
                          "flex flex-col items-center p-4 gap-3",
                        )}"
                  >
                    <difficulty-display
                      .difficultyKey=${key}
                      class="transform scale-125 origin-center ${isDisabled
                        ? "pointer-events-none"
                        : ""}"
                    ></difficulty-display>
                    <span
                      class="${CARD_LABEL_CLASS} text-center mt-1 text-white"
                    >
                      ${translateText(`difficulty.${key.toLowerCase()}`)}
                    </span>
                  </button>
                `;
              })}
            </div>
          `,
        )}
        ${lock(
          renderSection(
            MODE_ICON,
            "text-purple-400",
            "bg-purple-500/20",
            "host_modal.mode",
            html`
              <div class="grid grid-cols-2 gap-4">
                ${[GameMode.FFA, GameMode.Team].map((mode) => {
                  const isSelected = settings.gameMode.selected === mode;
                  return html`
                    <button
                      class="${cardClass(isSelected, "py-6 text-center")}"
                      @click=${() => this.handleGameModeSelect(mode)}
                    >
                      <span
                        class="text-sm font-bold text-white uppercase tracking-widest"
                      >
                        ${mode === GameMode.FFA
                          ? translateText("game_mode.ffa")
                          : translateText("game_mode.teams")}
                      </span>
                    </button>
                  `;
                })}
              </div>
            `,
          ),
        )}
        ${lock(
          settings.gameMode.selected === GameMode.FFA
            ? nothing
            : html`
                <section class="space-y-6">
                  <div
                    class="text-xs font-bold text-white/40 uppercase tracking-widest mb-4 pl-2"
                  >
                    ${translateText("host_modal.team_count")}
                  </div>
                  <div class="grid grid-cols-2 md:grid-cols-5 gap-3">
                    ${TEAM_COUNT_OPTIONS.map((o) => {
                      const isSelected = settings.teamCount.selected === o;
                      return html`
                        <button
                          class="${cardClass(
                            isSelected,
                            "px-4 py-3 text-center",
                          )}"
                          @click=${() => this.handleTeamCountSelect(o)}
                        >
                          <span class="${CARD_LABEL_CLASS} text-white">
                            ${typeof o === "string"
                              ? o === HumansVsNations
                                ? translateText("public_lobby.teams_hvn")
                                : translateText(`host_modal.teams_${o}`)
                              : translateText("public_lobby.teams", { num: o })}
                          </span>
                        </button>
                      `;
                    })}
                  </div>
                </section>
              `,
        )}
        ${lock(
          renderSection(
            OPTIONS_ICON,
            "text-orange-400",
            "bg-orange-500/20",
            settings.options.titleKey,
            html`
              <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div
                  class="col-span-2 rounded-xl p-4 flex flex-col justify-center border transition-all duration-200 ${settings
                    .options.bots.value > 0
                    ? ACTIVE_CARD
                    : INACTIVE_CARD}"
                >
                  <fluent-slider
                    min="0"
                    max="400"
                    step="1"
                    .value=${settings.options.bots.value}
                    labelKey=${settings.options.bots.labelKey}
                    disabledKey=${settings.options.bots.disabledKey}
                    @value-changed=${this.handleBotsChanged}
                  ></fluent-slider>
                </div>

                ${settings.options.nations && !settings.options.nations.hidden
                  ? html`<div
                      class="col-span-2 rounded-xl p-4 flex flex-col justify-center border transition-all duration-200 ${settings
                        .options.nations.value > 0
                        ? ACTIVE_CARD
                        : INACTIVE_CARD}"
                    >
                      <fluent-slider
                        min="0"
                        max="400"
                        step="1"
                        .value=${settings.options.nations.value}
                        .defaultValue=${settings.options.nations.defaultValue}
                        defaultLabelKey="common.map_default"
                        labelKey=${settings.options.nations.labelKey}
                        disabledKey=${settings.options.nations.disabledKey}
                        @value-changed=${this.handleNationsChanged}
                      ></fluent-slider>
                    </div>`
                  : nothing}
                ${settings.options.toggles.map((toggle) =>
                  this.renderOptionToggle(toggle),
                )}
                ${settings.options.inputCards}
              </div>
            `,
          ),
        )}
        ${lock(
          settings.hostCheats?.visible
            ? renderSection(
                HOST_CHEATS_ICON,
                "text-yellow-400",
                "bg-yellow-500/20",
                settings.hostCheats.titleKey,
                html`
                  <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    ${settings.hostCheats.toggles.map((toggle) =>
                      renderTextCardButton(
                        translateText(toggle.labelKey),
                        toggle.checked,
                        () => this.handleHostCheatToggle(toggle),
                        "p-4 text-center",
                      ),
                    )}
                    ${settings.hostCheats.inputCards}
                  </div>
                `,
              )
            : nothing,
        )}
        ${lock(
          renderSection(
            ENABLES_ICON,
            "text-teal-400",
            "bg-teal-500/20",
            settings.unitTypes.titleKey,
            html`
              <div class="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                ${this.renderUnitTypeOptions(settings.unitTypes.disabledUnits)}
              </div>
              ${this.renderUltimatesBlock(settings.unitTypes.disabledUnits)}
            `,
            "space-y-4 pb-6",
          ),
        )}
      </div>
    `;
  }
}
