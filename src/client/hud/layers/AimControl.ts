import { html, LitElement, svg, TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { assetUrl } from "../../../core/AssetUrls";
import { airportLevelLandsTroops } from "../../../core/configuration/TerronTuning";
import { EventBus } from "../../../core/EventBus";
import { BUILD_SLOTS, defaultHotkeyLabel } from "../../../core/game/BuildSlots";
import {
  BuildableAttacks,
  BuildableUnit,
  CAST_UNLOCKED_BY,
  Gold,
  Nukes,
  PlayerActions,
  PlayerType,
  Structures,
  Ultimates,
  UnitType,
} from "../../../core/game/Game";
import { TileRef } from "../../../core/game/GameMap";
import { GameView, PlayerView } from "../../../core/game/GameView";
import { AimLayout, UserSettings } from "../../../core/game/UserSettings";
import { aimCtxLabelOn } from "../../AimLayouts";
import { refreshUltimates } from "../../Api";
import { isLoggedIn } from "../../Auth";
import { Controller } from "../../Controller";
import { actionCooldown } from "../../Cooldowns";
import { isUltRollDisabled } from "../../DisabledUlts";
import { DragEvent, MouseMoveEvent } from "../../InputHandler";
import { feedSecretDigit } from "../../SecretCodes";
import { hiddenBuild } from "../../SiloGate";
import { isTestGroundActive } from "../../TestGround";
import { toast } from "../../Toast";
import { TransformHandler } from "../../TransformHandler";
import { SendAimLayoutEvent } from "../../Transport";
import { UIState } from "../../UIState";
import {
  buildUltimateGrid,
  bumpUltRefreshOffset,
  effectiveUltSeed,
  getUltRefreshOffset,
  ultPrimeUnlocked,
  ultRefreshDisplayPrice,
} from "../../UltimateGrid";
import { buttonFor, ultSlotUnitType } from "../../UltSlots";
import { ultLockedForMe } from "../../UltUnlocks";
import { unitMeta } from "../../UnitCatalog";
import { L, renderNumber, translateText } from "../../Utils";
import { cooldownOverlay } from "../CooldownBadge";
import { BuildMenu } from "./BuildMenu";
import { PlayerActionHandler } from "./PlayerActionHandler";

/**
 * terron: ПРИЦЕЛЬНОЕ УПРАВЛЕНИЕ (эксперимент; классика — дефолт).
 *
 * Зачем: на телефоне палец закрывает ровно тот тайл, по которому целишься, а
 * радиал раскрывается вокруг пальца и закрывает ещё больше. Тут цель и касание
 * разнесены — прицел стоит в центре экрана (тап переносит), карта ездит под
 * ним, кнопки живут внизу постоянными местами, под большим пальцем.
 *
 * ЧТО ПОД ПРИЦЕЛОМ, ТО И В КНОПКАХ: своя земля → постройки, чужая/ничья/вода →
 * атаки. «Можно ли» и «сколько стоит» берём ТОЛЬКО из `PlayerView.actions(tile)`
 * — тем же вызовом живёт радиал, поэтому разъехаться с ядром нечему.
 *
 * ⚠️ НАБОР КНОПОК СТАБИЛЕН, меняется только доступность. Слоты берутся из
 * каталога (`Structures`/`BuildableAttacks` минус выключенное в лобби), а не из
 * ответа ядра: иначе кнопка «Порт» на берегу есть, а в шаге от воды исчезает —
 * и рука бьёт по «Ядерке» на её месте. Это же даёт раскладку «Два фланга», где
 * стройка и атаки видны одновременно.
 *
 * Старое управление НЕ трогается: слой добавочный, гейт `UserSettings.aimLayout`.
 */

const attackIcon = assetUrl("images/SwordIconWhite.svg");
const ultStarIcon = assetUrl("images/UltimateIconWhite.svg");
const cleanIcon = assetUrl("images/RecultivationIconWhite.svg");
const boatIcon = assetUrl("images/BoatIconWhite.svg");
const airIcon = assetUrl("images/AirportIconWhite.svg");
const allianceIcon = assetUrl("images/AllianceRequestWhiteIcon.svg");
const breakIcon = assetUrl("images/TraitorIcon.svg");
const donateGoldIcon = assetUrl("images/DonateGoldIconWhite.svg");
const donateTroopsIcon = assetUrl("images/DonateTroopIconWhite.svg");
// все иконки панели одного (белого) цвета — красная «цель» выбивалась
const markIcon = assetUrl("images/TargetIconWhite.svg");

/**
 * terron 15.10: МЕНЮ У ПРИЦЕЛА. В прицельном управлении радиал по клику не
 * открывается (он закрывает цель), а нижней панели постройки (с выбором ульты)
 * нет — поэтому радиал зовётся явной кнопкой и раскрывается в точке прицела.
 * Слушает MainRadialMenu.
 */
export class AimRadialEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

/**
 * terron 15.10 (просьба владельца): контекст под прицелом — тоньше, чем
 * «своя/чужая». От него зависят ЦВЕТ ПРИЦЕЛА (во всех схемах) и набор кнопок
 * в контекстных схемах («Под пальцем», «Полоса»).
 */
export type AimCtx =
  | "own"
  | "own_shore"
  | "ally"
  | "tribe"
  | "nation"
  | "human"
  | "neutral"
  | "water"
  | "none";

/**
 * terron 15.10 вечер (владелец: «держать надо будто, оно мелькает и всё»):
 * удержание убрано — кнопка срабатывает ТАПОМ, при отпускании пальца на ней же.
 * Увёл палец с кнопки или цель под прицелом сменилась — нажатие отменено.
 * Быстрые доли войск 10/25/50/100 тоже убраны («не лезет») — долю задаёт
 * обычный ползунок панели войск.
 */
/** Как часто перезапрашивать действия у воркера, если прицел не двигался. */
const ACTIONS_REFRESH_MS = 500;
// ⚠️ ПЕРФ (15.10 вечер, «подлагивает»): actions(тайл) — это полный расчёт
// «что можно построить» в воркере симуляции (включая гост-рельсы). Пока мушку
// ведут, тайл меняется каждый тик — без паузы это 10 запросов в секунду мимо
// симуляции. Не чаще раза в ACTIONS_MOVE_MS.
const ACTIONS_MOVE_MS = 200;

/** Порядок слотов стройки. Что не перечислено — приедет следом само. */
const BUILD_ORDER: readonly UnitType[] = [
  UnitType.City,
  UnitType.Port,
  UnitType.DefensePost,
  UnitType.SAMLauncher,
  UnitType.MissileSilo,
  UnitType.Factory,
  UnitType.Airport,
  // ⚠️ Нефтяной вышки тут нет НАМЕРЕННО: в ядре она в группе Ultimates (её
  // выбирают вместо другой ульты), поэтому едет в золотой слот, а не в сетку.
];

/** Порядок слотов атаки (без наземной атаки и десанта — те всегда первыми). */
const ATTACK_ORDER: readonly UnitType[] = [
  UnitType.Warship,
  UnitType.AtomBomb,
  UnitType.HydrogenBomb,
  UnitType.SuicideDrone,
];

/**
 * Необратимое (помечается в кнопке; удержания больше нет — см. выше).
 *
 * ⚠️ Ядерное берём ГРУППОЙ `Nukes` из ядра, а не перечислением: список ракет
 * растёт (Терраформинг добавил сразу три), и забытая ракета осталась бы без
 * пометки. Руками дописано только неядерное необратимое.
 */
const DANGEROUS: ReadonlySet<UnitType> = new Set<UnitType>([
  ...Nukes.types,
  UnitType.SatelliteStrike,
  UnitType.Split,
  UnitType.SuicideDrone,
]);

/** Одна кнопка панели. */
export interface PadItem {
  id: string;
  label: string;
  icon: string;
  cost: Gold | null;
  enabled: boolean;
  /** ульта/каст — золотая кайма */
  gold?: boolean;
  /** необратимое (ядерки, раскол) */
  danger?: boolean;
  /** тип юнита — по нему кнопка сама показывает откат (единая система) */
  unit?: UnitType;
  /** слот раскладки (до подмены ультой) — по нему порядок как на десктопе */
  slot?: UnitType;
  /** текстовый значок вместо картинки (меню, доли войск) */
  glyph?: string;
  /** срабатывает сразу, без удержания (меню — это не действие в мире) */
  instant?: boolean;
  /** боевое действие — чуть другой тон кнопки, чем у мирной стройки */
  tone?: "atk";
  /** пустое зарезервированное место (слот удара ультой, когда удара нет) */
  placeholder?: boolean;
  run: () => void;
}

/**
 * Порядок строки «Под пальцем»/«Полоса» (решения владельца 15.10 вечер).
 * Своя земля — как десктопный ряд (`BUILD_SLOTS`), затем ульта.
 * Чужая/ничья/вода — атака первой, десант, корабль, ядерки по росту цены,
 * за ними дрон и прочие удары, каст ульты, справа — дипломатия (союз, цель,
 * помощь союзнику). Внутри ранга — исходный порядок (сортировка стабильная).
 */
export function stripOrder(items: readonly PadItem[], own: boolean): PadItem[] {
  const nukes = new Set<UnitType>(Nukes.types);
  const rank = (it: PadItem): number => {
    if (own) {
      const i =
        it.slot === undefined
          ? -1
          : BUILD_SLOTS.findIndex((b) => b.type === it.slot);
      if (i >= 0) return i;
      return it.gold ? 100 : 200;
    }
    if (it.id === "attack") return 0;
    if (it.id === "boat") return 1;
    if (it.id === "air") return 1.5; // воздушный десант — рядом с морским
    if (it.unit === UnitType.Warship) return 2;
    if (it.gold) return 80;
    if (it.id.startsWith("d:")) return 100;
    if (it.unit !== undefined && nukes.has(it.unit)) return 10;
    return 50; // дрон и прочие удары — после ядерок
  };
  const cost = (it: PadItem): number =>
    it.cost === null ? 0 : Number(it.cost);
  return items
    .map((it, i) => ({ it, i, r: rank(it) }))
    .sort(
      (a, b) =>
        a.r - b.r || (a.r === 10 ? cost(a.it) - cost(b.it) : 0) || a.i - b.i,
    )
    .map((x) => x.it);
}

@customElement("aim-control")
export class AimControl extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus;
  public transformHandler: TransformHandler;
  public uiState: UIState;
  public userSettings: UserSettings;
  public buildMenu: BuildMenu;

  private handler: PlayerActionHandler;
  private cursor = { x: 0, y: 0 };
  private tile: TileRef | null = null;
  private actions: PlayerActions | null = null;
  private pending = false;
  /** клетка, для которой посчитан текущий this.actions */
  private actionsTile: TileRef | null = null;
  /**
   * terron 16.10 (владелец: «водишь аккуратно — кнопки мигают серое/белое»):
   * ответ ядра «что тут можно» приходит для клетки, которую прицел уже
   * покинул. Пока прицел на клетке БЕЗ своего ответа, кнопка держит последнее
   * показанное в этом контексте состояние; ответ для текущей клетки пришёл —
   * показываем правду. Ключ: контекст|кнопка.
   */
  private shownEnabled = new Map<string, boolean>();
  private stableEnabled(item: PadItem): boolean {
    const key = `${this.contextKind()}|${item.id}`;
    if (this.tile !== this.actionsTile && this.shownEnabled.has(key)) {
      return this.shownEnabled.get(key)!;
    }
    this.shownEnabled.set(key, item.enabled);
    return item.enabled;
  }
  private lastReqAt = 0;
  private lastTileReq: TileRef | null = null;
  private active = false;
  /** нажатая (ещё не отпущенная) кнопка — сработает на отпускании */
  private armed: string | null = null;
  /** что было под прицелом на прошлом тике — по смене отменяем нажатие */
  private lastKind: string | null = null;
  /** последняя сообщённая высота панели (чтобы не мерить каждый кадр) */
  private lastPadH = -1;
  /** каталог слотов считаем один раз за матч (лобби может гасить юниты) */
  private buildSlots: UnitType[] | null = null;
  private attackSlots: UnitType[] | null = null;
  /** выбранная игроком ульта и её каст — запоминаем, слот не должен мигать */

  createRenderRoot() {
    this.style.position = "fixed";
    this.style.inset = "0";
    this.style.zIndex = "800";
    this.style.pointerEvents = "none";
    return this;
  }

  init() {
    this.handler = new PlayerActionHandler(this.eventBus, this.uiState);
    this.restoreCursor();
    // terron 15.10: системное меню долгого тапа (Android) поверх кнопок —
    // гасим на всей панели; CSS выше — первый рубеж, это второй.
    this.addEventListener("contextmenu", (e) => e.preventDefault());
    // terron 15.10 вечер (владелец: «я должен уметь пользоваться старым
    // управлением, тап по карте всё ещё работает; я должен уметь передвигать
    // мушку»): тап по карте — снова обычный радиал (гейт в MainRadialMenu
    // снят), а мушка переезжает ПЕРЕТАСКИВАНИЕМ её самой (см. dragStart).
    window.addEventListener("resize", this.onResize);
    window.addEventListener("pointermove", this.onMouseFollow, {
      passive: true,
    });
    window.addEventListener("keydown", this.onDigitKey, true);
    window.addEventListener("mousemove", this.onForeignMouseMove, true);
    window.addEventListener("pointerdown", this.onBottomSwipeStart, true);
    window.addEventListener("pointermove", this.onBottomSwipeMove, true);
    window.addEventListener("pointerup", this.onBottomSwipeEnd, true);
    window.addEventListener("pointercancel", this.onBottomSwipeEnd, true);
    window.addEventListener("keyup", this.onDigitKey, true);
  }

  /**
   * terron 15.10 вечер (владелец: «липкий — это сам курсор; когда начал
   * строить — ничего не липнет»): у МЫШИ мушка ходит за курсором над картой.
   * Над нашими кнопками/табло и пока держат кнопку или тащат мушку — не ходит
   * (иначе мушка уезжала бы на кнопку). Палец не трогаем — у тача нет ховера.
   */
  /**
   * ⚠️ «Радиус мигает» (бета 15.10, Smart/владелец): пока гост ведут от кнопки,
   * браузер параллельно шлёт настоящий mousemove — с координатами у КНОПКИ.
   * InputHandler превращал его в MouseMoveEvent, и гост с радиусом прыгал
   * между двумя точками каждый кадр (а у аэропорта каждая точка — тяжёлый
   * запрос buildables в воркер). Пока ведём гост, чужие движения глушим.
   */
  private onForeignMouseMove = (e: MouseEvent) => {
    if (this.placing === null) return;
    e.stopImmediatePropagation();
  };

  private onMouseFollow = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || !this.active) return;
    if (this.placing !== null || this.dragging !== null) return;
    const t = e.target as Element | null;
    if (
      t?.closest?.(
        "aim-control .aimc-pad, aim-control .aimc-ultpanel, aim-control .aimc-menu-corner, control-panel, events-display, #terron-ui-lab",
      )
    ) {
      return;
    }
    // мимо карты (HUD сверху, панели) — тоже не следуем
    if (
      t &&
      t.tagName !== "CANVAS" &&
      !t.closest?.("aim-control .aimc-cross")
    ) {
      const overlay = document.getElementById("game-input-overlay");
      if (overlay === null || !overlay.contains(t)) return;
    }
    this.cursor = { x: e.clientX, y: e.clientY };
    this.lastTileReq = null;
  };

  private onResize = () => {
    // Поворот экрана / смена окна: прицел, оказавшийся за краем или у самого
    // края, возвращаем в центр — у края не видно ни его, ни подписи клетки.
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (
      this.cursor.x < 24 ||
      this.cursor.y < 24 ||
      this.cursor.x > W - 24 ||
      this.cursor.y > H - 24
    ) {
      this.centerCursor();
    }
    this.lastTileReq = null;
    this.requestUpdate();
  };

  // ── перетаскивание мушки ───────────────────────────────────────────
  // terron 15.10 вечер (владелец): «нажал на мушку пальцем — спустя время могу
  // двигать». Удержание UNLOCK_MS — кольцо мушки заполняется по часовой, потом
  // вибрация и мушка едет за пальцем. Повёл палец раньше — это обычная
  // прокрутка карты (мушка стоит). Короткий тап — радиал в точке мушки.
  private dragging: {
    id: number;
    sx: number;
    sy: number;
    lx: number;
    ly: number;
    dx: number;
    dy: number;
    unlocked: boolean;
    moved: boolean;
    timer: ReturnType<typeof setTimeout> | null;
  } | null = null;

  /**
   * terron 16.10 (владелец: «навожусь на прицел и зумлю тачпадом — зума нет;
   * не блокировать ничего, кроме холда для прицела»): всё, кроме удержания
   * ОСНОВНОЙ кнопкой/пальцем, мушка отдаёт карте — колесо и щипок тачпада
   * (wheel+ctrl), правую и среднюю кнопки. Событие пересылается в слой ввода
   * игры (InputHandler слушает именно его).
   */
  private passToMap(e: Event) {
    const map = document.getElementById("game-input-overlay");
    if (map === null) return;
    e.preventDefault();
    e.stopPropagation();
    const Ctor = e.constructor as new (type: string, init: Event) => Event;
    map.dispatchEvent(new Ctor(e.type, e));
  }

  private dragStart(e: PointerEvent) {
    if (e.button !== 0) {
      this.passToMap(e); // правая/средняя — карте (ПКМ-меню, панорама)
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* синтетические события без указателя */
    }
    const d: NonNullable<typeof this.dragging> = {
      id: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      lx: e.clientX,
      ly: e.clientY,
      // смещение от центра мушки — чтобы она не прыгала под палец
      dx: this.cursor.x - e.clientX,
      dy: this.cursor.y - e.clientY,
      unlocked: false,
      moved: false,
      timer: null,
    };
    this.resetEdge();
    d.timer = setTimeout(() => {
      if (this.dragging !== d || d.moved) return;
      d.unlocked = true;
      navigator.vibrate?.(35);
      el.classList.add("aimc-cross-on");
      this.requestUpdate();
    }, AimControl.UNLOCK_MS);
    this.dragging = d;
    this.requestUpdate(); // кольцо прогресса
  }

  private dragMove(e: PointerEvent) {
    const d = this.dragging;
    if (d === null || e.pointerId !== d.id) return;
    e.preventDefault();
    e.stopPropagation();
    if (d.unlocked) {
      this.moveCursorTo(e.clientX + d.dx, e.clientY + d.dy);
      return;
    }
    if (!d.moved && Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) < 6)
      return;
    if (!d.moved) {
      d.moved = true; // повёл до разблокировки — прокрутка карты
      if (d.timer) clearTimeout(d.timer);
      this.requestUpdate();
    }
    this.eventBus.emit(new DragEvent(e.clientX - d.lx, e.clientY - d.ly));
    d.lx = e.clientX;
    d.ly = e.clientY;
    this.lastTileReq = null;
  }

  private dragEnd(e: PointerEvent) {
    const d = this.dragging;
    if (d === null) return;
    e.stopPropagation();
    if (d.timer) clearTimeout(d.timer);
    (e.currentTarget as HTMLElement | null)?.classList?.remove("aimc-cross-on");
    this.dragging = null;
    this.stopEdgePan();
    this.requestUpdate();
    if (d.unlocked) {
      // запомнить, где оставили мушку (на аккаунте, у телефона своя запись)
      const W = window.innerWidth || 1;
      const H = window.innerHeight || 1;
      this.userSettings?.setAimCursor?.(this.cursor.x / W, this.cursor.y / H);
    }
    if (!d.moved && !d.unlocked && e.type === "pointerup") {
      this.eventBus.emit(new AimRadialEvent(this.cursor.x, this.cursor.y));
    }
  }

  // ── протяжка за край экрана (terron 15.10 вечер) ───────────────────
  // Владелец: «если я тяну за пределы экрана — значит хочу дальше, позволяй».
  // Точка (мушка или гост) упирается в край, а карта едет навстречу.
  // ⚠️ terron 15.10 вечер (владелец: «камеру отправило непонятно куда»):
  // кнопки стоят У САМОГО НИЗА — внутри зоны края, и прокрутка включалась с
  // первого же движения. Теперь: (1) край «взводится», только когда точка
  // хоть раз побывала внутри карты за этот жест; (2) у края надо задержаться
  // EDGE_DWELL_MS; (3) зона и скорость втрое скромнее.
  private static readonly EDGE = 18;
  private static readonly EDGE_DWELL_MS = 300;
  private edgeVec = { x: 0, y: 0 };
  private edgeRaf: number | null = null;
  private edgeArmed = false;
  private edgeSince = 0;

  /** Новый жест (нажали мушку или кнопку) — край снова не взведён. */
  private resetEdge() {
    this.edgeArmed = false;
    this.edgeSince = 0;
    this.stopEdgePan();
  }
  /** где гост, пока ведут кнопку (мушка в это время спрятана) */
  private placePos: { x: number; y: number } | null = null;

  private moveCursorTo(
    rawX: number,
    rawY: number,
    place = false,
    finger?: { x: number; y: number },
  ) {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const E = AimControl.EDGE;
    const x = Math.min(W - E, Math.max(E, rawX));
    const y = Math.min(H - E, Math.max(E, rawY));
    if (place) this.placePos = { x, y };
    else this.cursor = { x, y };
    this.lastTileReq = null;
    // ⚠️ terron 16.10 (владелец: «начал двигать, ушёл в край — до
    // бесконечности двигает», потом «повёл влево — всё зависло; либо не давай
    // двигать, либо во все стороны»): гост ведётся со сдвигом от пальца, и
    // прокрутка у края застревала. При ведении госта карта НЕ прокручивается
    // вовсе — гост упирается в край экрана. Прокрутка у края осталась только
    // у перетаскивания самой мушки.
    if (finger !== undefined) {
      this.edgeVec = { x: 0, y: 0 };
      this.stopEdgePan();
      this.requestUpdate();
      return;
    }
    const inside = x === rawX && y === rawY;
    if (inside) {
      this.edgeArmed = true;
      this.edgeSince = 0;
    }
    // перелёт за край → скорость прокрутки (px за кадр), с потолком
    const speed = (over: number) =>
      over === 0
        ? 0
        : Math.sign(over) * Math.min(9, 1.5 + Math.abs(over) * 0.08);
    if (!this.edgeArmed || inside) {
      this.edgeVec = { x: 0, y: 0 };
    } else {
      if (this.edgeSince === 0) this.edgeSince = performance.now();
      this.edgeVec = { x: speed(x - rawX), y: speed(y - rawY) };
    }
    if (
      (this.edgeVec.x !== 0 || this.edgeVec.y !== 0) &&
      this.edgeRaf === null
    ) {
      const step = () => {
        if (this.edgeVec.x === 0 && this.edgeVec.y === 0) {
          this.edgeRaf = null;
          return;
        }
        if (performance.now() - this.edgeSince >= AimControl.EDGE_DWELL_MS) {
          this.eventBus.emit(new DragEvent(this.edgeVec.x, this.edgeVec.y));
          this.lastTileReq = null;
        }
        if (this.placePos !== null) {
          this.eventBus.emit(
            new MouseMoveEvent(this.placePos.x, this.placePos.y),
          );
        }
        this.edgeRaf = requestAnimationFrame(step);
      };
      this.edgeRaf = requestAnimationFrame(step);
    }
    this.requestUpdate();
  }

  private stopEdgePan() {
    this.edgeVec = { x: 0, y: 0 };
    if (this.edgeRaf !== null) {
      cancelAnimationFrame(this.edgeRaf);
      this.edgeRaf = null;
    }
  }

  private centerCursor() {
    this.cursor = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  }

  /** Мушка туда, где игрок её оставил (настройка, у телефона своя). */
  private restoreCursor() {
    const saved = this.desktop() ? null : this.userSettings?.aimCursor?.();
    if (!saved) {
      this.centerCursor();
      return;
    }
    const W = window.innerWidth;
    const H = window.innerHeight;
    const E = 24;
    this.cursor = {
      x: Math.min(W - E, Math.max(E, saved.fx * W)),
      y: Math.min(H - E, Math.max(E, saved.fy * H)),
    };
  }

  private layout(): AimLayout {
    return this.userSettings?.aimLayout() ?? "classic";
  }

  private enabled(): boolean {
    return this.layout() !== "classic";
  }

  /** последняя схема, сообщённая серверу (тест-кейс «100 команд») */
  private sentLayout: string | null = null;

  tick() {
    const lay = this.layout();
    if (lay !== this.sentLayout && this.eventBus) {
      this.sentLayout = lay;
      this.eventBus.emit(new SendAimLayoutEvent(lay));
    }
    const my = this.game?.myPlayer() ?? null;
    const on =
      this.enabled() &&
      my !== null &&
      my.isAlive() &&
      !this.game.inSpawnPhase();
    if (!on) {
      if (this.active) {
        this.active = false;
        this.actions = null;
        this.cancelHolds();
        this.releaseSpace();
        this.requestUpdate();
      }
      return;
    }
    if (!this.active) {
      this.active = true;
      this.restoreCursor();
    }
    document.body.classList.add("aim-mode");

    const cell = this.transformHandler.screenToWorldCoordinates(
      this.cursor.x,
      this.cursor.y,
    );
    this.tile = this.game.isValidCoord(cell.x, cell.y)
      ? this.game.ref(cell.x, cell.y)
      : null;

    // ⚠️ Цель сменилась, пока кнопку держат (соседа съели, отбили тайл, увели
    // прицел тапом) — удержание отменяем. Иначе палец, начатый на «строить
    // город», досчитывается уже по чужой земле и уходит не туда.
    const kind = this.contextKind();
    if (this.lastKind !== null && kind !== this.lastKind) this.cancelHolds();
    this.lastKind = kind;

    const now = Date.now();
    this.measureDeskSlot(now);
    const stale = now - this.lastReqAt > ACTIONS_REFRESH_MS;
    if (
      this.tile !== null &&
      !this.pending &&
      now - this.lastReqAt >= ACTIONS_MOVE_MS &&
      (this.tile !== this.lastTileReq || stale)
    ) {
      this.pending = true;
      this.lastReqAt = now;
      this.lastTileReq = this.tile;
      const asked = this.tile;
      my!
        .actions(this.tile)
        .then((a) => {
          this.actions = a;
          this.actionsTile = asked;
          // буферы радиала кормим тем же ответом — иначе он покажет стухшее
          this.buildMenu.playerBuildables = a.buildableUnits;
        })
        .catch(() => {})
        .finally(() => {
          this.pending = false;
        });
    }
    this.requestUpdate();
  }

  // ── корабль только на воде (terron 15.10 ночь) ────────────────────
  // Владелец: «корабли показывай СТРОГО на воде, на экране строительства и
  // так места нет». Поиск ближайшей воды с суши убран целиком.
  /**
   * terron 15.10 вечер (владелец: «где кнопка для постройки ульты и атаки
   * ультой»): кнопка ульты — ТЕМ ЖЕ расчётом, что слот десктопной панели
   * (`ultSlotUnitType`): до фиксации — звезда выбора (открывает радиал у
   * прицела, там выбор ульты), потом штаб, достроен — его каст (Шпионаж и
   * Ленд-лиз — украденный/поставленный заряд). Штаб — только на своей земле,
   * каст — только где ядро разрешает его ПО ЭТОЙ клетке.
   */
  /**
   * Кнопки ульты. До фиксации ядром: выбранная в табло ульта (держишь —
   * гост, отпустил — штаб у мушки) + звезда, открывающая табло выбора.
   */
  private ultItems(own: boolean): PadItem[] {
    const me = this.game.myPlayer();
    if (me === null) return [];
    const fixed = me.ultimateChoice?.() ?? null;
    if (fixed === null) {
      if (!own) return [];
      const out: PadItem[] = [];
      if (this.pendingUlt !== null)
        out.push(this.unitItem(this.pendingUlt, true));
      out.push({
        id: "ult",
        label: L("Ульта", "Ultimate"),
        icon: ultStarIcon,
        cost: null,
        enabled: true,
        gold: true,
        instant: true,
        run: () => {
          this.ultChooserOpen = !this.ultChooserOpen;
          this.requestUpdate();
        },
      });
      return out;
    }
    this.pendingUlt = null;
    this.ultChooserOpen = false;
    const stolen = (me.stolenCasts?.() ?? []).filter(
      (t) => me.chargeCastAvailable?.(t) ?? false,
    );
    const slot =
      ultSlotUnitType(fixed, (t) => me.hasUltimate?.(t) ?? false, stolen) ??
      fixed;
    if (slot === fixed && Structures.has(slot)) {
      return own ? [this.unitItem(slot, true)] : [];
    }
    // владелец 16.10: слот удара ультой стоит всегда; нельзя по этой клетке —
    // кнопка серая, а не пропадает (иначе ряд прыгает)
    const bu = this.buildable(slot);
    const item = this.unitItem(slot, true);
    if (bu === undefined || bu.canBuild === false) item.enabled = false;
    return [item];
  }

  // ── табло выбора ульты (terron 15.10 вечер) ────────────────────────
  // Владелец: «ты забыл адаптировать выбор ульты… можно вместо чата
  // разворачивать; все кнопки — реролл и т. д. — не забудь». Та же сетка, что
  // у десктопной панели (buildUltimateGrid, замки, прем-ряд, полигон — весь
  // список), тот же платный реролл и те же цифры секретных кодов. Панель
  // встаёт над строкой кнопок, на месте ленты и чата.
  private ultChooserOpen = false;
  private pendingUlt: UnitType | null = null;
  private refreshBusy = false;
  private loggedIn: boolean | null = null;

  private gameIdFromUrl(): string {
    try {
      return location.pathname.split("/game/")[1] ?? "";
    } catch {
      return "";
    }
  }

  private onUltDigit(digit: number): boolean {
    const revealed = feedSecretDigit(digit);
    if (revealed === null) return false;
    this.pendingUlt = revealed;
    this.ultChooserOpen = false;
    toast(
      L("Ты нашёл клад — ставь", "You found a treasure — place it"),
      "success",
    );
    this.requestUpdate();
    return true;
  }

  private async onUltRefresh() {
    if (this.refreshBusy) return;
    const gameId = this.gameIdFromUrl();
    if (!gameId) {
      toast(L("Рефреш недоступен", "Refresh unavailable"), "error");
      return;
    }
    this.refreshBusy = true;
    this.requestUpdate();
    try {
      const res = await refreshUltimates(gameId);
      if (res.ok) {
        bumpUltRefreshOffset();
        toast(
          L(
            `Ульты обновлены · остаток ${res.lts ?? "?"} ЛТС`,
            `Ultimates refreshed · ${res.lts ?? "?"} LTS left`,
          ),
          "success",
        );
      } else if (res.error === "insufficient") {
        toast(L("Не хватает ЛТС", "Not enough LTS"), "error");
      } else if (res.error === "unauthorized") {
        this.loggedIn = false;
        toast(L("Войдите в аккаунт", "Log in first"), "error");
      } else {
        toast(L("Ошибка рефреша", "Refresh failed"), "error");
      }
    } finally {
      this.refreshBusy = false;
      this.requestUpdate();
    }
  }

  private renderUltChooser(): TemplateResult {
    if (this.loggedIn === null) {
      this.loggedIn = false;
      void isLoggedIn()
        .then((v) => {
          this.loggedIn = v;
          this.requestUpdate();
        })
        .catch(() => {});
    }
    const pool = Ultimates.types.filter(
      (t) =>
        this.game.config?.()?.isUnitDisabled?.(t as never) !== true &&
        !isUltRollDisabled(t),
    );
    const showAll = isTestGroundActive();
    const unlocked = ultPrimeUnlocked();
    const grid = buildUltimateGrid(
      pool,
      effectiveUltSeed(this.game.myPlayer()?.smallID() ?? 0),
      showAll,
      ultLockedForMe,
      unlocked,
      getUltRefreshOffset() === 0,
    );
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const cell = (
      slot: { type: UnitType | null; premium: boolean },
      i: number,
    ) => {
      const tap = (e: Event) => {
        stop(e);
        if (this.onUltDigit(i + 1)) return;
        if (slot.type === null) return;
        const keyLocked = ultLockedForMe(slot.type);
        if ((slot.premium && !unlocked) || keyLocked) {
          toast(
            translateText(
              keyLocked ? "ultimate.locked_hint" : "ultimate.prime_locked",
            ),
            "info",
          );
          return;
        }
        this.pendingUlt = slot.type;
        this.ultChooserOpen = false;
        this.requestUpdate();
      };
      if (slot.type === null) {
        return html`<button class="aimc-uc aimc-uc-empty" @pointerup=${tap}>
          <i>${i + 1}</i>
        </button>`;
      }
      const t = slot.type;
      const keyLocked = ultLockedForMe(t);
      const locked = (slot.premium && !unlocked) || keyLocked;
      const m = unitMeta(t);
      const cost = this.buildable(t)?.cost;
      return html`<button
        class="aimc-uc ${locked ? "aimc-uc-locked" : ""} ${this.pendingUlt === t
          ? "aimc-uc-on"
          : ""}"
        data-ult=${t}
        @pointerup=${tap}
      >
        <i>${i + 1}</i>
        ${m ? html`<img src=${m.icon} alt="" draggable="false" />` : ""}
        <span class="aimc-uc-name"
          >${m ? translateText("unit_type." + m.key) : t}</span
        >
        <span class="aimc-uc-cost"
          >${locked
            ? keyLocked
              ? "🔒 500 💎"
              : "PRIME"
            : cost !== undefined
              ? renderNumber(cost)
              : ""}</span
        >
      </button>`;
    };
    return html`<div
      class="aimc-ultpanel"
      @pointerdown=${(e: Event) => e.stopPropagation()}
      @pointerup=${(e: Event) => e.stopPropagation()}
    >
      <div class="aimc-uc-head">
        <span>${translateText("ultimate.chooser_title")}</span>
        <button
          class="aimc-uc-x"
          @pointerup=${(e: Event) => {
            stop(e);
            this.ultChooserOpen = false;
            this.requestUpdate();
          }}
        >
          ✕
        </button>
      </div>
      <div class="aimc-uc-grid ${showAll ? "aimc-uc-all" : ""}">
        ${grid.map((g, i) => cell(g, i))}
      </div>
      ${this.loggedIn
        ? html`<button
            class="aimc-uc-refresh"
            ?disabled=${this.refreshBusy}
            data-aim-id="ult-refresh"
            @pointerup=${(e: Event) => {
              stop(e);
              this.onUltDigit(0);
              void this.onUltRefresh();
            }}
          >
            ${this.refreshBusy
              ? L("Обновляю…", "Refreshing…")
              : L(
                  `↻ Обновить ульты · ${ultRefreshDisplayPrice()} ЛТС`,
                  `↻ Refresh · ${ultRefreshDisplayPrice()} LTS`,
                )}
          </button>`
        : html`<button
            class="aimc-uc-refresh aimc-uc-refresh-off"
            @pointerup=${(e: Event) => {
              stop(e);
              this.onUltDigit(0);
            }}
          >
            ${L("Рефреш ульт — войдите в аккаунт", "Refresh — log in first")}
          </button>`}
      <div class="aimc-uc-foot">
        ${L(
          "1 выбор на игру · выбранная встанет золотой кнопкой — держи и веди к месту",
          "1 pick per game · it becomes a gold button — hold and drag to place",
        )}
      </div>
    </div>`;
  }

  // ── что под прицелом ───────────────────────────────────────────────
  private ownerView(): PlayerView | null {
    if (this.tile === null) return null;
    const o = this.game.owner(this.tile);
    return o.isPlayer() ? (o as PlayerView) : null;
  }

  /** Ядерный мусор на ничьей земле под прицелом. */
  private onFallout(): boolean {
    return (
      this.tile !== null &&
      this.ownerView() === null &&
      (this.game.hasFallout?.(this.tile) ?? false)
    );
  }

  private isMyLand(): boolean {
    const my = this.game.myPlayer();
    const o = this.ownerView();
    return my !== null && o !== null && o.id() === my.id();
  }

  private contextKind(): "own" | "ally" | "foe" | "water" | "none" {
    if (this.tile === null) return "none";
    if (this.isMyLand()) return "own";
    if (!this.game.isLand(this.tile)) return "water";
    const o = this.ownerView();
    const my = this.game.myPlayer();
    if (o !== null && my !== null && o.isFriendly(my)) return "ally";
    return "foe";
  }

  /** Тонкий контекст (см. AimCtx): цвет прицела и контекстные схемы. */
  aimCtx(): AimCtx {
    if (this.tile === null) return "none";
    const kind = this.contextKind();
    if (kind === "own") {
      return this.game.isShore(this.tile) ? "own_shore" : "own";
    }
    if (kind === "water") return "water";
    if (kind === "ally") return "ally";
    const o = this.ownerView();
    if (o === null) return "neutral";
    switch (o.type()) {
      case PlayerType.Bot:
        return "tribe";
      case PlayerType.Nation:
        return "nation";
      default:
        return "human";
    }
  }

  private contextLabel(): { title: string; sub: string } {
    switch (this.contextKind()) {
      case "none":
        return { title: L("вне карты", "off map"), sub: "" };
      case "own":
        return {
          title: L("твоя земля", "your land"),
          sub: L("можно строить", "you can build"),
        };
      case "water":
        return { title: L("вода", "water"), sub: L("море", "sea") };
      default: {
        const o = this.ownerView();
        if (o === null) {
          return {
            title: L("пустошь", "wasteland"),
            sub: L("ничья — можно занять", "unclaimed — can be taken"),
          };
        }
        const who =
          o.type() === PlayerType.Bot
            ? L("племя", "tribe")
            : o.type() === PlayerType.Nation
              ? L("нация", "nation")
              : this.contextKind() === "ally"
                ? L("союзник", "ally")
                : L("игрок", "player");
        return {
          title: o.displayName(),
          sub: `${who} · ${L("войск ", "troops ")}${renderNumber(o.troops())}`,
        };
      }
    }
  }

  // ── каталог слотов ─────────────────────────────────────────────────
  private slots(
    order: readonly UnitType[],
    group: readonly UnitType[],
  ): UnitType[] {
    const disabled = (t: UnitType) =>
      this.game.config?.()?.isUnitDisabled?.(t as never) === true;
    const all = (group as readonly UnitType[]).filter(
      (t) =>
        !disabled(t) && !Ultimates.has(t) && CAST_UNLOCKED_BY[t] === undefined,
    );
    const known = order.filter((t) => all.includes(t));
    const rest = all.filter((t) => !known.includes(t));
    return [...known, ...rest];
  }

  private buildCatalog(): UnitType[] {
    this.buildSlots ??= this.slots(BUILD_ORDER, Structures.types);
    // шахта — только если из неё есть что пускать (SiloGate); не кэшируем:
    // выбор ульты по ходу матча её возвращает
    return this.buildSlots.filter((t) => !hiddenBuild(this.game, t));
  }

  private attackCatalog(): UnitType[] {
    this.attackSlots ??= this.slots(ATTACK_ORDER, BuildableAttacks.types);
    return this.attackSlots;
  }

  private buildable(t: UnitType): BuildableUnit | undefined {
    return this.actions?.buildableUnits?.find((b) => b.type === t);
  }

  /**
   * Одна кнопка панели прицеливания.
   *
   * ⚠️ terron 01.09: `slot` — то, что стоит в раскладке; ЧТО ОНО НА САМОМ ДЕЛЕ
   * показывает и строит, решает `buttonFor` — он знает ОБЕ подмены ульты
   * (чужой слот кастом и подмену самого юнита). Раньше здесь брались голые
   * `unitIcon`/`unitNameI18nKey`, и на телефоне у Пиратства кнопка корабля
   * показывала линкор с подписью «Боевой корабль» — ровно тот репорт, который
   * для радиала уже чинили 23.08.
   */
  private unitItem(slot: UnitType, gold = false): PadItem {
    const hasUlt = (u: UnitType) =>
      this.game.myPlayer()?.hasUltimate(u) ?? false;
    const btn = buttonFor(slot, hasUlt);
    const t = btn.type;
    const bu = this.buildable(t);
    return {
      id: "u:" + t,
      label: translateText(btn.nameKey),
      icon: btn.icon,
      cost: bu?.cost ?? null,
      enabled:
        bu !== undefined && (bu.canBuild !== false || bu.canUpgrade !== false),
      gold,
      unit: t,
      slot,
      danger: DANGEROUS.has(t),
      run: () => {
        if (this.tile === null || bu === undefined) return;
        this.buildMenu.sendBuildOrUpgrade(bu, this.tile);
      },
    };
  }

  /** Классика десктопа: не выключено в лобби и хватает золота. */
  private affordable(t: UnitType): boolean {
    if (this.game.config().isUnitDisabled(t)) return false;
    const my = this.game.myPlayer();
    const bu = this.buildable(t);
    if (my === null || bu === undefined) return false;
    return bu.cost <= my.gold();
  }

  /** Постройки: обычные — в сетку, ульт-штаб — в золотой слот. */
  private buildItems(): { grid: PadItem[]; gold: PadItem[] } {
    const own = this.contextKind() === "own";
    // terron 16.10 (владелец: «порт серый, но я же могу его нажать и
    // двигать… по классике»): постройки — как на десктопе. Кнопка белая, если
    // постройку вообще можно позволить (выключено ли в лобби, хватает ли
    // золота); МЕСТО проверяется при установке: гост магнитится к годной
    // точке, в неправильном месте просто не строится (свежий ответ ядра
    // по клетке под гостом — fireAt).
    const grid = this.buildCatalog().map((t) => {
      const item = this.unitItem(t);
      item.enabled = own && this.affordable(item.unit ?? t);
      item.run = () => this.fireAt(item, this.cursor.x, this.cursor.y);
      return item;
    });
    const gold: PadItem[] = own ? this.ultItems(true) : [];
    return { grid, gold };
  }

  /** Атаки: наземная + десант + строимые атаки; каст ульты — в золотой слот. */
  private attackItems(): { grid: PadItem[]; gold: PadItem[] } {
    const my = this.game.myPlayer()!;
    const kind = this.contextKind();
    const foreign = kind === "foe" || kind === "water" || kind === "ally";
    const grid: PadItem[] = [
      {
        id: "attack",
        // terron 15.10 вечер: по ядерному мусору на ничьей земле атака = зачистка
        label: this.onFallout()
          ? L("Очистка", "Clean up")
          : L("Атака", "Attack"),
        icon: this.onFallout() ? cleanIcon : attackIcon,
        cost: null,
        enabled: foreign && this.actions?.canAttack === true,
        run: () => {
          const o = this.ownerView();
          this.handler.handleAttack(my, o ? o.id() : null);
        },
      },
      {
        id: "boat",
        label: L("Десант", "Boat"),
        icon: boatIcon,
        cost: null,
        // ⚠️ terron 15.10 (владелец: «десант на землю послать — лол»): только
        // туда, куда лодка реально доплывёт. Решает ядро (canBuild лодки на
        // этот тайл — тот же признак, что у радиала), а не «чужая суша».
        // + прицел обязан стоять на БЕРЕГУ: ядро пустило бы лодку и вглубь
        // материка (высадка на ближайший берег владельца), а с прицела это
        // читается как «десант посреди суши» (владелец 15.10).
        enabled:
          (kind === "foe" || kind === "ally") &&
          this.tile !== null &&
          // владелец 15.10 ночь: лодка доступна, если вода рядом и цель
          // достижима — это и есть canBuild ядра (как centerIsBoat радиала);
          // требование «прицел на берегу» снято.
          // this.game.isShore(this.tile) &&
          this.actions?.buildableUnits?.some(
            (b) => b.type === UnitType.TransportShip && b.canBuild !== false,
          ) === true,
        // ⚠️ terron 16.10 (репорт Smart «не работает десант», видео + запись
        // матча DU1V5u2y: кнопка белая, тап — приказа на сервере нет): перед
        // приказом стоял лишний запрос bestTransportShipSpawn к воркеру, и его
        // «нельзя» молча гасил высадку. Радиал шлёт приказ сразу — проверку
        // делает ядро (TransportShipExecution); здесь так же.
        run: () => {
          if (this.tile === null) return;
          this.handler.handleBoatAttack(my, this.tile);
        },
      },
    ];
    // terron 15.10 ночь (владелец: «в атаке ты потерял десант, он же самолёт»):
    // воздушная высадка — как в радиале (airAssaultMenuElement): кнопка есть,
    // если у игрока есть аэропорт; живая — с аэропорта нужного уровня и при
    // хватающем золоте, только по чужой/ничьей суше.
    // владелец 15.10 ночь («дрон есть, десанта не вижу»): кнопка видна
    // ВСЕГДА, как дрон; без аэропорта нужного уровня — серая.
    const airports = my.units(UnitType.Airport);
    {
      const cost = my.nextAirAssaultCost?.() ?? 0;
      grid.push({
        id: "air",
        label: L("Высадка", "Air drop"),
        icon: airIcon,
        cost: cost > 0 ? BigInt(cost) : null,
        enabled:
          kind === "foe" &&
          airports.some(
            (a) =>
              !a.isUnderConstruction() && airportLevelLandsTroops(a.level()),
          ) &&
          (cost <= 0 || my.gold() >= BigInt(cost)),
        run: () => {
          if (this.tile !== null) this.handler.handleAirAssault(my, this.tile);
        },
      });
    }
    for (const slot of this.attackCatalog()) {
      // terron 25.08: ТЕРРАФОРМИНГ — кнопки обычных ядерок у владельца ульты
      // показывают её ракеты («Насыпь» и «Ядерный удар»). Подмена делается
      // ЗДЕСЬ, а не в каталоге: каталог считается один раз за матч, а ульту
      // выбирают уже в бою. client/UltSlots.ts
      const item = this.unitItem(slot);
      // ⚠️ По чужой клетке — только НОВЫЙ запуск (canBuild). Апгрейд
      // («рядом стоит свой корабль») делал кнопку корабля живой над пустошью.
      const bu = this.buildable(item.unit ?? slot);
      if (!foreign || bu === undefined || bu.canBuild === false) {
        item.enabled = false;
      }
      grid.push(item);
    }
    // владелец 15.10 ночь: мирную стройку и атаку «слегка» отделить визуально
    for (const it of grid) it.tone = "atk";
    const gold: PadItem[] = foreign ? this.ultItems(false) : [];
    return { grid, gold };
  }

  // ── контекстные схемы («Под пальцем», «Полоса») ───────────────────
  /**
   * terron 15.10: НАБОР ПО КОНТЕКСТУ. Первый пункт — ГЛАВНОЕ действие клетки
   * (большая кнопка под большим пальцем), дальше по убыванию вероятности.
   * Главное действие у контекста фиксировано (своя земля → Город, берег → Порт,
   * чужая/ничья → Атака, вода → Корабль, союзник → войска в помощь): рука
   * запоминает место, а доступность честно гасит кнопку.
   * Всё, что не влезло, — в «Ещё» (полный набор контекста) и в меню у прицела.
   */
  contextSet(ctx: AimCtx = this.aimCtx()): PadItem[] {
    const my = this.game.myPlayer();
    if (my === null || ctx === "none") return [];
    const o = this.ownerView();
    const ia = this.actions?.interaction;
    const build = this.buildItems();
    const attack = this.attackItems();
    const byUnit = (items: PadItem[], t: UnitType) =>
      items.find((i) => i.unit === t);
    const pick = (items: PadItem[], order: UnitType[]): PadItem[] =>
      order
        .map((t) => byUnit(items, t))
        .filter((i): i is PadItem => i !== undefined);
    const rest = (items: PadItem[], taken: PadItem[]) =>
      items.filter((i) => !taken.includes(i));

    const diplo: PadItem[] = [];
    if (o !== null) {
      if (ctx === "ally") {
        diplo.push(
          {
            id: "d:troops",
            label: L("Войска", "Troops"),
            icon: donateTroopsIcon,
            cost: null,
            enabled: ia?.canDonateTroops === true,
            run: () => this.handler.handleDonateTroops(o),
          },
          {
            id: "d:gold",
            label: L("Золото", "Gold"),
            icon: donateGoldIcon,
            cost: null,
            enabled: ia?.canDonateGold === true,
            run: () => this.handler.handleDonateGold(o),
          },
          {
            id: "d:break",
            label: L("Разорвать", "Break"),
            icon: breakIcon,
            cost: null,
            enabled: ia?.canBreakAlliance === true,
            danger: true,
            run: () => this.handler.handleBreakAlliance(my, o),
          },
        );
      } else {
        diplo.push({
          id: "d:ally",
          label: L("Союз", "Alliance"),
          icon: allianceIcon,
          cost: null,
          enabled: ia?.canSendAllianceRequest === true,
          run: () => this.handler.handleAllianceRequest(my, o),
        });
        // «Цель» — метка для СОЮЗНИКОВ (бьём вместе). Союзников нет — метить
        // некому; бета 15.10: «что такое цель, я не понял» — только при союзе.
        if (my.allies().length > 0) {
          diplo.push({
            id: "d:target",
            label: L("Цель", "Target"),
            icon: markIcon,
            cost: null,
            enabled: ia?.canTarget === true,
            run: () => this.handler.handleTargetPlayer(o.id()),
          });
        }
      }
    }

    const atk = attack.grid.find((i) => i.id === "attack")!;
    const boat = attack.grid.find((i) => i.id === "boat")!;
    // владелец 16.10: место под удар ультой в атаке есть ВСЕГДА — нет удара
    // (ульта не выбрана или без каста) — пустое место, ряд не прыгает
    const ultSlot: PadItem[] =
      attack.gold.length > 0
        ? attack.gold
        : [
            {
              id: "ult-slot",
              label: "",
              icon: "",
              cost: null,
              enabled: false,
              gold: true,
              placeholder: true,
              run: () => {},
            },
          ];
    switch (ctx) {
      case "own":
      case "own_shore": {
        const order =
          ctx === "own_shore"
            ? [UnitType.Port, UnitType.City, UnitType.DefensePost]
            : [UnitType.City, UnitType.DefensePost, UnitType.SAMLauncher];
        const head = pick(build.grid, order);
        return [...head, ...build.gold, ...rest(build.grid, head)];
      }
      case "water": {
        // владелец 15.10 ночь: на воде — ВСЁ, что в норме можно наводить по
        // воде (корабль, ядерки, дроны, водные ульты). Можно ли — решает ядро
        // (canBuild на этом тайле), как в радиале; сухопутные кнопки (атака,
        // десант, высадка с воздуха) по воде смысла не имеют — их нет.
        // const ship = byUnit(attack.grid, UnitType.Warship);
        // return ship ? [ship] : [];
        const strikes = attack.grid.filter(
          (i) => i !== atk && i !== boat && i.id !== "air",
        );
        return [...strikes, ...ultSlot];
      }
      case "ally":
        return [...diplo, atk, boat];
      case "neutral": {
        // ничья земля: занять, высадиться, ульта; ракеты — тоже можно
        const strikes = attack.grid.filter(
          // владелец 16.10: «корабли, когда смотрим на землю, — нелогично»:
          // по суше корабля нет, он только на воде
          (i) => i !== atk && i !== boat && i.unit !== UnitType.Warship,
        );
        return [atk, boat, ...ultSlot, ...strikes];
      }
      default: {
        // племя / нация / игрок: атака под пальцем, рядом десант и ракеты
        const strikes = attack.grid.filter(
          // владелец 16.10: «корабли, когда смотрим на землю, — нелогично»:
          // по суше корабля нет, он только на воде
          (i) => i !== atk && i !== boat && i.unit !== UnitType.Warship,
        );
        return [atk, boat, ...ultSlot, ...diplo, ...strikes];
      }
    }
  }

  /** Кнопка «меню у прицела» (радиал: ульта, дипломатия, эмодзи). */
  private menuItem(): PadItem {
    return {
      id: "menu",
      label: L("Меню", "Menu"),
      icon: "",
      glyph: "☰",
      cost: null,
      enabled: true,
      instant: true,
      run: () =>
        this.eventBus.emit(new AimRadialEvent(this.cursor.x, this.cursor.y)),
    };
  }

  /**
   * «Полоса»: одна строка контекстных кнопок по низу экрана (главное — первое
   * и крупнее), справа «Ещё» и меню. Минимум места на экране телефона.
   */
  private renderStrip(): TemplateResult {
    // terron 15.10 вечер (владелец): весь контекст, без «Ещё» и «Меню», порядок
    // — stripOrder. ВСЕГДА ОДНА строка («не надо в 2 ряда, просто узкие
    // кнопки»): кнопки сужаются под ширину экрана; уже 44 px подпись прячется
    // (иконка и цена остаются), уже 34 px — и цена.
    const items = stripOrder(this.contextSet(), this.contextKind() === "own");
    this.stripItems = items;
    this.preloadIcons(items);
    // terron 15.10 ночь (владелец: «зачем разные разметки ширины — одинаково,
    // чтобы не дёргалось, лучше пустые места»): число слотов строки не зависит
    // от контекста — максимум из виденных за матч;
    // недостающие — пустые места. Ширина кнопок и общий размер ряда одни и те
    // же на стройке и в атаке, кнопки не прыгают.
    // ⚠️ без искусственного минимума (владелец: «2 пустых слота зачем») —
    // пустые места только там, где в этом контексте кнопок меньше, чем в
    // самом большом из виденных.
    this.stripSlots = Math.max(this.stripSlots, items.length);
    const n = this.stripSlots;
    // владелец 15.10 ночь: «убери пробел между кнопками, на всю ширину,
    // пробелы равные». Ряд — во всю ширину, слоты равные (flex: 1), зазор
    // один на всех; отдельного зазора перед дипломатией больше нет — боевые
    // кнопки отличаются тоном (tone: "atk"). --aimc-sw — расчётная ширина
    // слота, по ней прячутся подписи на узких кнопках.
    const desk = this.deskSlot;
    // terron 16.10 (владелец: «на телефонах кнопки больше визуально
    // отображаемых — поделить всё пространство на равные кнопки, часть
    // невидимая»): на телефоне зазоров нет, ряд делится на равные зоны
    // нажатия во всю ширину, а видимая кнопка внутри зоны — прежнего размера
    // (прозрачная рамка = невидимая часть зоны, сверху и снизу тоже).
    const hit = desk === null && !this.desktop();
    const GAP = hit ? 0 : 4;
    const avail =
      desk !== null ? desk.width : Math.min(window.innerWidth, 720) - 12;
    const w = Math.max(24, Math.floor((avail - GAP * (n - 1)) / n));
    const narrow =
      w < 44 ? (w < 34 ? "aimc-narrow aimc-tiny" : "aimc-narrow") : "";
    const empty = n - items.length;
    const deskStyle =
      desk !== null
        ? `inset:auto;left:${desk.left}px;width:${desk.width}px;bottom:${desk.bottom}px;padding-bottom:0;`
        : this.deskPending(Date.now())
          ? "visibility:hidden;"
          : "";
    return html`<div
      class="aimc-pad aimc-strip ${narrow} ${desk !== null
        ? "aimc-desk"
        : ""} ${hit ? "aimc-hit" : ""}"
      style="${deskStyle}--aimc-sw:${w}px;--aimc-gap:${GAP}px"
    >
      <div class="aimc-strip-row">
        ${repeat(
          items,
          (item) => item.id,
          (item) =>
            item.placeholder
              ? html`<span class="aimc-slot-empty" data-aim-id=${item.id}></span>`
              : this.renderBtn(item),
        )}
        ${Array.from(
          { length: empty },
          () => html`<span class="aimc-slot-empty"></span>`,
        )}
      </div>
    </div>`;
  }

  // ── нажатие (тап) ──────────────────────────────────────────────────
  /**
   * terron 15.10 вечер (владелец: «нажал кнопку и держу — показывать её
   * радиус, ну если ПВО; и дать двигать, ставить когда отпущу»): нажатие на
   * кнопку юнита взводит ОБЫЧНЫЙ гост постройки (тот же, что на десктопе: круг
   * ПВО, щита, завода, воронка ракеты) у мушки. Ведёшь палец — мушка с гостом
   * едет следом; отпустил — действие по клетке под мушкой.
   */
  // ── кнопка: тап или «веду гост» (terron 15.10 вечер) ───────────────
  // Владелец: «нажал постройку или атаку снизу — могу вести палец СРАЗУ, мушка
  // пропадает, вместо неё гост под пальцем; отпустил — там и ставлю». Короткий
  // тап без движения — действие по клетке под мушкой, как раньше.
  private placing: {
    id: string;
    x: number;
    y: number;
    dragged: boolean;
  } | null = null;

  /** Удержание мушки до разблокировки её перетаскивания. */
  static readonly UNLOCK_MS = 1000;

  private press(e: PointerEvent, item: PadItem) {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    if (!item.enabled) {
      el.classList.add("aimc-nope");
      setTimeout(() => el.classList.remove("aimc-nope"), 250);
      return;
    }
    if (item.instant) {
      item.run();
      return;
    }
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* синтетические события без указателя — не беда */
    }
    this.clearGhost();
    this.resetEdge();
    this.armed = item.id;
    el.classList.add("aimc-armed");
    this.placing = {
      id: item.id,
      x: e.clientX ?? 0,
      y: e.clientY ?? 0,
      dragged: false,
    };
    if (item.unit !== undefined && this.uiState) {
      // гост с радиусом (ПВО, щит, воронка) сразу — у мушки
      this.uiState.ghostStructure = item.unit as never;
      this.eventBus.emit(new MouseMoveEvent(this.cursor.x, this.cursor.y));
    }
  }

  /**
   * terron 16.10 (владелец: «отмена нужна — зону куда завести, типа в самый
   * верх»): пока ведут гост, вверху экрана полоса «Отмена»; палец в ней —
   * гост гаснет, отпустил там — ничего не ставим. Зона по ПАЛЬЦУ, не по
   * госту (гост ведётся относительно мушки и выше пальца).
   */
  static readonly CANCEL_H = 72;
  private cancelArmed = false;

  /**
   * terron 16.10 (владелец: «свайп снизу убирал и возвращал кнопки на
   * телефоне»): палец с кнопки повёл ВНИЗ — ряд прячется, внизу остаётся
   * язычок; свайп вверх по язычку (или тап) — кнопки вернулись. Только
   * телефон: на десктопе ряд в одной линии с лентой и панелью. Вверх и вбок
   * по-прежнему ведут гост постройки.
   */
  static readonly HIDE_SWIPE_PX = 36;
  private padHidden(): boolean {
    return (
      !this.desktop() && (this.userSettings?.aimPadHidden?.() ?? false)
    );
  }
  private setPadHidden(v: boolean) {
    this.userSettings?.setAimPadHidden?.(v);
    this.padSig = "";
    navigator.vibrate?.(10);
    this.requestUpdate();
  }
  /**
   * terron 16.10 (владелец: «тут не надо ничего отображать; весь нижний экран
   * должно быть можно свайпать вверх-вниз, и это переключает настройку»):
   * свайп по полосе с золотом и войсками (панель войск и её обёртка) — вверх
   * показывает ряд кнопок, вниз прячет. Только по ней: ряд кнопок свайп не
   * ловит (с кнопки тянут постройку), лента событий — тоже (своя прокрутка).
   */
  private swipe: { id: number; x: number; y: number; done: boolean } | null =
    null;
  private inBottomHud(t: EventTarget | null): boolean {
    const el = t as Element | null;
    if (!el?.closest) return false;
    if (el.closest("input, textarea, select, .events-container")) return false;
    return el.closest("div:has(> control-panel), control-panel") !== null;
  }
  private onBottomSwipeStart = (e: PointerEvent) => {
    if (e.pointerType === "mouse" || !this.active || this.desktop()) return;
    const l = this.layout();
    if (l !== "thumb" && l !== "strip") return;
    if (!this.inBottomHud(e.target)) return;
    this.swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, done: false };
  };
  private onBottomSwipeMove = (e: PointerEvent) => {
    const s = this.swipe;
    if (s === null || s.done || e.pointerId !== s.id) return;
    const dy = e.clientY - s.y;
    const dx = e.clientX - s.x;
    if (Math.abs(dy) < AimControl.HIDE_SWIPE_PX || Math.abs(dy) < Math.abs(dx) * 1.5)
      return;
    s.done = true;
    const hide = dy > 0;
    if (hide !== this.padHidden()) this.setPadHidden(hide);
  };
  private onBottomSwipeEnd = (e: PointerEvent) => {
    if (this.swipe !== null && e.pointerId === this.swipe.id) this.swipe = null;
  };

  private dragPlace(e: PointerEvent, item: PadItem) {
    const p = this.placing;
    if (p === null || p.id !== item.id || this.armed !== item.id) return;
    // ⚠️ terron 16.10 (владелец: «свайп только по линии, иначе когда тянем
    // здание выставить — всё схлопывается»): с ряда кнопок ряд НЕ прячем —
    // движение с кнопки всегда ведёт гост; прятать/показывать — только свайп
    // по полосе с золотом и войсками (onBottomSwipe*).
    if (item.unit === undefined) return; // атака/десант без госта — тап
    e.preventDefault();
    e.stopPropagation();
    const inCancel = p.dragged && (e.clientY ?? 0) < AimControl.CANCEL_H;
    if (inCancel !== this.cancelArmed) {
      this.cancelArmed = inCancel;
      if (this.uiState) {
        this.uiState.ghostStructure = inCancel ? null : (item.unit as never);
      }
      if (inCancel) this.stopEdgePan();
      navigator.vibrate?.(8);
      this.requestUpdate();
    }
    if (inCancel) return;
    const dx = (e.clientX ?? 0) - p.x;
    const dy = (e.clientY ?? 0) - p.y;
    if (!p.dragged && Math.abs(dx) + Math.abs(dy) < 6) return;
    if (!p.dragged) {
      p.dragged = true; // мушка прячется, ведём гост
      this.requestUpdate();
    }
    // ⚠️ ОТНОСИТЕЛЬНО мушки, а не «под палец»: палец стартует с кнопки у
    // нижней кромки, и гост прыгал туда (владелец: «телепортируется»). Гост
    // начинает в точке мушки и едет на столько же, на сколько палец.
    this.moveCursorTo(this.cursor.x + dx, this.cursor.y + dy, true, {
      x: e.clientX ?? 0,
      y: e.clientY ?? 0,
    });
    const pp = this.placePos!;
    this.eventBus.emit(new MouseMoveEvent(pp.x, pp.y));
  }

  private clearGhost() {
    if (this.placing !== null && this.uiState) {
      this.uiState.ghostStructure = null;
    }
    this.cancelArmed = false;
    this.placing = null;
    this.placePos = null;
    this.stopEdgePan();
    this.requestUpdate();
  }

  private release(e: PointerEvent, item: PadItem) {
    // ⚠️ Не пускаем отпускание дальше: обработчик карты (window pointerup)
    // принимал его за тап по карте и открывал радиал у кнопки (репорт Smart).
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.classList.remove("aimc-armed");
    const placed = this.placing;
    const at = this.placePos;
    const cancelled = this.cancelArmed;
    this.clearGhost();
    if (cancelled) {
      this.armed = null;
      return; // отпустил в зоне «Отмена»
    }
    if (this.armed !== item.id) return;
    this.armed = null;
    if (placed !== null && placed.dragged && at !== null) {
      this.fireAt(item, at.x, at.y);
      return;
    }
    // отпустил за пределами кнопки — передумал
    if (
      e.clientX !== undefined &&
      e.clientY !== undefined &&
      (e.clientX !== 0 || e.clientY !== 0)
    ) {
      const r = el.getBoundingClientRect();
      if (
        r.width > 0 &&
        (e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom)
      ) {
        return;
      }
    }
    if (!item.enabled) return;
    navigator.vibrate?.(12);
    item.run();
  }

  /** Действие юнитом по клетке под мушкой после перетаскивания. */
  private fireAt(item: PadItem, sx: number, sy: number) {
    const my = this.game.myPlayer();
    const t = item.unit;
    if (my === null || t === undefined) return;
    const cell = this.transformHandler.screenToWorldCoordinates(sx, sy);
    if (!this.game.isValidCoord(cell.x, cell.y)) return;
    const tile = this.game.ref(cell.x, cell.y);
    my.actions(tile)
      .then((a) => {
        const bu = a.buildableUnits?.find((b) => b.type === t);
        if (bu === undefined) return;
        if (bu.canBuild === false && bu.canUpgrade === false) return;
        navigator.vibrate?.(12);
        this.buildMenu.sendBuildOrUpgrade(bu, tile);
      })
      .catch(() => {});
  }

  private disarm(e: PointerEvent) {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).classList.remove("aimc-armed");
    this.armed = null;
    this.clearGhost();
  }

  /** Снять нажатие (смена цели, выключение слоя). */
  private cancelHolds() {
    // перетаскивание с гостом — само меняет клетку, его не отменяем
    if (this.placing?.dragged) return;
    this.armed = null;
    this.clearGhost();
    for (const el of this.querySelectorAll(".aimc-armed")) {
      el.classList.remove("aimc-armed");
    }
  }

  // ── десктоп (terron 15.10 вечер) ───────────────────────────────────
  // Владелец: «разделяй десктоп и телефоны; на десктопе — кнопки в центре,
  // бинды 1234567890, контекст под мышкой, клики как обычно (левый — атака,
  // правый — радиал)». Мушки нет — прицел это сама мышь (onMouseFollow); левый
  // клик гасит InputHandler (aimControl + мышь → атака). Клавиши 1…0 жмут
  // кнопки строки ПО ПОРЯДКУ — по клетке под мышью.
  private stripItems: PadItem[] = [];
  /** Слотов в «Полосе» — растёт, не уменьшается (одна ширина на все контексты). */
  private stripSlots = 0;
  /**
   * terron 15.10 ночь (владелец: «иконки мигают при переходе стройка ↔
   * атака»): при смене контекста кнопки пересоздаются, и <img> отрисовывался
   * пустым, пока браузер заново декодирует картинку. Держим все иконки
   * однажды декодированными в памяти — новая кнопка рисует их сразу.
   */
  private static iconCache = new Map<string, HTMLImageElement>();
  private preloadIcons(items: PadItem[]) {
    for (const it of items) {
      if (!it.icon || AimControl.iconCache.has(it.icon)) continue;
      const img = new Image();
      img.src = it.icon;
      img.decode?.().catch(() => {});
      AimControl.iconCache.set(it.icon, img);
    }
  }

  private desktop(): boolean {
    try {
      const mm = window.matchMedia;
      if (typeof mm !== "function") return false; // нет данных — как тач
      return !mm("(pointer: coarse)").matches;
    } catch {
      return false;
    }
  }

  /**
   * terron 16.10 (владелец: «на десктопе в один ряд, вместе с чатом и всем
   * остальным»): на десктопе строка кнопок встаёт в нижний ряд МЕЖДУ лентой с
   * чатом и панелью войск — ничего не поднимаем, все три на одной линии.
   * Берём самый широкий свободный промежуток внизу (лента слева, панель войск
   * справа или по центру — на широких экранах она в середине). Меряем раз в
   * секунду: ширина ленты меняется, когда раскрывают чат. Нет места (узко) —
   * обычная строка снизу по центру, старый HUD уступает, как на телефоне.
   */
  private deskSlot: { left: number; width: number; bottom: number } | null =
    null;
  private deskMeasuredAt = 0;
  /**
   * ⚠️ terron 16.10 (владелец: «в начале загрузки кнопки налезают на чат,
   * потом норм»): пока панель войск не разложена, места не найти — ряд
   * рисовался по центру поверх ленты. Теперь до первого удачного замера ряд
   * спрятан; не нашли за DESK_WAIT_MS (узкое окно) — обычная строка.
   */
  private deskWaitUntil = 0;
  static readonly DESK_WAIT_MS = 2000;
  private deskPending(now: number): boolean {
    if (!this.positionalKeys() || this.deskSlot !== null) return false;
    if (this.deskWaitUntil === 0) this.deskWaitUntil = now + AimControl.DESK_WAIT_MS;
    return now < this.deskWaitUntil;
  }
  private measureDeskSlot(now: number) {
    if (!this.positionalKeys()) {
      this.deskSlot = null;
      return;
    }
    if (now - this.deskMeasuredAt < 1000 && this.deskSlot !== null) return;
    this.deskMeasuredAt = now;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const feed = document.querySelector("events-display")?.parentElement;
    const cp = document.querySelector("control-panel")?.parentElement;
    if (!cp) {
      this.deskSlot = null;
      return;
    }
    const c = cp.getBoundingClientRect();
    if (c.width <= 0) {
      this.deskSlot = null;
      return;
    }
    const f = feed?.getBoundingClientRect();
    const feedRight = f && f.width > 0 ? f.right : 0;
    const PAD = 10;
    const gaps = [
      { l: feedRight + PAD, r: c.left - PAD },
      { l: Math.max(feedRight, c.right) + PAD, r: W - PAD },
    ];
    const best = gaps.reduce((a, b) => (b.r - b.l > a.r - a.l ? b : a));
    const width = Math.min(720, Math.floor(best.r - best.l));
    if (width < 240) {
      this.deskSlot = null;
      return;
    }
    const left = Math.round(best.l + (best.r - best.l - width) / 2);
    // панель войск может быть ещё поднята прежним подъёмом (translateY) —
    // считаем низ без него, иначе первый замер ставил строку выше ряда
    const lift = this.lastPadH > 0 ? this.lastPadH : 0;
    const bottom = Math.max(6, Math.round(H - (c.bottom + lift)));
    const prev = this.deskSlot;
    if (
      prev === null ||
      prev.left !== left ||
      prev.width !== width ||
      prev.bottom !== bottom
    ) {
      this.deskSlot = { left, width, bottom };
      this.padSig = ""; // пересчитать подъём старого HUD
    }
  }

  /** Ряд «по порядку» (1…0) — у строчных схем на десктопе. */
  private positionalKeys(): boolean {
    const l = this.layout();
    return this.desktop() && (l === "thumb" || l === "strip");
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("pointermove", this.onMouseFollow);
    window.removeEventListener("keydown", this.onDigitKey, true);
    window.removeEventListener("mousemove", this.onForeignMouseMove, true);
    window.removeEventListener("pointerdown", this.onBottomSwipeStart, true);
    window.removeEventListener("pointermove", this.onBottomSwipeMove, true);
    window.removeEventListener("pointerup", this.onBottomSwipeEnd, true);
    window.removeEventListener("pointercancel", this.onBottomSwipeEnd, true);
    window.removeEventListener("keyup", this.onDigitKey, true);
    this.stopEdgePan();
  }

  private onDigitKey = (e: KeyboardEvent) => {
    if (!this.isConnected || !this.active || !this.positionalKeys()) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const m = /^Digit(\d)$/.exec(e.code);
    if (m === null) return;
    const t = e.target as HTMLElement | null;
    if (
      t &&
      (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)
    )
      return;
    // ⚠️ глушим и keydown, и keyup: иначе клавиша ещё и взводит гост
    // постройки обычным путём (InputHandler, бинды 1…0 десктопной панели)
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type !== "keydown" || e.repeat) return;
    const d = Number(m[1]);
    const item = this.stripItems[d === 0 ? 9 : d - 1];
    if (item === undefined) return;
    if (!item.enabled) return;
    if (item.unit !== undefined && !item.instant) {
      this.fireAt(item, this.cursor.x, this.cursor.y);
    } else {
      item.run();
    }
  };

  // ── отрисовка ──────────────────────────────────────────────────────
  /**
   * terron 15.10 вечер (владелец: «на десктопе кнопки бинды показывай»):
   * клавиша слота — из тех же настроек, что у десктопной панели. На таче не
   * рисуем (клавиатуры нет).
   */
  private hotkeyFor(item: PadItem): string {
    if (this.positionalKeys()) {
      const i = this.stripItems.indexOf(item);
      return i >= 0 && i < 10 ? String((i + 1) % 10) : "";
    }
    if (item.slot === undefined) return "";
    try {
      if (window.matchMedia?.("(pointer: coarse)").matches) return "";
    } catch {
      return "";
    }
    const def = BUILD_SLOTS.find((b) => b.type === item.slot);
    if (def === undefined) return "";
    const binds = this.userSettings?.parsedUserKeybinds?.() ?? {};
    const k = (binds as Record<string, { key?: string } | undefined>)[
      def.keybind
    ]?.key;
    return k ?? defaultHotkeyLabel(def);
  }

  private renderBtn(item: PadItem, extra = ""): TemplateResult {
    item.enabled = this.stableEnabled(item);
    const hk = this.hotkeyFor(item);
    return html`<button
      class="aimc-btn ${item.gold ? "aimc-gold" : ""} ${item.tone === "atk"
        ? "aimc-atk"
        : ""} ${item.enabled
        ? ""
        : "aimc-off"} ${extra}"
      title=${item.label}
      data-aim-id=${item.id}
      @pointerdown=${(e: PointerEvent) => this.press(e, item)}
      @pointermove=${(e: PointerEvent) => this.dragPlace(e, item)}
      @pointerup=${(e: PointerEvent) => this.release(e, item)}
      @pointercancel=${(e: PointerEvent) => this.disarm(e)}
      @contextmenu=${(e: Event) => e.preventDefault()}
    >
      <span style="position:relative;display:inline-flex">
        ${item.glyph !== undefined
          ? html`<span class="aimc-glyph">${item.glyph}</span>`
          : html`<img
              class="aimc-ic"
              src=${item.icon}
              alt=""
              decoding="sync"
              draggable="false"
            />`}
        ${item.unit === undefined
          ? null
          : cooldownOverlay(actionCooldown(this.game, item.unit))}
      </span>
      ${hk ? html`<span class="aimc-key">${hk}</span>` : ""}
      <span class="aimc-lbl">${item.label}</span>
      ${item.cost === null
        ? ""
        : html`<span class="aimc-cost">${renderNumber(item.cost)}</span>`}
    </button>`;
  }

  /** Г-панель: ряды во всю ширину, ульта золотой колонкой сбоку. */
  private renderG(set: { grid: PadItem[]; gold: PadItem[] }): TemplateResult {
    const half = Math.ceil(set.grid.length / 2);
    const rows =
      set.grid.length > 5
        ? [set.grid.slice(0, half), set.grid.slice(half)]
        : [set.grid, []];
    const cols = Math.max(rows[0].length, rows[1].length, 1);
    const legW = set.gold.length ? 62 : 0;
    return html`<div
      class="aimc-pad aimc-g"
      style="--aimc-cols:${cols};--aimc-legw:${legW}px;--aimc-rows:${rows[1]
        .length
        ? 2
        : 1}"
    >
      <div class="aimc-rows">
        <div class="aimc-row">${rows[0].map((i) => this.renderBtn(i))}</div>
        ${rows[1].length
          ? html`<div class="aimc-row">
              ${rows[1].map((i) => this.renderBtn(i))}
            </div>`
          : ""}
      </div>
      ${set.gold.length
        ? html`<div class="aimc-leg">
            ${set.gold.map((i) => this.renderBtn(i, "aimc-tall"))}
          </div>`
        : ""}
    </div>`;
  }

  /** Два фланга: стройка слева, атаки справа — всё видно всегда. */
  private renderFlanks(
    build: { grid: PadItem[]; gold: PadItem[] },
    attack: { grid: PadItem[]; gold: PadItem[] },
  ): TemplateResult {
    const left = [...build.grid, ...build.gold];
    // Правый фланг заполняется СНИЗУ ВВЕРХ (grid льёт колонками сверху вниз,
    // поэтому список переворачиваем): «Атака» обязана быть в нижнем правом
    // углу, под большим пальцем, а редкие ядерки — дальше от него.
    const right = [...attack.grid, ...attack.gold].reverse();
    return html`<div class="aimc-pad aimc-flanks">
      <div class="aimc-rows">
        <div class="aimc-row aimc-fixed" style="--aimc-cols:3">
          ${left.map((i) => this.renderBtn(i))}
        </div>
      </div>
      <div class="aimc-leg">${right.map((i) => this.renderBtn(i))}</div>
    </div>`;
  }

  /**
   * Веер: круглые кнопки дугами от нижнего угла — под радиус большого пальца.
   * Радиус подбирается так, чтобы кнопки не наезжали, а центр дуги смещён
   * внутрь экрана на полкнопки, иначе крайние срезает краем.
   */
  private renderFan(set: { grid: PadItem[]; gold: PadItem[] }): TemplateResult {
    const B = 56;
    const gap = B + 4;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const ox = W - B / 2 - 6;
    const oy = H - B / 2 - 10;
    const half = Math.ceil(set.grid.length / 2);
    const rings: PadItem[][] = [
      set.grid.slice(0, half),
      set.grid.slice(half),
      set.gold,
    ].filter((r) => r.length > 0);
    let R = B * 1.7;
    const placed: TemplateResult[] = [];
    for (const ring of rings) {
      const n = ring.length;
      let step = 0;
      if (n > 1) {
        const maxStep = (88 / (n - 1)) * (Math.PI / 180);
        R = Math.max(R, gap / (2 * Math.sin(maxStep / 2)));
        step = 2 * Math.asin(Math.min(0.95, gap / (2 * R)));
      }
      ring.forEach((item, i) => {
        const a = (136 * Math.PI) / 180 + (i - (n - 1) / 2) * step;
        const x = Math.max(
          4,
          Math.min(W - B - 4, ox + Math.cos(a) * R - B / 2),
        );
        const y = Math.max(
          4,
          Math.min(H - B - 6, oy - Math.sin(a) * R - B / 2),
        );
        placed.push(
          html`<div class="aimc-fan-cell" style="left:${x}px;top:${y}px">
            ${this.renderBtn(item, "aimc-round")}
          </div>`,
        );
      });
      R += B + 4;
    }
    return html`<div class="aimc-pad aimc-fan">${placed}</div>`;
  }

  /**
   * ⚠️ Панель садится ровно туда, где на телефоне живут ползунок войск
   * (control-panel) и лента событий. Кто-то должен уступить — уступает старый
   * HUD: большой палец достаёт до низа, а лента справочная. Поднимаем его на
   * фактическую высоту панели (меряем после отрисовки, потому что рядов бывает
   * один или два), стили — в terron-theme/ingame через класс body.aim-mode.
   */
  updated() {
    if (!this.active) return;
    // ⚠️ Меряем по САМОЙ ВЕРХНЕЙ кнопке, а не по контейнеру рядов: у веера
    // кнопки лежат абсолютно, а у «двух флангов» правая колонка выше левой
    // сетки. По контейнеру веер вообще не двигал старый HUD (поймано вживую).
    let top = Infinity;
    // чипы долей войск тоже часть панели (в «Полосе» они верхний ряд)
    // ⚠️ terron 15.10 вечер: ТОЛЬКО кнопки нижней панели. Кнопка «Меню» в
    // Г-панели/флангах/веере стоит у ВЕРХНЕГО края — с ней высота выходила во
    // весь экран, и ползунок войск с лентой улетали за верх («половины
    // интерфейса нет», «кнопка пуляет полосу вверх»).
    const btns = this.querySelectorAll(".aimc-pad .aimc-btn");
    // ⚠️ ПЕРФ (15.10 вечер, «подлагивает»): getBoundingClientRect каждой кнопки
    // на КАЖДОЙ перерисовке (10/с) = принудительный пересчёт раскладки всей
    // страницы. Высота панели меняется только со сменой схемы, числа кнопок
    // или размера окна — мерим только тогда.
    const sig = `${this.layout()}|${btns.length}|${window.innerWidth}x${window.innerHeight}|${this.deskSlot ? "desk" : ""}|${this.padHidden() ? "hid" : ""}|${this.deskPending(Date.now()) ? "wait" : ""}`;
    if (sig === this.padSig) return;
    this.padSig = sig;
    if (
      this.deskSlot !== null ||
      this.padHidden() ||
      this.deskPending(Date.now())
    ) {
      // десктоп: строка стоит в одном ряду с лентой и панелью — не поднимаем;
      // телефон с убранным рядом: внизу только язычок — HUD на место
      if (this.lastPadH !== 0) {
        this.lastPadH = 0;
        document.documentElement.style.setProperty("--aim-pad-h", "0px");
      }
      return;
    }
    btns.forEach((b) => {
      top = Math.min(top, (b as HTMLElement).getBoundingClientRect().top);
    });
    // у ряда с зонами нажатия верх кнопки — уже невидимая рамка 5 px: зазор
    // до панели войск 6 px даёт ровно те же 11 px, что по бокам и снизу
    const hitRow = this.querySelector(".aimc-strip.aimc-hit") !== null;
    const h =
      btns.length > 0 && top < Infinity
        ? Math.max(0, Math.round(window.innerHeight - top) + (hitRow ? 6 : 10))
        : 0;
    // Только на смену: отрисовка идёт каждый тик (10/с), а лишний
    // setProperty дёргает пересчёт стилей всему документу.
    if (h === this.lastPadH) return;
    this.lastPadH = h;
    document.documentElement.style.setProperty("--aim-pad-h", h + "px");
  }

  private padSig = "";

  private releaseSpace() {
    this.lastPadH = -1;
    this.padSig = "";
    document.body.classList.remove("aim-mode");
    document.documentElement.style.removeProperty("--aim-pad-h");
  }

  render() {
    if (!this.active) return html``;
    const layout = this.layout();
    const own = this.contextKind() === "own";
    const ctx = this.contextLabel();
    const build = this.buildItems();
    const attack = this.attackItems();
    const set = own ? build : attack;

    const ctxKind = this.aimCtx();
    return html`
      ${AIM_STYLE}
      ${this.placing?.dragged
        ? html`<div
            class="aimc-cancel ${this.cancelArmed ? "aimc-cancel-on" : ""}"
            style="height:${AimControl.CANCEL_H}px"
          >
            ✕ ${L("Отмена", "Cancel")}
          </div>`
        : ""}
      <div
        class="aimc-cross aimc-${this.contextKind()} aimc-c-${ctxKind}"
        style="left:${this.cursor.x}px;top:${this.cursor.y}px;${this.placing
          ?.dragged || this.desktop()
          ? "display:none"
          : ""}"
        @pointerdown=${(e: PointerEvent) => this.dragStart(e)}
        @wheel=${(e: WheelEvent) => this.passToMap(e)}
        @contextmenu=${(e: MouseEvent) => this.passToMap(e)}
        @pointermove=${(e: PointerEvent) => this.dragMove(e)}
        @pointerup=${(e: PointerEvent) => this.dragEnd(e)}
        @pointercancel=${(e: PointerEvent) => this.dragEnd(e)}
      >
        <svg viewBox="0 0 96 96" aria-hidden="true">
          <circle class="aimc-halo" cx="48" cy="48" r="17"></circle>
          <circle class="aimc-ring" cx="48" cy="48" r="17"></circle>
          <circle class="aimc-ring" cx="48" cy="48" r="2.5"></circle>
          ${this.dragging !== null &&
          !this.dragging.unlocked &&
          !this.dragging.moved
            ? // ⚠️ svg`…`, а НЕ html`…`: фрагмент внутри <svg> из html-шаблона
              // создаётся в HTML-пространстве имён и НЕ рисуется (поэтому
              // кольца удержания не было видно вовсе).
              svg`<circle class="aimc-prog-bg" cx="48" cy="48" r="30"></circle
                ><circle
                  class="aimc-prog"
                  cx="48"
                  cy="48"
                  r="30"
                  transform="rotate(-90 48 48)"
                ></circle>`
            : ""}
          <path
            class="aimc-halo"
            d="M48 20V31M48 65V76M20 48H31M65 48H76"
          ></path>
          <path
            class="aimc-tick"
            d="M48 20V31M48 65V76M20 48H31M65 48H76"
          ></path>
        </svg>
      </div>
      ${aimCtxLabelOn()
        ? html`<div
            class="aimc-ctx"
            style="left:${Math.min(
              Math.max(this.cursor.x, 90),
              window.innerWidth - 90,
            )}px;top:${this.cursor.y + 54}px"
          >
            ${ctx.title}<s>${ctx.sub}</s>
          </div>`
        : ""}
      ${layout === "thumb" || layout === "strip"
        ? // terron 15.10 вечер (владелец: «не надо большую кнопку в углу,
          // просто все кнопки в строку»): «Под пальцем» = та же строка.
          this.padHidden()
          ? ""
          : this.renderStrip()
        : layout === "flanks"
          ? this.renderFlanks(build, attack)
          : layout === "fan"
            ? this.renderFan(set)
            : this.renderG(set)}
      ${this.ultChooserOpen ? this.renderUltChooser() : ""}
      ${layout === "g" || layout === "flanks" || layout === "fan"
        ? html`<div class="aimc-menu-corner">
            ${this.renderBtn(this.menuItem(), "aimc-small")}
          </div>`
        : ""}
    `;
  }
}

/** Светлый DOM — поэтому все классы с префиксом aimc-. */
const AIM_STYLE = html`<style>
  /* terron 15.10 (репорт Smart, Android): удержание кнопки = долгий тап по
     <img>, и браузер открывал своё меню «Скачать изображение». Меню и
     выделение на панели запрещены, картинки касаний не ловят. */
  aim-control,
  aim-control * {
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
  }
  aim-control img {
    pointer-events: none;
    -webkit-user-drag: none;
  }
  /* Старый нижний HUD уступает место панели (см. updated()). */
  /* ⚠️ Поднимаем ОБЁРТКУ панели войск (у неё фон с размытием), а не сам
     control-panel: иначе пустая размытая полоса оставалась внизу поверх кнопок. */
  body.aim-mode div:has(> control-panel),
  body.aim-mode attacks-display,
  body.aim-mode events-display {
    /* ⚠️ display обязателен: custom element по умолчанию inline, а к
       НЕзамещаемым инлайновым элементам transform не применяется вовсе —
       проверено вживую на dev, сдвигалась только лента. */
    display: block;
    transform: translateY(calc(-1 * var(--aim-pad-h, 0px)));
  }
  /* terron 16.10: нижняя полоса (золото, войска, доля атаки) — источник
     свайпа вверх-вниз, прячущего ряд кнопок. Без этого браузер забирал
     вертикальный жест себе (pointercancel), и свайп не доходил до игры. */
  body.aim-mode div:has(> control-panel) {
    touch-action: none;
  }
  aim-control .aimc-cancel {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding-top: env(safe-area-inset-top);
    font: 700 15px/1 sans-serif;
    letter-spacing: 0.04em;
    color: rgba(255, 235, 230, 0.75);
    background: linear-gradient(rgba(120, 24, 18, 0.55), rgba(120, 24, 18, 0));
    pointer-events: none;
    z-index: 5;
  }
  aim-control .aimc-cancel.aimc-cancel-on {
    color: #fff;
    background: linear-gradient(rgba(200, 40, 30, 0.9), rgba(200, 40, 30, 0.2));
  }
  aim-control .aimc-cross {
    position: absolute;
    width: 96px;
    height: 96px;
    margin: -48px 0 0 -48px;
    /* мушку таскают пальцем/мышью; круг — область захвата */
    pointer-events: auto;
    border-radius: 50%;
    touch-action: none;
    cursor: grab;
    -webkit-touch-callout: none;
    user-select: none;
  }
  /* terron 15.10 ночь (владелец: «не ломать скролл и бинды, включая правую
     кнопку, поверх прицела»): с мышью мушка и так ездит за курсором, то есть
     ВСЕГДА под ним — и съедала колесо, ПКМ и клики карты. Для мыши мушка
     прозрачна для событий: всё уходит в карту как без неё. */
  @media (hover: hover) and (pointer: fine) {
    aim-control .aimc-cross {
      pointer-events: none;
    }
  }
  /* terron 15.10 вечер: удержание кнопки — кольцо мушки заполняется по
     часовой за UNLOCK_MS; заполнилось — можно вести (длина окружности r=17
     ≈ 106.8). Элемент появляется на нажатии — анимация стартует с нуля. */
  aim-control .aimc-prog-bg {
    fill: rgba(0, 0, 0, 0.18);
    stroke: rgba(0, 0, 0, 0.45);
    stroke-width: 6;
  }
  /* r = 30 → длина окружности ≈ 188.5 */
  aim-control .aimc-prog {
    fill: none;
    stroke: #f2d27a;
    stroke-width: 5;
    stroke-linecap: round;
    stroke-dasharray: 188.5;
    stroke-dashoffset: 188.5;
    animation: aimcProg 1s linear forwards;
    filter: drop-shadow(0 0 3px rgba(242, 210, 122, 0.8));
  }
  @keyframes aimcProg {
    to {
      stroke-dashoffset: 0;
    }
  }
  aim-control .aimc-cross.aimc-cross-on {
    cursor: grabbing;
    background: radial-gradient(
      circle,
      rgba(242, 210, 122, 0.28),
      rgba(242, 210, 122, 0) 70%
    );
  }
  aim-control .aimc-cross svg {
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  aim-control .aimc-ring {
    fill: none;
    stroke: #fff;
    stroke-opacity: 0.85;
    stroke-width: 1.5;
  }
  aim-control .aimc-tick {
    stroke: #fff;
    stroke-opacity: 0.9;
    stroke-width: 2;
  }
  aim-control .aimc-halo {
    fill: none;
    stroke: #000;
    stroke-opacity: 0.45;
    stroke-width: 4;
  }
  aim-control .aimc-own .aimc-ring,
  aim-control .aimc-own .aimc-tick {
    stroke: #7de0ab;
  }
  aim-control .aimc-foe .aimc-ring,
  aim-control .aimc-foe .aimc-tick {
    stroke: #ff8f86;
  }
  aim-control .aimc-ally .aimc-ring,
  aim-control .aimc-ally .aimc-tick {
    stroke: #67e8f9;
  }
  aim-control .aimc-water .aimc-ring,
  aim-control .aimc-water .aimc-tick {
    stroke: #8ec6f2;
  }
  /* terron 15.10: цвет прицела по владельцу клетки — во всех схемах. */
  aim-control .aimc-c-own .aimc-ring,
  aim-control .aimc-c-own .aimc-tick,
  aim-control .aimc-c-own_shore .aimc-ring,
  aim-control .aimc-c-own_shore .aimc-tick {
    stroke: #7de0ab;
  }
  aim-control .aimc-c-ally .aimc-ring,
  aim-control .aimc-c-ally .aimc-tick {
    stroke: #67e8f9;
  }
  aim-control .aimc-c-tribe .aimc-ring,
  aim-control .aimc-c-tribe .aimc-tick {
    stroke: #c9a36b;
  }
  aim-control .aimc-c-nation .aimc-ring,
  aim-control .aimc-c-nation .aimc-tick {
    stroke: #ffb15c;
  }
  aim-control .aimc-c-human .aimc-ring,
  aim-control .aimc-c-human .aimc-tick {
    stroke: #ff6b6b;
  }
  aim-control .aimc-c-neutral .aimc-ring,
  aim-control .aimc-c-neutral .aimc-tick {
    stroke: #e8e3d0;
  }
  aim-control .aimc-c-water .aimc-ring,
  aim-control .aimc-c-water .aimc-tick {
    stroke: #8ec6f2;
  }
  /* Панель постройки заменена прицельной: на десктопе обе сразу не помещались
     и налезали друг на друга. Выбор ульты — через «Меню» у прицела (радиал). */
  body.aim-mode unit-display {
    display: none !important;
  }
  aim-control .aimc-glyph {
    font:
      600 20px/1 Oswald,
      sans-serif;
    color: #ece7d5;
  }
  aim-control .aimc-btn.aimc-small {
    width: 44px;
    height: 44px;
  }
  aim-control .aimc-menu-corner {
    position: absolute;
    right: 6px;
    top: calc(56px + env(safe-area-inset-top));
    pointer-events: auto;
  }
  /* табло выбора ульты — на месте ленты/чата, над строкой кнопок */
  aim-control .aimc-ultpanel {
    position: absolute;
    left: 6px;
    right: 6px;
    bottom: calc(var(--aim-pad-h, 80px) + 4px);
    max-width: 520px;
    margin: 0 auto;
    max-height: 62vh;
    overflow-y: auto;
    padding: 8px;
    background: rgba(12, 14, 10, 0.96);
    border: 1px solid #d9a441;
    pointer-events: auto;
    z-index: 5;
  }
  aim-control .aimc-uc-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    color: #f2d27a;
    font:
      600 12px/1 Oswald,
      sans-serif;
    margin-bottom: 6px;
  }
  aim-control .aimc-uc-x {
    background: none;
    border: 1px solid #3c4630;
    color: #ece7d5;
    width: 32px;
    height: 28px;
    cursor: pointer;
  }
  aim-control .aimc-uc-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 5px;
  }
  aim-control .aimc-uc-grid.aimc-uc-all {
    grid-template-columns: repeat(4, 1fr);
  }
  aim-control .aimc-uc {
    position: relative;
    min-height: 72px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    background: rgba(20, 24, 16, 0.9);
    border: 1px solid #3c4630;
    color: #ece7d5;
    padding: 4px 2px;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-touch-callout: none;
    user-select: none;
  }
  aim-control .aimc-uc img {
    width: 26px;
    height: 26px;
    pointer-events: none;
  }
  aim-control .aimc-uc i {
    position: absolute;
    top: 1px;
    left: 3px;
    font: 500 8px/1 monospace;
    color: #6f7663;
    font-style: normal;
  }
  aim-control .aimc-uc-name {
    font:
      500 9px/1.15 Oswald,
      sans-serif;
    text-align: center;
  }
  aim-control .aimc-uc-cost {
    font: 500 9px/1 monospace;
    color: #d9a441;
  }
  aim-control .aimc-uc-empty {
    background: rgba(0, 0, 0, 0.25);
  }
  aim-control .aimc-uc-locked {
    opacity: 0.55;
  }
  aim-control .aimc-uc-on {
    border-color: #d9a441;
    border-width: 2px;
  }
  aim-control .aimc-uc-refresh {
    margin-top: 6px;
    width: 100%;
    padding: 7px;
    font:
      600 11px/1 Oswald,
      sans-serif;
    color: #f2d27a;
    background: rgba(30, 36, 24, 0.9);
    border: 1px solid #b98a2f;
    cursor: pointer;
  }
  aim-control .aimc-uc-refresh-off {
    color: #8a8f7c;
    border-color: #3c4630;
  }
  aim-control .aimc-uc-foot {
    margin-top: 5px;
    text-align: center;
    color: #8a8f7c;
    font: 500 9px/1.3 sans-serif;
  }
  aim-control .aimc-btn.aimc-armed {
    border-color: #d9a441;
    background: rgba(217, 164, 65, 0.3);
  }
  aim-control .aimc-strip {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    gap: 6px;
    padding-bottom: calc(6px + env(safe-area-inset-bottom));
  }
  aim-control .aimc-strip-row {
    display: flex;
    flex-wrap: nowrap;
    gap: var(--aimc-gap, 6px);
    /* во всю ширину (на десктопе — до 720 px), слоты делят её поровну */
    width: min(calc(100% - 12px), 720px);
  }
  /* узкие кнопки: подпись прячем, иконка мельче; совсем узкие — и без цены */
  aim-control .aimc-strip.aimc-narrow .aimc-lbl {
    display: none;
  }
  aim-control .aimc-strip.aimc-narrow .aimc-ic {
    width: 20px;
    height: 20px;
  }
  aim-control .aimc-strip.aimc-tiny .aimc-cost {
    display: none;
  }
  aim-control .aimc-strip.aimc-desk .aimc-strip-row {
    width: 100%;
  }
  aim-control .aimc-strip-row .aimc-btn,
  aim-control .aimc-strip-row .aimc-slot-empty {
    flex: 1 1 0;
    min-width: 0;
  }
  /* пустой слот — едва видная рамка: ряд читается целым, кнопки не прыгают */
  aim-control .aimc-strip-row .aimc-slot-empty {
    height: 56px;
    border: 1px dashed rgba(255, 255, 255, 0.07);
  }
  /* боевые действия — слегка тёплый тон (мирная стройка — нейтральное стекло) */
  aim-control .aimc-btn.aimc-atk {
    background: rgba(48, 22, 18, 0.62);
    border-color: rgba(214, 112, 86, 0.22);
  }
  aim-control .aimc-ctx {
    position: absolute;
    transform: translate(-50%, 0);
    white-space: nowrap;
    background: rgba(20, 24, 16, 0.9);
    border: 1px solid #3c4630;
    color: #ece7d5;
    padding: 3px 8px;
    font:
      500 11px/1.2 Oswald,
      sans-serif;
    text-align: center;
  }
  aim-control .aimc-ctx s {
    display: block;
    text-decoration: none;
    font: 500 10px/1.3 monospace;
    color: #9aa088;
  }
  aim-control .aimc-pad {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  aim-control .aimc-rows,
  aim-control .aimc-leg {
    position: absolute;
    display: flex;
    gap: 6px;
    bottom: calc(6px + env(safe-area-inset-bottom));
  }
  aim-control .aimc-rows {
    flex-direction: column;
    left: 6px;
  }
  aim-control .aimc-g .aimc-rows {
    right: calc(6px + var(--aimc-legw, 0px));
  }
  aim-control .aimc-leg {
    right: 6px;
  }
  /* На широком экране сетка упирается в потолок ширины, и нога, прижатая к
     правому краю, оказывалась в другом конце экрана. Ставим её сразу за
     сеткой; на телефоне min() возвращает прежний правый край. */
  aim-control .aimc-g .aimc-leg {
    left: min(calc(12px + var(--aimc-cols, 4) * 92px), calc(100% - 62px));
    right: auto;
    flex-direction: column-reverse;
    align-items: stretch;
  }
  aim-control .aimc-row {
    display: grid;
    grid-template-columns: repeat(var(--aimc-cols, 4), 1fr);
    gap: 6px;
    grid-auto-rows: 56px;
    /* На телефоне ячейки тянутся во всю ширину (так легче попадать), а на
       широком экране растягиваться некуда — упираем в разумный потолок, иначе
       кнопка «Город» становится в пол-экрана. */
    max-width: calc(var(--aimc-cols, 4) * 92px);
  }
  /* фланги: ячейки своей ширины (не тянутся на весь экран) и сетка в 3 колонки */
  aim-control .aimc-row.aimc-fixed {
    grid-template-columns: repeat(var(--aimc-cols, 3), 56px);
    grid-auto-rows: 56px;
  }
  /* правый фланг: максимум 4 кнопки в столбец, дальше — второй столбец левее.
     Одной колонкой из 7 кнопок он накрывал ленту событий (проверено вживую). */
  aim-control .aimc-flanks .aimc-leg {
    display: grid;
    grid-template-rows: repeat(4, 56px);
    grid-auto-flow: column;
    gap: 6px;
  }
  aim-control .aimc-btn {
    position: relative;
    height: 56px;
    min-width: 0;
    /* terron 15.10 вечер (владелец: «не нужны столь контрастные фоны»):
       все кнопки — одно спокойное стекло; недоступность гасит только
       содержимое, а не фон (раньше серые светлели до карты под ними). */
    background: rgba(22, 26, 20, 0.62);
    -webkit-backdrop-filter: blur(6px);
    backdrop-filter: blur(6px);
    border: 1px solid rgba(255, 255, 255, 0.1);
    color: #ece7d5;
    padding: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    pointer-events: auto;
    cursor: pointer;
    touch-action: none;
    /* terron 15.10 (репорт Smart): долгое нажатие открывало системное меню
       картинки («Скачать изображение…») поверх игры. */
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
  }
  aim-control .aimc-btn img,
  aim-control .aimc-btn span {
    pointer-events: none;
    -webkit-user-drag: none;
  }
  aim-control .aimc-leg .aimc-btn {
    width: 56px;
  }
  aim-control .aimc-btn.aimc-tall {
    height: calc(var(--aimc-rows, 1) * 56px + (var(--aimc-rows, 1) - 1) * 6px);
  }
  aim-control .aimc-fan-cell {
    position: absolute;
    width: 56px;
    height: 56px;
  }
  aim-control .aimc-btn.aimc-round {
    width: 56px;
    border-radius: 50%;
  }
  aim-control .aimc-btn.aimc-round .aimc-cost {
    position: static;
    font-size: 8px;
    line-height: 1;
  }
  aim-control .aimc-btn.aimc-round .aimc-ic {
    width: 21px;
    height: 21px;
  }
  aim-control .aimc-ic {
    width: 26px;
    height: 26px;
  }
  aim-control .aimc-lbl {
    font:
      500 8px/1 Oswald,
      sans-serif;
    color: #9aa088;
    max-width: 94%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  aim-control .aimc-cost {
    position: absolute;
    right: 2px;
    bottom: 1px;
    font: 500 8px/1 monospace;
    color: #d9a441;
  }
  aim-control .aimc-gold {
    border-color: #d9a441;
    border-width: 2px;
  }
  aim-control .aimc-off .aimc-ic,
  aim-control .aimc-off .aimc-glyph,
  aim-control .aimc-off .aimc-lbl,
  aim-control .aimc-off .aimc-cost {
    opacity: 0.35;
    filter: grayscale(1);
  }
  aim-control .aimc-key {
    position: absolute;
    top: 2px;
    left: 3px;
    font: 600 9px/1 monospace;
    color: rgba(236, 231, 213, 0.55);
    pointer-events: none;
  }
  /* телефон: зона нажатия больше видимой кнопки (см. renderStrip) */
  aim-control .aimc-strip.aimc-hit .aimc-strip-row .aimc-btn,
  aim-control .aimc-strip.aimc-hit .aimc-strip-row .aimc-slot-empty {
    /* невидимая часть зоны — поровну со всех сторон (владелец 16.10:
       «отступы сверху-снизу не симметричны тому, что слева-справа») */
    height: 66px;
    border-style: solid;
    border-color: transparent;
    border-width: 5px;
    background-clip: padding-box;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12);
  }
  aim-control .aimc-strip.aimc-hit .aimc-strip-row .aimc-slot-empty {
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.06);
  }
  aim-control .aimc-strip.aimc-hit .aimc-btn.aimc-atk {
    box-shadow: inset 0 0 0 1px rgba(214, 112, 86, 0.3);
  }
  aim-control .aimc-strip.aimc-hit .aimc-btn.aimc-gold {
    box-shadow: inset 0 0 0 2px #d9a441;
  }
  aim-control .aimc-strip.aimc-hit .aimc-btn.aimc-armed {
    box-shadow: inset 0 0 0 1px #d9a441;
  }
  aim-control .aimc-nope {
    animation: aimcShake 0.25s;
  }
  @keyframes aimcShake {
    25% {
      transform: translateX(-3px);
    }
    75% {
      transform: translateX(3px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    aim-control .aimc-nope {
      animation: none;
    }
  }
</style>`;
