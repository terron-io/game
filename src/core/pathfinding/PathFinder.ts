import { Game, Player } from "../game/Game";
import { GameMap, TileRef } from "../game/GameMap";
import { TrainStation } from "../game/TrainStation";
import { AStarRail } from "./algorithms/AStar.Rail";
import { AStarWater } from "./algorithms/AStar.Water";
import { AirPathFinder } from "./PathFinder.Air";
import {
  ParabolaOptions,
  ParabolaUniversalPathFinder,
} from "./PathFinder.Parabola";
import { StationPathFinder } from "./PathFinder.Station";
import { PathFinderBuilder } from "./PathFinderBuilder";
import { PathFinderStepper, StepperConfig } from "./PathFinderStepper";
import { ComponentCheckTransformer } from "./transformers/ComponentCheckTransformer";
import { MiniMapTransformer } from "./transformers/MiniMapTransformer";
import { ShoreCoercingTransformer } from "./transformers/ShoreCoercingTransformer";
import { SmoothingWaterTransformer } from "./transformers/SmoothingWaterTransformer";
import {
  PathFinder,
  PathResult,
  PathStatus,
  SteppingPathFinder,
} from "./types";

/**
 * Pathfinders that work with GameMap - usable in both simulation and UI layers
 */
export class UniversalPathFinding {
  static Parabola(
    gameMap: GameMap,
    options?: ParabolaOptions,
  ): ParabolaUniversalPathFinder {
    return new ParabolaUniversalPathFinder(gameMap, options);
  }
}

// Shared water-pathfinder chain cache. The transformer chain wraps the
// already-shared AStarWaterHierarchical (owned by WaterManager) and holds the
// only large per-ship allocation we had — SmoothingWaterTransformer's bounded
// A* scratch. Sharing the chain across all callers cuts ~500 KB per ship.
// Single-threaded worker + stamp-based scratch invalidation makes sharing safe.
const _waterChainCache = new WeakMap<
  Game,
  { version: number; chain: PathFinder<TileRef> }
>();

function buildWaterChain(game: Game): PathFinder<TileRef> {
  const hpa = game.miniWaterHPA();
  const graph = game.miniWaterGraph();
  const miniMap = game.miniMap();

  if (!hpa || !graph || graph.nodeCount < 100) {
    const simple = new AStarWater(miniMap);
    return PathFinderBuilder.create(simple)
      .wrap((pf) => new ShoreCoercingTransformer(pf, miniMap))
      .wrap((pf) => new MiniMapTransformer(pf, game.map(), miniMap))
      .build();
  }

  const componentCheckFn = (t: TileRef) => graph.getComponentId(t);
  return PathFinderBuilder.create(hpa)
    .wrap((pf) => new ComponentCheckTransformer(pf, componentCheckFn))
    .wrap((pf) => new SmoothingWaterTransformer(pf, miniMap))
    .wrap((pf) => new ShoreCoercingTransformer(pf, miniMap))
    .wrap((pf) => new MiniMapTransformer(pf, game.map(), miniMap))
    .build();
}

function sharedWaterChain(game: Game): PathFinder<TileRef> {
  const version = game.waterGraphVersion();
  const cached = _waterChainCache.get(game);
  if (cached && cached.version === version) {
    return cached.chain;
  }
  const chain = buildWaterChain(game);
  _waterChainCache.set(game, { version, chain });
  return chain;
}

/**
 * terron 15.10 ПЕРФ: кэш маршрутов «тайл → тайл» поверх общей водной цепочки.
 * Торговые лодки ходят между одними и теми же портами, и каждый рейс заново
 * гнал A* по воде + сглаживание (профиль боевого реплея New World: ~3 % всего
 * времени симуляции). Цепочка одна на версию водного графа, поэтому при той же
 * версии маршрут A → B всегда один и тот же — кэш его не меняет (хэши реплея
 * сверены). Только для торговых лодок: у охотников цель движется, ключи не
 * повторяются. Кэш держит СВОЮ копию и отдаёт копии — потребители путь
 * правят (TradeShipExecution делает unshift).
 */
const ROUTE_CACHE_MAX = 4096;

class RouteCacheFinder implements PathFinder<TileRef> {
  private readonly routes = new Map<number, TileRef[] | null>();
  constructor(
    private readonly inner: PathFinder<TileRef>,
    private readonly mapSize: number,
  ) {}

  findPath(from: TileRef | TileRef[], to: TileRef): TileRef[] | null {
    if (typeof from !== "number") return this.inner.findPath(from, to);
    const key = from * this.mapSize + to;
    const hit = this.routes.get(key);
    if (hit !== undefined) return hit === null ? null : hit.slice();
    const res = this.inner.findPath(from, to);
    if (this.routes.size >= ROUTE_CACHE_MAX) this.routes.clear();
    this.routes.set(key, res === null ? null : res.slice());
    return res;
  }
}

const _routeChainCache = new WeakMap<
  Game,
  { version: number; chain: PathFinder<TileRef> }
>();

function sharedRouteChain(game: Game): PathFinder<TileRef> {
  const version = game.waterGraphVersion();
  const cached = _routeChainCache.get(game);
  if (cached && cached.version === version) return cached.chain;
  const chain = new RouteCacheFinder(
    sharedWaterChain(game),
    game.width() * game.height(),
  );
  _routeChainCache.set(game, { version, chain });
  return chain;
}

// terron: ПИРАТСТВО — «Блокада»: для кораблей, которым зона блокады ЗАКРЫТА,
// путь считается по КОПИИ мини-карты, где тайлы флага помечены сушей. Кэш по
// ключу «версия воды:версия блокад:набор закрытых тайлов» — зоны меняются редко
// (появление / смерть лодки), а цепочка строится простым A* без HPA (HPA
// предсчитан под настоящую карту). Свои/союзные владельцу зоны лодки идут по
// обычной цепочке (закрытых тайлов для них нет).
// Несколько владельцев зон с разными союзами = разные наборы закрытых тайлов;
// однослотовый кэш молотил бы копию мини-карты на каждый новый корабль.
const BLOCKED_CHAIN_CACHE_MAX = 8;
const _blockedChainCache = new WeakMap<
  Game,
  Map<string, PathFinder<TileRef>>
>();

/**
 * ⚠️ terron 23.08 — БЛОКАДА БОЛЬШЕ НЕ ТРОГАЕТ ПОИСК ПУТИ (решение владельца:
 * «убрать эффект… чтобы не влияло, просто топить лодки — и всё»).
 *
 * Здесь была ТЕНЕВАЯ КАРТА: зона превращалась в «сушу», и вокруг неё строились
 * объезды. Красиво, но цена запредельная: копия мини-карты и полная пересборка
 * A*-цепочки СВОЯ У КАЖДОГО игрока, к которому зона применяется, плюс сброс
 * кэша пути у КАЖДОЙ лодки на карте при любом изменении зоны. Флотилия
 * подходит по одной лодке, зон бывает несколько — симуляция вставала колом
 * («сим 2.0/10», «всё зависло»), и лечению троттлингом это поддавалось плохо.
 *
 * Теперь зона — не препятствие, а ОПАСНОСТЬ: пути её не замечают, а чужие
 * корабли, оказавшиеся внутри, топит сама блокада (BlockadeExecution).
 * Стоимость для симуляции — ноль.
 */

/**
 * Pathfinders that require Game - simulation layer only
 */
export class PathFinding {
  static Water(game: Game): SteppingPathFinder<TileRef> {
    return new PathFinderStepper(
      sharedWaterChain(game),
      tileStepperConfig(game),
    );
  }

  static WaterSimple(game: Game): SteppingPathFinder<TileRef> {
    // Kept for backwards compatibility; shared chain auto-selects simple vs
    // hierarchical based on graph availability.
    return PathFinding.Water(game);
  }

  static Rail(game: Game): SteppingPathFinder<TileRef> {
    const miniMap = game.miniMap();
    const pf = new AStarRail(miniMap);

    return PathFinderBuilder.create(pf)
      .wrap((pf) => new MiniMapTransformer(pf, game.map(), miniMap))
      .buildWithStepper(tileStepperConfig(game));
  }

  static Stations(game: Game): SteppingPathFinder<TrainStation> {
    const pf = new StationPathFinder(game);

    return PathFinderBuilder.create(pf).buildWithStepper({
      equals: (a, b) => a.id === b.id,
      distance: (a, b) => game.manhattanDist(a.tile(), b.tile()),
    });
  }

  static Air(game: Game): SteppingPathFinder<TileRef> {
    const pf = new AirPathFinder(game);

    return PathFinderBuilder.create(pf).buildWithStepper({
      equals: (a, b) => a === b,
    });
  }
}

/**
 * Water pathfinder that auto-rebuilds when the water graph changes.
 * Wraps a per-ship stepper around the shared water chain on Game; tracks
 * waterGraphVersion to stagger when each ship invalidates its cached path.
 */
export class WaterPathFinder implements SteppingPathFinder<TileRef> {
  private stepper: PathFinderStepper<TileRef>;
  private _waterGraphVersion: number;
  private _rebuilt = false;

  // Stagger support: spread pathfinder rebuilds over multiple ticks so all
  // ships don't re-run A* simultaneously after a water-nuke.
  private _staggerCountdown: number;
  private _pendingVersion: number = -1;

  /**
   * @param stagger - How many ticks to wait before rebuilding when the water
   *   graph changes.  0 = immediate (default).  Pass a value spread across
   *   [0, STAGGER_SPREAD) to distribute rebuilds over time.
   */
  constructor(
    private game: Game,
    private _stagger: number = 0,
    // terron 23.08: владелец кораблю больше не нужен для путей (блокада не
    // меняет проходимость). Параметр оставлен: он есть у всех вызовов, а
    // выкидывать его = трогать десяток экзекуций ради нуля пользы.
    private _owner: Player | null = null,
    // terron 15.10: кэш маршрутов (см. RouteCacheFinder) — торговым лодкам.
    private _cacheRoutes = false,
  ) {
    this.stepper = new PathFinderStepper(
      this.chain(),
      tileStepperConfig(game),
    );
    this._waterGraphVersion = game.waterGraphVersion();
    this._staggerCountdown = 0;
  }

  /** Spread to use when auto-staggering ship pathfinders */
  static readonly STAGGER_SPREAD = 50;

  /** True if the pathfinder was rebuilt since the last call to `rebuilt`. Resets on read. */
  get rebuilt(): boolean {
    this.ensureFresh();
    const v = this._rebuilt;
    this._rebuilt = false;
    return v;
  }

  private ensureFresh(): void {
    const v = this.game.waterGraphVersion();
    if (v === this._waterGraphVersion) return;

    // New graph version detected — start or continue the stagger countdown.
    if (this._pendingVersion !== v) {
      this._pendingVersion = v;
      this._staggerCountdown = this._stagger;
    }

    if (this._staggerCountdown > 0) {
      this._staggerCountdown--;
      return; // Keep using old stepper (and its cached path) for now
    }

    // Countdown complete — swap to a fresh stepper around the (now-current)
    // shared chain. Dropping the old stepper invalidates the cached path,
    // which forces an A* re-run on the next call against the new graph.
    this._waterGraphVersion = v;
    this.stepper = new PathFinderStepper(
      this.chain(),
      tileStepperConfig(this.game),
    );
    this._rebuilt = true;
  }

  private chain(): PathFinder<TileRef> {
    return this._cacheRoutes
      ? sharedRouteChain(this.game)
      : sharedWaterChain(this.game);
  }

  next(from: TileRef, to: TileRef, dist?: number): PathResult<TileRef> {
    this.ensureFresh();
    return this.stepper.next(from, to, dist);
  }

  findPath(from: TileRef | TileRef[], to: TileRef): TileRef[] | null {
    this.ensureFresh();
    return this.stepper.findPath(from, to);
  }

  /** terron 04.09 ПЕРФ: см. PathFinderStepper.remainingPath. Свежесть не
   *  дёргаем: зовётся сразу после next(), который её уже проверил, а
   *  пересборка здесь обнулила бы кэш и вернула null без пользы. */
  remainingPath(from: TileRef, to: TileRef): TileRef[] | null {
    return this.stepper.remainingPath(from, to);
  }

  invalidate(): void {
    this.stepper.invalidate();
  }
}

function tileStepperConfig(game: Game): StepperConfig<TileRef> {
  return {
    equals: (a, b) => a === b,
    distance: (a, b) => game.manhattanDist(a, b),
    preCheck: (from, to) =>
      typeof from !== "number" ||
      typeof to !== "number" ||
      !game.isValidRef(from) ||
      !game.isValidRef(to)
        ? { status: PathStatus.NOT_FOUND }
        : null,
  };
}
