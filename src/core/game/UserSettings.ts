import {
  GraphicsOverrides,
  GraphicsOverridesSchema,
} from "../../client/render/gl/GraphicsOverrides";
import { Cosmetics } from "../CosmeticSchemas";
import { PlayerPattern } from "../Schemas";
import { BUILD_KEYBIND_DEFAULTS } from "./BuildSlots";

export function getDefaultKeybinds(isMac: boolean): Record<string, string> {
  return {
    toggleView: "Space",
    coordinateGrid: "KeyM",
    // terron 01.09: клавиши стройки ВЫВОДЯТСЯ из единой разметки кнопок
    // (`BuildSlots.ts`) — там же порядок панели, имена действий и типы юнитов.
    // Раньше этот список вёлся руками и был четвёртой копией того же самого.
    ...BUILD_KEYBIND_DEFAULTS,
    // terron: чузер ультимейта на клавише СЛЕВА от цифр (Backquote — это §/ё/~).
    // Раньше был «-» (Minus), но он занят зумом карты → конфликт, ушли на Backquote.
    openUltimate: "Backquote",
    attackRatioDown: "KeyT",
    attackRatioUp: "KeyY",
    boatAttack: "KeyB",
    groundAttack: "KeyG",
    retaliateAttack: "Shift+KeyR",
    requestAlliance: "KeyK",
    breakAlliance: "KeyL",
    swapDirection: "KeyU",
    zoomOut: "KeyQ",
    zoomIn: "KeyE",
    centerCamera: "KeyC",
    moveUp: "KeyW",
    moveLeft: "KeyA",
    moveDown: "KeyS",
    moveRight: "KeyD",
    buildMenuModifier: isMac ? "MetaLeft" : "ControlLeft",
    emojiMenuModifier: "AltLeft",
    shiftKey: "ShiftLeft",
    resetGfx: "KeyR",
    selectAllWarships: "KeyF",
    pauseGame: "KeyP",
    gameSpeedUp: "Period",
    gameSpeedDown: "Comma",
  };
}

export const USER_SETTINGS_CHANGED_EVENT = "event:user-settings-changed";
/**
 * Storage key for the player's selected territory cosmetic. Stores either
 * `"pattern:<name>[:<palette>]"` or `"skin:<name>"` — patterns and skins are
 * mutually exclusive, so they share one slot.
 */
export const PATTERN_KEY = "territoryPattern";
export const FLAG_KEY = "flag";
export const COLOR_KEY = "settings.territoryColor";
export const DARK_MODE_KEY = "settings.darkMode";
export const PERFORMANCE_OVERLAY_KEY = "settings.performanceOverlay";
// terron 05.09: ручной тумблер «Лёгкая графика» (аудит TZ-perf-queue §2). Ключ
// читает GPURenderer.gfxLow() напрямую из localStorage — рендер живёт до
// UserSettings и в воркере не бывает.
export const LIGHT_GRAPHICS_KEY = "settings.lightGraphics";
export const KEYBINDS_KEY = "settings.keybinds";
export const GRAPHICS_KEY = "settings.graphics";

/** terron: раскладки прицельного управления (порядок = порядок в настройках). */
export const AIM_LAYOUTS = [
  "classic",
  "thumb",
  "strip",
  "g",
  "flanks",
  "fan",
] as const;
export type AimLayout = (typeof AIM_LAYOUTS)[number];

/**
 * terron 15.10 (владелец: «под пальцем не должно было попасть на прод»): схемы
 * лаборатории /ui живут ТОЛЬКО на деве (и локально). На проде их нет в
 * настройках, а сохранённый выбор читается как классика.
 */
// terron 16.10 (владелец: «выкатывай на прод это всё»): «Под пальцем»
// (thumb = «Быстрое» в настройках) вышло на прод — схема по умолчанию для
// телефонов. В лаборатории осталась только «Полоса».
export const LAB_AIM_LAYOUTS: readonly AimLayout[] = ["strip"];

function defaultAimLayout(): AimLayout {
  try {
    const touch =
      globalThis.matchMedia?.("(pointer: coarse)")?.matches === true;
    return touch ? "thumb" : "classic";
  } catch {
    return "classic";
  }
}

export function labAimLayoutsAllowed(): boolean {
  try {
    const loc = globalThis.location;
    if (loc === undefined) return true; // тесты в node
    const h = loc.hostname;
    // localhost без порта — офлайн-бандл нативной апки, это прод.
    const localDev =
      (h === "localhost" || h === "127.0.0.1") && loc.port !== "";
    return h.startsWith("dev.") || localDev;
  } catch {
    return false;
  }
}

export class UserSettings {
  private static cache = new Map<string, string | null>();

  /**
   * terron 16.10 (владелец: «запоминай настройки на аккаунте, разница
   * телефоны–десктопы»): куда сообщать о смене любого `settings.*` — ставит
   * клиентский SettingsSync (отправка на аккаунт). Ядру он не нужен.
   */
  static onPersist: ((key: string, value: string | null) => void) | null =
    null;

  /**
   * Применить настройки с аккаунта: пишет в localStorage и кэш, шлёт обычное
   * событие смены (компоненты перечитают), но НЕ зовёт onPersist — иначе
   * пришедшее с сервера тут же уезжало бы обратно.
   */
  static applyRemote(vals: Record<string, string>): void {
    const s = new UserSettings();
    for (const [k, v] of Object.entries(vals)) {
      if (!k.startsWith("settings.")) continue;
      if (UserSettings.cache.get(k) === v && localStorage.getItem(k) === v)
        continue;
      try {
        localStorage.setItem(k, v);
      } catch {
        /* хранилище запрещено — живём на кэше */
      }
      UserSettings.cache.set(k, v);
      s.emitChange(k, v);
    }
  }

  /** Все сохранённые `settings.*` этого устройства (первая выгрузка на аккаунт). */
  static localSettings(): Record<string, string> {
    const out: Record<string, string> = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k === null || !k.startsWith("settings.")) continue;
        const v = localStorage.getItem(k);
        if (v !== null) out[k] = v;
      }
    } catch {
      /* нет хранилища — нечего выгружать */
    }
    return out;
  }

  private emitChange(key: string, value: any): void {
    try {
      const maybeDispatch = (globalThis as any)?.dispatchEvent;
      if (typeof maybeDispatch !== "function") return;
      (globalThis as any).dispatchEvent(
        new CustomEvent(`${USER_SETTINGS_CHANGED_EVENT}:${key}`, {
          detail: value,
        }),
      );
    } catch {
      // Ignore - settings should still be applied even if event dispatch fails.
    }
  }

  private getCached(key: string): string | null {
    if (!UserSettings.cache.has(key)) {
      UserSettings.cache.set(key, localStorage.getItem(key));
    }
    return UserSettings.cache.get(key) ?? null;
  }

  private setCached(key: string, value: string, emitChange: boolean = true) {
    localStorage.setItem(key, value);
    UserSettings.cache.set(key, value);
    if (key.startsWith("settings.")) UserSettings.onPersist?.(key, value);
    if (emitChange) {
      this.emitChange(key, value);
    }
  }

  public removeCached(key: string, emitChange: boolean = true) {
    localStorage.removeItem(key);
    UserSettings.cache.set(key, null);
    if (key.startsWith("settings.")) UserSettings.onPersist?.(key, null);
    if (emitChange) {
      this.emitChange(key, null);
    }
  }

  private getBool(key: string, defaultValue: boolean): boolean {
    const value = this.getCached(key);
    if (!value) return defaultValue;
    if (value === "true") return true;
    if (value === "false") return false;
    return defaultValue;
  }

  private setBool(key: string, value: boolean) {
    this.setCached(key, value ? "true" : "false");
  }

  private getString(key: string, defaultValue: string = ""): string {
    const value = this.getCached(key);
    if (value === null) return defaultValue;
    return value;
  }

  private setString(key: string, value: string) {
    this.setCached(key, value);
  }

  private getFloat(key: string, defaultValue: number): number {
    const value = this.getCached(key);
    if (!value) return defaultValue;

    const floatValue = parseFloat(value);
    if (isNaN(floatValue)) return defaultValue;
    return floatValue;
  }

  private setFloat(key: string, value: number) {
    this.setCached(key, value.toString());
  }

  emojis() {
    return this.getBool("settings.emojis", true);
  }

  performanceOverlay() {
    return this.getBool(PERFORMANCE_OVERLAY_KEY, false);
  }

  /** Лёгкая графика: меньше бэкбуфер, без света/блума. Действует со следующего матча. */
  lightGraphics() {
    return this.getBool(LIGHT_GRAPHICS_KEY, false);
  }

  toggleLightGraphics() {
    this.setBool(LIGHT_GRAPHICS_KEY, !this.lightGraphics());
  }

  alertFrame() {
    return this.getBool("settings.alertFrame", true);
  }

  anonymousNames() {
    return this.getBool("settings.anonymousNames", false);
  }

  lobbyIdVisibility() {
    return this.getBool("settings.lobbyIdVisibility", true);
  }

  darkMode() {
    return this.getBool(DARK_MODE_KEY, false);
  }

  leftClickOpensMenu() {
    return this.getBool("settings.leftClickOpensMenu", false);
  }

  territoryPatterns() {
    return this.getBool("settings.territoryPatterns", true);
  }

  // terron: «истинные цвета скина» — raw rgb, полная непрозрачность, без тинта.
  // По умолчанию ВКЛ (исправление искажения цветов); тоггл в настройках.
  skinTrueColors() {
    return this.getBool("settings.skinTrueColors", true);
  }

  toggleSkinTrueColors() {
    this.setBool("settings.skinTrueColors", !this.skinTrueColors());
  }

  goToPlayer() {
    return this.getBool("settings.goToPlayer", true);
  }

  attackingTroopsOverlay() {
    return this.getBool("settings.attackingTroopsOverlay", true);
  }

  toggleAttackingTroopsOverlay() {
    this.setBool(
      "settings.attackingTroopsOverlay",
      !this.attackingTroopsOverlay(),
    );
  }

  cursorCostLabel() {
    const legacy = this.getBool("settings.ghostPricePill", true);
    return this.getBool("settings.cursorCostLabel", legacy);
  }

  toggleLeftClickOpenMenu() {
    this.setBool("settings.leftClickOpensMenu", !this.leftClickOpensMenu());
  }

  toggleEmojis() {
    this.setBool("settings.emojis", !this.emojis());
  }

  // Performance overlay specifically needs a direct setter for Shift-D
  setPerformanceOverlay(value: boolean) {
    this.setBool(PERFORMANCE_OVERLAY_KEY, value);
  }

  togglePerformanceOverlay() {
    this.setBool(PERFORMANCE_OVERLAY_KEY, !this.performanceOverlay());
  }

  toggleAlertFrame() {
    this.setBool("settings.alertFrame", !this.alertFrame());
  }

  toggleRandomName() {
    this.setBool("settings.anonymousNames", !this.anonymousNames());
  }

  toggleLobbyIdVisibility() {
    this.setBool("settings.lobbyIdVisibility", !this.lobbyIdVisibility());
  }

  /**
   * terron: СХЕМА УПРАВЛЕНИЯ (эксперимент, см. client/hud/layers/AimControl.ts).
   * "classic" — как было всегда (радиал + меню стройки), это ДЕФОЛТ: управление
   * не должно меняться у человека само. Остальные — прицельные раскладки.
   */
  aimLayout(): AimLayout {
    // terron 15.10 вечер (владелец: «делай его базовым для телефонов на деве»):
    // на деве у ТАЧ-устройства без своего выбора — «Под пальцем». Выбор игрока
    // (в том числе «Классика») сильнее; прод не трогаем (гейт лабораторных схем).
    const v = this.getString("settings.aimLayout", defaultAimLayout());
    if (!(AIM_LAYOUTS as readonly string[]).includes(v)) return "classic";
    if (LAB_AIM_LAYOUTS.includes(v as AimLayout) && !labAimLayoutsAllowed())
      return "classic";
    return v as AimLayout;
  }

  /**
   * terron 16.10 (владелец: «позицию прицела тоже храни в настройках
   * аккаунта, отдельно телефоны»): где стоит мушка — доли ширины и высоты
   * экрана (переживают поворот и другой размер). null — по центру.
   */
  aimCursor(): { fx: number; fy: number } | null {
    const raw = this.getString("settings.aimCursor", "");
    const m = /^(\d*\.?\d+),(\d*\.?\d+)$/.exec(raw);
    if (m === null) return null;
    const fx = Number(m[1]);
    const fy = Number(m[2]);
    if (!(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) return null;
    return { fx, fy };
  }

  setAimCursor(fx: number, fy: number) {
    const r = (v: number) => Math.min(1, Math.max(0, v)).toFixed(3);
    this.setString("settings.aimCursor", `${r(fx)},${r(fy)}`);
  }

  /** terron 16.10: ряд кнопок прицела убран свайпом вниз (телефон). */
  aimPadHidden(): boolean {
    return this.getBool("settings.aimPadHidden", false);
  }

  setAimPadHidden(v: boolean) {
    this.setBool("settings.aimPadHidden", v);
  }

  setAimLayout(layout: AimLayout) {
    this.setString("settings.aimLayout", layout);
  }

  /** Прицельное управление включено (любая раскладка, кроме классики). */
  aimControl() {
    return this.aimLayout() !== "classic";
  }

  toggleCursorCostLabel() {
    this.setBool("settings.cursorCostLabel", !this.cursorCostLabel());
  }

  toggleTerritoryPatterns() {
    this.setBool("settings.territoryPatterns", !this.territoryPatterns());
  }

  toggleGoToPlayer() {
    this.setBool("settings.goToPlayer", !this.goToPlayer());
  }

  toggleDarkMode() {
    this.setBool(DARK_MODE_KEY, !this.darkMode());
  }

  // For development only. Used for testing patterns, set in the console manually.
  getDevOnlyPattern(): PlayerPattern | undefined {
    const data = localStorage.getItem("dev-pattern") ?? undefined;
    if (data === undefined) return undefined;
    return {
      name: "dev-pattern",
      patternData: data,
      colorPalette: {
        name: "dev-color-palette",
        primaryColor: localStorage.getItem("dev-primary") ?? "#ffffff",
        secondaryColor: localStorage.getItem("dev-secondary") ?? "#000000",
      },
    } satisfies PlayerPattern;
  }

  getSelectedPatternName(cosmetics: Cosmetics | null): PlayerPattern | null {
    if (cosmetics === null) return null;
    let data = this.getCached(PATTERN_KEY);
    if (data === null) return null;
    // Skin selections share this key — defer to getSelectedSkinName.
    if (data.startsWith("skin:")) return null;
    const patternPrefix = "pattern:";
    // Accept both `pattern:<name>[:<palette>]` (current) and bare `<name>[:<palette>]`
    // (older builds wrote unprefixed) so existing localStorage values still resolve.
    if (data.startsWith(patternPrefix)) {
      data = data.slice(patternPrefix.length);
    }
    const [patternName, colorPalette] = data.split(":");
    const pattern = cosmetics.patterns[patternName];
    if (pattern === undefined) return null;
    return {
      name: patternName,
      patternData: pattern.pattern,
      colorPalette: cosmetics.colorPalettes?.[colorPalette],
    } satisfies PlayerPattern;
  }

  /**
   * Accepts a fully-prefixed cosmetic value: `"pattern:<name>[:<palette>]"`
   * or `"skin:<name>"`. Patterns and skins share storage because they're
   * mutually exclusive — writing one automatically clears the other.
   */
  setSelectedPatternName(value: string | undefined): void {
    if (value === undefined) {
      this.removeCached(PATTERN_KEY);
    } else {
      this.setCached(PATTERN_KEY, value);
    }
  }

  /** Returns the bare skin name (no `skin:` prefix), or null if a pattern (or nothing) is selected. */
  getSelectedSkinName(): string | null {
    const data = this.getCached(PATTERN_KEY);
    if (data === null) return null;
    const skinPrefix = "skin:";
    return data.startsWith(skinPrefix) ? data.slice(skinPrefix.length) : null;
  }

  getFlag(): string | null {
    let flag = this.getCached(FLAG_KEY);
    if (!flag) return null;
    // Migrate bare country codes to country: prefix.
    // terron: `clan:<tag>` — полноправный префикс клан-флага (резолвится в
    // Cosmetics.getPlayerCosmetics). НЕ мигрируем его, иначе он портится в
    // `country:clan:<tag>` и перестаёт сниматься при смене/очистке тега.
    if (
      !flag.startsWith("flag:") &&
      !flag.startsWith("country:") &&
      !flag.startsWith("clan:")
    ) {
      flag = `country:${flag}`;
      // Silent migration: don't emit change event for FlagInput
      this.setCached(FLAG_KEY, flag, false);
    }
    return flag;
  }

  setFlag(flag: string): void {
    if (flag === "country:xx") {
      this.clearFlag(true);
    } else {
      this.setCached(FLAG_KEY, flag);
    }
  }

  clearFlag(emitChange: boolean = false): void {
    this.removeCached(FLAG_KEY, emitChange);
  }

  backgroundMusicVolume(): number {
    return this.getFloat("settings.backgroundMusicVolume", 0);
  }

  setBackgroundMusicVolume(volume: number): void {
    this.setFloat("settings.backgroundMusicVolume", volume);
  }

  // terron: mute хранится отдельно от громкости (позиция ползунка сохраняется).
  musicMuted(): boolean {
    return this.getBool("settings.musicMuted", false);
  }
  setMusicMuted(v: boolean): void {
    this.setBool("settings.musicMuted", v);
  }
  // terron: музыка ЛОББИ — отдельный тумблер от игровой, ПО УМОЛЧАНИЮ ВЫКЛ
  // (решение владельца: базово тихо, пользователь включает сам).
  lobbyMusicMuted(): boolean {
    return this.getBool("settings.lobbyMusicMuted", true);
  }
  setLobbyMusicMuted(v: boolean): void {
    this.setBool("settings.lobbyMusicMuted", v);
  }
  soundEffectsMuted(): boolean {
    return this.getBool("settings.soundEffectsMuted", false);
  }
  setSoundEffectsMuted(v: boolean): void {
    this.setBool("settings.soundEffectsMuted", v);
  }

  // What % attack ratio increments per click/scroll
  attackRatioIncrement(): number {
    const increment = Math.round(
      this.getFloat("settings.attackRatioIncrement", 10),
    );
    if (!Number.isFinite(increment) || increment <= 0) return 10;
    return increment;
  }

  setAttackRatioIncrement(value: number): void {
    this.setFloat("settings.attackRatioIncrement", value);
  }

  // What % attack ratio is set to
  attackRatio(): number {
    return this.getFloat("settings.attackRatio", 0.2);
  }

  setAttackRatio(value: number): void {
    this.setFloat("settings.attackRatio", value);
  }

  // Returns {} if missing, unparseable, or fails schema validation.
  graphicsOverrides(): GraphicsOverrides {
    const raw = this.getString(GRAPHICS_KEY, "");
    if (!raw) return {};
    try {
      const parsed = GraphicsOverridesSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
    } catch {
      // fall through
    }
    return {};
  }

  setGraphicsOverrides(value: GraphicsOverrides): void {
    this.setString(GRAPHICS_KEY, JSON.stringify(value));
  }

  // In case localStorage was manually edited to be invalid, return an empty object
  parsedUserKeybinds(): Record<string, any> {
    const raw = this.getString(KEYBINDS_KEY, "{}");
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch (e) {
      console.warn("Invalid keybinds JSON:", e);
    }
    return {};
  }

  // Returns a flat keybind map { action: "keyCode" }, handling nested objects and legacy strings
  private normalizedUserKeybinds(): Record<string, string> {
    const parsed = this.parsedUserKeybinds();
    return Object.fromEntries(
      Object.entries(parsed)
        // Extract value from nested object or plain string, filter out non-string values
        .map(([k, v]) => {
          let val = v;
          if (v && typeof v === "object" && !Array.isArray(v) && "value" in v) {
            val = v.value;
          }
          if (Array.isArray(val) && typeof val[0] === "string") {
            val = val[0];
          }
          return [k, val];
        })
        .filter(([, v]) => typeof v === "string"),
    ) as Record<string, string>;
  }

  keybinds(isMac: boolean): Record<string, string> {
    const merged = {
      ...getDefaultKeybinds(isMac),
      ...this.normalizedUserKeybinds(),
    };
    // Actually unbind key: if Unbind is clicked in UserSettingsModal, eg. for Attack Ratio Up,
    // keybind is "Null". Even if it is in default kindbinds (Y), it should not work anymore.
    // The key (Y) can now be bound to another action like Boat Attack, and no two actions listen to the same key.
    for (const k in merged) {
      if (merged[k] === "Null") {
        delete merged[k];
      }
    }

    return merged;
  }

  setKeybinds(value: string | Record<string, any>): void {
    if (typeof value === "string") {
      this.setString(KEYBINDS_KEY, value);
    } else {
      this.setString(KEYBINDS_KEY, JSON.stringify(value));
    }
  }

  soundEffectsVolume(): number {
    // terron: базовая громкость эффектов 20% (музыка остаётся 0). Применяется
    // только к новым пользователям без сохранённого значения.
    return this.getFloat("settings.soundEffectsVolume", 0.2);
  }

  setSoundEffectsVolume(volume: number): void {
    this.setFloat("settings.soundEffectsVolume", volume);
  }
}
