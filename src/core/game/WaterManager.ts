import {
  AbstractGraph,
  AbstractGraphBuilder,
} from "../pathfinding/algorithms/AbstractGraph";
import { AStarWaterHierarchical } from "../pathfinding/algorithms/AStar.WaterHierarchical";
import { PathFinder } from "../pathfinding/types";
import { GameMap, TileRef } from "./GameMap";
import { neighborsInto } from "./TileScratch";

// Буферы соседей getWaterComponent (два уровня обхода).
const WC_NB1 = new Int32Array(4);
const WC_NB2 = new Int32Array(4);

const WATER_GRAPH_REBUILD_INTERVAL = 20;

/**
 * terron 25.08: ТЕРРАФОРМИНГ — высота свежеподнятой суши.
 *
 * `magnitude` у суши = рельеф: <10 равнина, <20 холмы, ≥20 горы
 * (`GameMap.terrainType`). Насыпь даёт РАВНИНУ — она же дешевле в проходе
 * (`GameMap.cost`), а «гора посреди моря» выглядела бы как ошибка генератора.
 */
const RAISED_LAND_MAGNITUDE = 5;

export class WaterManager {
  private _miniWaterGraph: AbstractGraph | null = null;
  private _miniWaterHPA: AStarWaterHierarchical | null = null;
  private _waterGraphVersion: number = 0;
  // terron 30.08 (перф): версия РЕЛЬЕФА — растёт в момент, когда суша стала водой
  // или наоборот. Отличается от _waterGraphVersion, который бампается только при
  // пересборке графа путей (по интервалу) и потому для кэшей «берег ли этот
  // тайл» отстаёт. Читатель: SharedWaterCache.
  private _terrainVersion: number = 0;
  private _waterGraphDirty: boolean = false;
  // terron 25.08: ТЕРРАФОРМИНГ — «перестроить граф немедленно» (подъём земли).
  private _waterGraphUrgent: boolean = false;
  private _waterGraphLastRebuildTick: number = 0;

  private _pendingWaterTiles: Set<TileRef> = new Set();
  // terron 25.08: ТЕРРАФОРМИНГ — очередь обратной конверсии (вода → суша).
  private _pendingLandTiles: Set<TileRef> = new Set();
  private _dirtyMiniTiles: Set<TileRef> = new Set();

  // Reusable stamp-based distance tracking for magnitude BFS (avoids allocation per nuke)
  private _waterDistArr: Uint16Array | null = null;
  private _waterStampArr: Uint16Array | null = null;
  private _waterStamp: number = 0;

  constructor(
    private map: GameMap,
    private miniMap: GameMap,
    private disableNavMesh: boolean,
  ) {
    if (!disableNavMesh) {
      const graphBuilder = new AbstractGraphBuilder(miniMap);
      this._miniWaterGraph = graphBuilder.build();
      this._miniWaterHPA = new AStarWaterHierarchical(
        miniMap,
        this._miniWaterGraph,
        { cachePaths: true },
      );
    }
  }

  queueTile(tile: TileRef): void {
    this._pendingWaterTiles.add(tile);
  }

  /** terron 25.08: ТЕРРАФОРМИНГ — поднять воду в сушу (флашится в tick). */
  queueLandTile(tile: TileRef): void {
    this._pendingLandTiles.add(tile);
  }

  /**
   * Flush pending water conversions, run terrain fixup (ocean/magnitude/shoreline/minimap),
   * and throttled graph rebuild. Returns tiles whose terrain changed (for recording).
   */
  tick(currentTick: number): TileRef[] {
    const changedTiles: TileRef[] = [];

    if (this._pendingWaterTiles.size > 0) {
      const converted: TileRef[] = [];
      for (const tile of this._pendingWaterTiles) {
        // Tile may have been conquered between queueing and flushing
        if (this.map.isLand(tile) && !this.map.hasOwner(tile)) {
          if (this.map.hasFallout(tile)) {
            this.map.setFallout(tile, false);
          }
          this.map.setWater(tile);
          converted.push(tile);
        }
      }
      this._pendingWaterTiles.clear();
      if (converted.length > 0) {
        this.finalizeTerrainChanges(converted, changedTiles, true);
      }
    }

    // terron 25.08: ТЕРРАФОРМИНГ — обратный флаш (вода → суша). Отдельным
    // проходом, а не общим списком: фиксапы у направлений разные (растекание
    // «океана» нужно только затоплению), а смешивать их в одном наборе значит
    // считать оба каждый раз.
    if (this._pendingLandTiles.size > 0) {
      const raised: TileRef[] = [];
      for (const tile of this._pendingLandTiles) {
        // Тайл мог стать сушей между постановкой в очередь и флашем
        // (две «Насыпи» в один тик по пересекающимся воронкам).
        if (this.map.isWater(tile)) {
          this.map.setLand(tile, RAISED_LAND_MAGNITUDE);
          raised.push(tile);
        }
      }
      this._pendingLandTiles.clear();
      if (raised.length > 0) {
        this.finalizeTerrainChanges(raised, changedTiles, false);
        // ⚠️ Подъём земли перестраиваем БЕЗ троттла (в отличие от затопления):
        // пока граф старый, лодки идут по кэшированным путям СКВОЗЬ новую
        // сушу. Затопление обратной проблемы не создаёт (лишняя вода никому
        // не мешает), поэтому там 20-тиковый троттл остаётся.
        this._waterGraphUrgent = true;
      }
    }

    // Throttled water graph rebuild: at most once every 20 ticks
    if (
      this._waterGraphDirty &&
      !this.disableNavMesh &&
      (this._waterGraphUrgent ||
        currentTick - this._waterGraphLastRebuildTick >=
          WATER_GRAPH_REBUILD_INTERVAL)
    ) {
      this._waterGraphDirty = false;
      this._waterGraphUrgent = false;
      this._waterGraphLastRebuildTick = currentTick;
      const graphBuilder = new AbstractGraphBuilder(
        this.miniMap,
        AbstractGraphBuilder.CLUSTER_SIZE,
        this._miniWaterGraph ?? undefined,
        this._dirtyMiniTiles.size > 0 ? this._dirtyMiniTiles : undefined,
      );
      this._miniWaterGraph = graphBuilder.build();
      this._dirtyMiniTiles.clear();
      this._miniWaterHPA = new AStarWaterHierarchical(
        this.miniMap,
        this._miniWaterGraph,
        { cachePaths: true },
      );
      this._waterGraphVersion++;
    }

    return changedTiles;
  }

  waterGraphVersion(): number {
    return this._waterGraphVersion;
  }

  terrainVersion(): number {
    return this._terrainVersion;
  }

  miniWaterHPA(): PathFinder<number> | null {
    return this._miniWaterHPA;
  }

  miniWaterGraph(): AbstractGraph | null {
    return this._miniWaterGraph;
  }

  getWaterComponent(tile: TileRef): number | null {
    // Permissive fallback for tests with disableNavMesh
    if (!this._miniWaterGraph) return 0;

    const miniX = Math.floor(this.map.x(tile) / 2);
    const miniY = Math.floor(this.map.y(tile) / 2);
    const miniTile = this.miniMap.ref(miniX, miniY);

    if (this.miniMap.isWater(miniTile)) {
      return this._miniWaterGraph.getComponentId(miniTile);
    }

    // terron 14.10 ПАМЯТЬ: соседи в буферы, без массива на каждый вызов (зовётся
    // на каждого кандидата в поиске берега — ~2 % мусора симуляции). Порядок
    // тот же, что у miniMap.neighbors(): верх, низ, лево, право.
    // Shore tile: find water neighbor (expand search for minimap resolution loss)
    const k1 = neighborsInto(this.miniMap, miniTile, WC_NB1);
    for (let i = 0; i < k1; i++) {
      const n = WC_NB1[i];
      if (this.miniMap.isWater(n)) {
        return this._miniWaterGraph.getComponentId(n);
      }
    }

    // Extended search: check 2-hop neighbors for narrow straits
    for (let i = 0; i < k1; i++) {
      const k2 = neighborsInto(this.miniMap, WC_NB1[i], WC_NB2);
      for (let j = 0; j < k2; j++) {
        const n2 = WC_NB2[j];
        if (this.miniMap.isWater(n2)) {
          return this._miniWaterGraph.getComponentId(n2);
        }
      }
    }
    return null;
  }

  hasWaterComponent(tile: TileRef, component: number): boolean {
    // Permissive fallback for tests with disableNavMesh
    if (!this._miniWaterGraph) return true;

    const miniX = Math.floor(this.map.x(tile) / 2);
    const miniY = Math.floor(this.map.y(tile) / 2);
    const miniTile = this.miniMap.ref(miniX, miniY);

    // Check miniTile itself (shore in full map may be water in minimap)
    if (
      this.miniMap.isWater(miniTile) &&
      this._miniWaterGraph.getComponentId(miniTile) === component
    ) {
      return true;
    }

    // Check neighbors
    for (const n of this.miniMap.neighbors(miniTile)) {
      if (
        this.miniMap.isWater(n) &&
        this._miniWaterGraph.getComponentId(n) === component
      ) {
        return true;
      }
    }

    // Extended search: check 2-hop neighbors for narrow straits
    for (const n of this.miniMap.neighbors(miniTile)) {
      for (const n2 of this.miniMap.neighbors(n)) {
        if (
          this.miniMap.isWater(n2) &&
          this._miniWaterGraph.getComponentId(n2) === component
        ) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Пересчёт всего, что зависит от рельефа, вокруг изменённых тайлов:
   * бит «океан», magnitude воды, береговые биты, мини-карта, водный граф.
   *
   * terron 25.08: раньше функция называлась `finalizeWaterChanges` и умела
   * только «суша → вода». `toWater` разделяет ДВА прохода, которые у
   * направлений разные (растекание океана и правило мини-карты); остальные —
   * пересчёт magnitude и берегов — написаны по ТЕКУЩЕМУ состоянию карты и
   * работают в обе стороны без единой правки.
   */
  private finalizeTerrainChanges(
    convertedTiles: TileRef[],
    changedTiles: TileRef[],
    toWater: boolean,
  ): void {
    const converted = new Set<TileRef>(convertedTiles);
    if (converted.size === 0) return;
    this._terrainVersion++;

    const map = this.map;
    const w = map.width();
    const totalTiles = w * map.height();

    // Track changed tiles in a set for dedup, drain into output at end
    const changed = new Set<TileRef>();
    // All converted tiles definitely changed (they just became water).
    for (const tile of converted) changed.add(tile);

    // Inline neighbor helper (no allocation, cardinal only)
    const pushNeighbors = (
      tile: TileRef,
      out: TileRef[],
      start: number,
    ): number => {
      if (tile >= w) out[start++] = (tile - w) as TileRef;
      if (tile < totalTiles - w) out[start++] = (tile + w) as TileRef;
      const x = tile % w;
      if (x > 0) out[start++] = (tile - 1) as TileRef;
      if (x < w - 1) out[start++] = (tile + 1) as TileRef;
      return start;
    };

    // Reusable scratch buffer for neighbors.
    const nb: TileRef[] = new Array(8);

    // ── 1. Propagate ocean bit ─────────────────────────────────────
    // terron: только при затоплении. Поднятая суша бита «океан» не несёт
    // (setLand пишет байт целиком), а ОТНИМАТЬ его у отрезанного насыпью
    // моря мы намеренно не пытаемся: это заливка всего водоёма, до пол-карты
    // на каждый каст. Известное ограничение — отрезанное море считается
    // океаном (вышку/блокаду там ставить можно). new-units/TERRA.md
    const oceanQueue: TileRef[] = [];
    if (toWater)
      for (const tile of converted) {
        const end = pushNeighbors(tile, nb, 0);
        for (let i = 0; i < end; i++) {
          if (!converted.has(nb[i]) && map.isOcean(nb[i])) {
            map.setOcean(tile);
            oceanQueue.push(tile);
            break;
          }
        }
      }
    let oHead = 0;
    while (oHead < oceanQueue.length) {
      const tile = oceanQueue[oHead++];
      const end = pushNeighbors(tile, nb, 0);
      for (let i = 0; i < end; i++) {
        if (map.isWater(nb[i]) && !map.isOcean(nb[i])) {
          map.setOcean(nb[i]);
          changed.add(nb[i]);
          oceanQueue.push(nb[i]);
        }
      }
    }

    // ── 2. Recompute magnitude via BFS from remaining land outward ─
    if (!this._waterDistArr || this._waterDistArr.length !== totalTiles) {
      this._waterDistArr = new Uint16Array(totalTiles);
      this._waterStampArr = new Uint16Array(totalTiles);
      this._waterStamp = 0;
    }
    this._waterStamp++;
    if (this._waterStamp >= 0xffff) {
      this._waterStampArr!.fill(0);
      this._waterStamp = 1;
    }
    const stamp = this._waterStamp;
    const stampArr = this._waterStampArr!;
    const distArr = this._waterDistArr;

    const magQueue: TileRef[] = [];
    const h = map.height();

    // Magnitude BFS: recompute ceil(manhattan_dist_to_nearest_coast / 2)
    // for tiles affected by the nuke.
    //
    // Dirty box (±MAX_MAG_DIST from crater bounds): the region where
    // magnitudes may have changed.  Only tiles here get updated.
    //
    // Seed box (±2*MAX_MAG_DIST from crater bounds): coastlines here are
    // seeded for BFS.  This ensures that every coastline that could be
    // nearest to a dirty-box tile is included (a dirty-box tile is at most
    // MAX_MAG_DIST from the crater, and the nearest coast is at most
    // MAX_MAG_DIST from the tile, so the coast is at most 2*MAX_MAG_DIST
    // from the crater).
    //
    // The BFS runs WITHOUT convergence inside the seed box so that
    // wavefronts from distant coastlines correctly reach the dirty box.
    // BFS is clipped at the seed box boundary for performance.
    const MAX_MAG_DIST = 62; // magnitude 31 ≈ 62 tile hops from coast
    let cMinX = w,
      cMaxX = 0,
      cMinY = h,
      cMaxY = 0;
    for (const tile of converted) {
      const tx = tile % w;
      const ty = (tile - tx) / w;
      if (tx < cMinX) cMinX = tx;
      if (tx > cMaxX) cMaxX = tx;
      if (ty < cMinY) cMinY = ty;
      if (ty > cMaxY) cMaxY = ty;
    }
    // Dirty box: tiles whose magnitude may need updating.
    const dMinX = Math.max(0, cMinX - MAX_MAG_DIST);
    const dMaxX = Math.min(w - 1, cMaxX + MAX_MAG_DIST);
    const dMinY = Math.max(0, cMinY - MAX_MAG_DIST);
    const dMaxY = Math.min(h - 1, cMaxY + MAX_MAG_DIST);
    // Seed box: coastlines here are seeded; BFS is clipped here.
    const sMinX = Math.max(0, cMinX - MAX_MAG_DIST * 2);
    const sMaxX = Math.min(w - 1, cMaxX + MAX_MAG_DIST * 2);
    const sMinY = Math.max(0, cMinY - MAX_MAG_DIST * 2);
    const sMaxY = Math.min(h - 1, cMaxY + MAX_MAG_DIST * 2);

    // Seed from coastline water tiles inside the seed box.
    for (let by = sMinY; by <= sMaxY; by++) {
      const rowStart = by * w;
      for (let bx = sMinX; bx <= sMaxX; bx++) {
        const tile = (rowStart + bx) as TileRef;
        if (!map.isWater(tile) || stampArr[tile] === stamp) continue;
        const end = pushNeighbors(tile, nb, 0);
        for (let i = 0; i < end; i++) {
          if (map.isLand(nb[i])) {
            stampArr[tile] = stamp;
            distArr[tile] = 0;
            magQueue.push(tile);
            break;
          }
        }
      }
    }

    // BFS outward through water, clipped to seed box.
    // No convergence — every reachable tile inside the seed box is visited
    // to ensure correct shortest distances reach the dirty box.
    // Only DIRTY BOX tiles get their magnitude updated.
    let magHead = 0;
    while (magHead < magQueue.length) {
      const tile = magQueue[magHead++];
      const dist = distArr[tile];
      const nextDist = dist + 1;
      const end = pushNeighbors(tile, nb, 0);
      for (let i = 0; i < end; i++) {
        const n = nb[i];
        if (!map.isWater(n) || stampArr[n] === stamp) continue;
        // Clip to seed box
        const nx = n % w;
        const ny = (n - nx) / w;
        if (nx < sMinX || nx > sMaxX || ny < sMinY || ny > sMaxY) continue;
        stampArr[n] = stamp;
        distArr[n] = nextDist;
        magQueue.push(n);
      }
    }

    // Update magnitudes only for dirty-box tiles.
    for (let dy = dMinY; dy <= dMaxY; dy++) {
      const rowStart = dy * w;
      for (let dx = dMinX; dx <= dMaxX; dx++) {
        const tile = (rowStart + dx) as TileRef;
        if (!map.isWater(tile)) continue;
        const oldMag = map.magnitude(tile);
        let newMag: number;
        if (stampArr[tile] === stamp) {
          // Reached by BFS — compute magnitude from distance
          newMag = Math.min(Math.ceil(distArr[tile] / 2), 31);
        } else {
          // Unreached: nearest coast is >MAX_MAG_DIST away → magnitude 31
          newMag = 31;
        }
        if (oldMag !== newMag) {
          map.setMagnitude(tile, newMag);
          changed.add(tile);
        }
      }
    }

    // ── 3. Fix shoreline bits ──────────────────────────────────────
    // Only converted tiles changed terrain type (land→water), so only
    // they and their 2-ring neighborhood can have shoreline bit changes.
    const tilesToCheck = new Set<TileRef>();
    for (const tile of converted) {
      tilesToCheck.add(tile);
      const end = pushNeighbors(tile, nb, 0);
      for (let i = 0; i < end; i++) {
        tilesToCheck.add(nb[i]);
        const end2 = pushNeighbors(nb[i], nb, end);
        for (let j = end; j < end2; j++) {
          tilesToCheck.add(nb[j]);
        }
      }
    }
    for (const tile of tilesToCheck) {
      const tileIsLand = map.isLand(tile);
      let hasOpposite = false;
      const end = pushNeighbors(tile, nb, 0);
      for (let i = 0; i < end; i++) {
        if (map.isLand(nb[i]) !== tileIsLand) {
          hasOpposite = true;
          break;
        }
      }
      const oldShoreline = map.isShoreline(tile);
      if (hasOpposite) {
        if (!oldShoreline) {
          map.setShorelineBit(tile);
          changed.add(tile);
        }
      } else {
        if (oldShoreline) {
          map.clearShorelineBit(tile);
          changed.add(tile);
        }
      }
    }

    // ── 4. Update minimap terrain ──────────────────────────────────
    // ИНВАРИАНТ мини-карты (апстрим): клетка 2×2 считается ВОДОЙ, только если
    // воды в ней ≥3 из 4. Затопление проверяет его «сверху» (стало ≥3 — топим
    // клетку), подъём земли — «снизу»: воды осталось <3 → клетка обязана
    // стать сушей. Правило ОДНО, просто применяется с двух сторон; иначе
    // насыпь оставила бы на мини-карте проход, которого на карте уже нет.
    const miniTilesToCheck = new Set<TileRef>();
    const convertedMiniTiles = new Set<TileRef>();
    for (const tile of converted) {
      const miniX = Math.floor(map.x(tile) / 2);
      const miniY = Math.floor(map.y(tile) / 2);
      if (this.miniMap.isValidCoord(miniX, miniY)) {
        miniTilesToCheck.add(this.miniMap.ref(miniX, miniY));
      }
    }
    for (const miniTile of miniTilesToCheck) {
      if (
        toWater ? !this.miniMap.isLand(miniTile) : this.miniMap.isLand(miniTile)
      )
        continue;
      const fx = this.miniMap.x(miniTile) * 2;
      const fy = this.miniMap.y(miniTile) * 2;
      let waterCount = 0;
      let totalCount = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          if (map.isValidCoord(fx + dx, fy + dy)) {
            totalCount++;
            if (map.isWater(map.ref(fx + dx, fy + dy))) {
              waterCount++;
            }
          }
        }
      }
      const stillWater = waterCount >= Math.min(3, totalCount);
      if (toWater && stillWater) {
        this.miniMap.setWater(miniTile);
        convertedMiniTiles.add(miniTile);
      } else if (!toWater && !stillWater) {
        this.miniMap.setLand(miniTile, RAISED_LAND_MAGNITUDE);
        convertedMiniTiles.add(miniTile);
      }
    }

    // ── 5. Mark water graph dirty (rebuilt lazily, throttled) ─────
    // terron: при ПОДЪЁМЕ земли грязными помечаем ВСЕ задетые клетки, даже
    // те, что не перевернулись: пересборка графа бампает версию, а по версии
    // корабли бросают кэшированные пути. Иначе флот ещё секунды идёт сквозь
    // свежий перешеек. Пустой набор грязных клеток = ПОЛНАЯ пересборка графа
    // (см. AbstractGraphBuilder) — поэтому список важен, а не только флаг.
    const dirty = toWater ? convertedMiniTiles : miniTilesToCheck;
    if (dirty.size > 0) {
      this._waterGraphDirty = true;
      for (const mt of dirty) {
        this._dirtyMiniTiles.add(mt);
      }
    }

    // Drain changed set into output array
    for (const tile of changed) {
      changedTiles.push(tile);
    }
  }
}
