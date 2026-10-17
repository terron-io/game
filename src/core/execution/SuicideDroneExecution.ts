// terron: авиация — дрон-камикадзе. Летит НАПРЯМУЮ (AirPathFinder) из БЛИЖАЙШЕГО своего
// аэропорта в указанную точку и взрывается: мини-ядерка (½ цены атомной, радиус ⅓ —
// см. Config.nukeMagnitudes(SuicideDrone) = inner4/outer10). В отличие от ядерки НЕ
// превращает землю в воду — снимает территорию (relinquish) + убивает войска + уничтожает
// юниты в радиусе. ПВО сбивает дрон ракетой (SAMMissileExecution) → дрон ВСЁ РАВНО детонирует
// в точке перехвата (detonateDroneBlast). Спека: airport.md.
import {
  TERRON_DRONE_DODGE_PCT,
  TERRON_JETDRONES_SPEED_PCT,
} from "../configuration/TerronTuning";
import {
  Execution,
  Game,
  MessageType,
  Player,
  Structures,
  TerraNullius,
  Ultimates,
  Unit,
  UnitType,
} from "../game/Game";
import { airportLaunchesDrones } from "../game/AirportLevels";
import { TileRef } from "../game/GameMap";
import { MotionPlanRecord } from "../game/MotionPlans";
import { AirPathFinder } from "../pathfinding/PathFinder.Air";
import { PseudoRandom } from "../PseudoRandom";
import { findClosestBy } from "../Util";

/**
 * terron 07.10: РОЙ — вылет, оплаченный заранее (налёт списал N × цену сразу),
 * из конкретного аэропорта, который этого дрона и собрал. new-units/SWARM.md
 */
export interface PrepaidDroneLaunch {
  airport: Unit;
}

/** Скорость дронов игрока в процентах: у владельца «Реактивных дронов» — быстрее. */
// terron 12.10 (решение владельца): прибавка скорости дронов переехала с «Роя»
// на «Реактивные дроны» — у Роя теперь пассив «дроны с аэропорта любого уровня».
export function droneSpeedPct(p: Player): number {
  return p.hasUltimate(UnitType.JetDrones) ? TERRON_JETDRONES_SPEED_PCT : 100;
}

/**
 * Путь дрона по тикам: полный путь прореживается шагом speed × pct/100 тайлов
 * за тик. Целочисленно — сим детерминирован. Последний тайл есть всегда.
 */
export function droneStepPath(
  full: TileRef[],
  speed: number,
  speedPct: number,
): TileRef[] {
  const step: TileRef[] = [];
  const stride = Math.max(1, speed * speedPct);
  for (let k = 0; ; k++) {
    const i = Math.floor((k * stride) / 100);
    if (i >= full.length) break;
    step.push(full[i]);
  }
  const last = full[full.length - 1];
  if (step[step.length - 1] !== last) step.push(last);
  return step;
}

/** Полный путь дрона от аэропорта к цели (тот же, что строит сам дрон). */
export function droneFullPath(mg: Game, src: TileRef, dst: TileRef): TileRef[] {
  const full = new AirPathFinder(mg).findPath(src, dst) ?? [src];
  if (full.length === 0 || full[0] !== src) full.unshift(src);
  return full;
}

/** Сколько тиков дрон этого игрока летит от `src` до `dst` (для синхрона роя). */
export function droneFlightTicks(
  mg: Game,
  owner: Player,
  src: TileRef,
  dst: TileRef,
): number {
  return droneStepPath(
    droneFullPath(mg, src, dst),
    Math.max(1, mg.config().airplaneSpeed()),
    droneSpeedPct(owner),
  ).length;
}

/**
 * terron 07.10: РЕАКТИВНЫЕ ДРОНЫ — какие дроны в воздухе реактивные (взрыв ×2,
 * в т.ч. при перехвате). Юнит тот же, поэтому отмечаем экземпляры.
 */
const JET_DRONES = new WeakSet<Unit>();
export function isJetDrone(u: Unit): boolean {
  return JET_DRONES.has(u);
}

/**
 * Пассив Реактивных дронов: ракета ПВО долетела, но дрон увернулся (25 %).
 * Бросок из генератора сима по тику и id дрона — у всех клиентов одинаково.
 */
export function droneDodgesSam(mg: Game, drone: Unit): boolean {
  if (!drone.owner().hasUltimate(UnitType.JetDrones)) return false;
  const rnd = new PseudoRandom(mg.ticks() * 7919 + drone.id() * 104729);
  return rnd.nextInt(0, 100) < TERRON_DRONE_DODGE_PCT;
}

export class SuicideDroneExecution implements Execution {
  private active = true;
  private mg: Game;
  private target: Player | TerraNullius;
  private craft: Unit | undefined;
  private path: TileRef[] = [];
  private idx = 0;
  private speed = 2;

  constructor(
    private attacker: Player,
    private dst: TileRef,
    // terron 07.10: РОЙ — заранее оплаченный вылет из заданного аэропорта.
    private prepaid: PrepaidDroneLaunch | null = null,
    // terron 07.10: РЕАКТИВНЫЙ ДРОН — скорость ракеты, взрыв ×2, цена каста.
    private jet = false,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.speed = Math.max(
      1,
      this.jet ? mg.config().defaultNukeSpeed() : mg.config().airplaneSpeed(),
    );

    if (!mg.isValidRef(this.dst)) {
      this.active = false;
      return;
    }
    this.target = mg.owner(this.dst);

    // terron: ближайший свой ГОТОВЫЙ аэропорт (не в кулдауне запуска дрона —
    // ровно как ядерка берёт ближайшую готовую шахту). Если из аэропорта только
    // что вылетал дрон, он «занят» ещё AirportDroneCooldown → берётся следующий.
    const airport =
      this.prepaid !== null
        ? this.prepaid.airport
        : findClosestBy(
            this.attacker.units(UnitType.Airport),
            (a) => this.mg.manhattanDist(a.tile(), this.dst),
            (a) => airportLaunchesDrones(a) && !a.isInCooldown(),
          );
    if (airport === null) {
      this.active = false;
      return;
    }
    // terron 07.10: РОЙ — аэропорт, собиравший дрона, обязан дожить до вылета
    // и остаться твоим; иначе дрон пропал вместе с ним (деньги уже списаны).
    if (
      this.prepaid !== null &&
      (!airport.isActive() ||
        airport.owner() !== this.attacker ||
        airport.isUnderConstruction())
    ) {
      this.active = false;
      return;
    }

    // Affordability guard (buildUnit deducts gold; avoid firing a free drone).
    const cost = this.mg
      .config()
      .unitInfo(UnitType.SuicideDrone)
      .cost(this.mg, this.attacker);
    // Реактивный дрон стоит как каст, а не как обычный дрон.
    const castCost = this.jet
      ? this.mg
          .config()
          .unitInfo(UnitType.JetDrone)
          .cost(this.mg, this.attacker)
      : cost;
    if (this.prepaid === null && this.attacker.gold() < castCost) {
      this.active = false;
      return;
    }

    const srcTile = airport.tile();
    if (this.prepaid === null) {
      const spawn = this.attacker.canBuild(
        this.jet ? UnitType.JetDrone : UnitType.SuicideDrone,
        this.dst,
      );
      if (spawn === false) {
        this.active = false;
        return;
      }
    }
    // Реактивный: списываем цену каста вместо цены дрона.
    if (this.jet) this.attacker.removeGold(castCost);
    // terron 13.10: налёт уже заплатил за дрона, реактивный — ценой каста →
    // строим без списания. Прежняя пара «вернуть цену + buildUnit» при долге
    // Ленд-лиза печатала золото: removeGold с минуса не снимает ничего.
    const paid = this.prepaid !== null || this.jet;
    const params = { targetTile: this.dst };
    this.craft = paid
      ? this.attacker.buildUnitPrepaid(UnitType.SuicideDrone, srcTile, params)
      : this.attacker.buildUnit(UnitType.SuicideDrone, srcTile, params);
    if (this.jet) JET_DRONES.add(this.craft);
    // terron: ставим аэропорт на кулдаун запуска (как шахту при пуске ракеты) —
    // launch() пушит текущий тик в очередь; AirportExecution снимет по кулдауну.
    // Рой свой кулдаун не ставит: его дронов аэропорт уже собрал.
    if (this.prepaid === null) airport.launch();

    // Decimate by speed so client interpolation matches the sim.
    // terron 12.10: у владельца «Реактивных дронов» обычные дроны быстрее
    // (дробный шаг). Сам реактивный каст и так летит со скоростью ракеты.
    this.path = droneStepPath(
      droneFullPath(this.mg, srcTile, this.dst),
      this.speed,
      this.jet ? 100 : droneSpeedPct(this.attacker),
    );
    this.idx = 0;

    const motionPlan: MotionPlanRecord = {
      kind: "grid",
      unitId: this.craft.id(),
      planId: 1,
      startTick: ticks + 1,
      ticksPerStep: 1,
      path: this.path,
    };
    this.mg.recordMotionPlan(motionPlan);

    if (this.target.isPlayer()) {
      mg.displayIncomingUnit(
        this.craft.id(),
        `Suicide drone incoming from ${this.attacker.displayName()}`,
        MessageType.SUICIDE_DRONE_INBOUND,
        this.target.id(),
      );
    }
  }

  tick(ticks: number): void {
    if (this.craft === undefined) {
      this.active = false;
      return;
    }
    // Сбит ПВО/удалён: сам НЕ детонируем — подрыв в точке перехвата делает SAMMissile. airport.md
    if (!this.craft.isActive()) {
      this.active = false;
      return;
    }

    this.idx++;
    if (this.idx >= this.path.length) {
      this.detonate();
      return;
    }
    this.craft.move(this.path[this.idx]);
  }

  private detonate(): void {
    this.craft!.delete(false);
    this.active = false;
    // terron: взрыв в целевой точке (нормальный подрыв). Спека: airport.md
    detonateDroneBlast(
      this.mg,
      this.dst,
      this.attacker,
      this.jet ? UnitType.JetDrone : UnitType.SuicideDrone,
    );
  }

  isActive(): boolean {
    return this.active;
  }

  owner(): Player {
    return this.attacker;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }
}

// terron: авиация — подрыв дрона-камикадзе в точке `dst` (площадь: снятие территории +
// урон войскам + уничтожение юнитов в радиусе). Вынесено, чтобы ПВО могло подорвать дрон
// в точке ПЕРЕХВАТА (сбитый дрон всё равно взрывается). Спека: airport.md
export function detonateDroneBlast(
  mg: Game,
  dst: TileRef,
  destroyer: Player,
  // terron: АЭС — «Чернобыль» переиспользует этот же взрыв, но водородного
  // калибра. По умолчанию — прежний размер дрона, поведение не меняется.
  // new-units/NUCLEAR.md
  magnitudeType: UnitType = UnitType.SuicideDrone,
  // terron 24.08: кто взорвал — для ачивок-ключей. «railgun» = выстрел Доры:
  // считает снесённые ульт-здания (ключ Депо смерти), в дроновый счётчик не
  // пишет. «selfdestruct» = самоподрыв (захваченная ульта, Дора на чужой
  // земле) — не пишет НИ В ОДИН ключ: находка ревью 24.08 — с дефолтным
  // source самоподрыв Доры в чужой застройке фармил siege_key без дронов.
  source: "drone" | "railgun" | "selfdestruct" = "drone",
): void {
  const config = mg.config();

  const magnitude = config.nukeMagnitudes(magnitudeType);
  const inner2 = magnitude.inner * magnitude.inner;
  const outer2 = magnitude.outer * magnitude.outer;
  const rand = new PseudoRandom(mg.ticks());

  // Tiles in the blast: inner ring always, outer ring 50% (matches nuke feel).
  const toDestroy = mg.bfs(dst, (_, n: TileRef) => {
    const d2 = mg.euclideanDistSquared(dst, n);
    return d2 <= outer2 && (d2 <= inner2 || rand.chance(2));
  });

  // Relinquish captured tiles (become neutral — NO water conversion, unlike a nuke).
  const tilesPerPlayers = new Map<Player, number>();
  for (const tile of toDestroy) {
    const owner = mg.owner(tile);
    if (owner.isPlayer()) {
      owner.relinquish(tile);
      tilesPerPlayers.set(owner, (tilesPerPlayers.get(owner) ?? 0) + 1);
    }
  }

  // Kill troops in the zone (same diminishing model as a nuke, type-agnostic factor).
  for (const [player, numImpacted] of tilesPerPlayers) {
    const tilesBefore = player.numTilesOwned() + numImpacted;
    const maxTroops = config.maxTroops(player);
    for (let i = 0; i < numImpacted; i++) {
      const numTilesLeft = tilesBefore - i;
      player.removeTroops(
        config.nukeDeathFactor(
          UnitType.AtomBomb,
          player.troops(),
          numTilesLeft,
          maxTroops,
        ),
      );
    }
  }

  // terron 12.10 (репорт KDaniilW 09–10.10): дрон/Рой/Дора — это атака, как
  // ядерка. Раньше взрыв не трогал ни союз, ни отношения: нация не злилась на
  // того, кто её бомбит, а Роем можно было бить союзника, не разрывая союз.
  // Задетые (потеряли тайлы или постройки) копятся здесь, решение — ниже.
  const hitPlayers = new Set<Player>(tilesPerPlayers.keys());

  // Destroy other units caught in the outer radius (ignore nukes/SAM missiles/drones).
  for (const unit of mg.units()) {
    const type = unit.type();
    if (
      type === UnitType.AtomBomb ||
      type === UnitType.HydrogenBomb ||
      type === UnitType.MIRVWarhead ||
      type === UnitType.MIRV ||
      type === UnitType.SAMMissile ||
      type === UnitType.SuicideDrone
    ) {
      continue;
    }
    if (mg.euclideanDistSquared(dst, unit.tile()) < outer2) {
      // terron: ключ «Осадный» считает здания, снесённые ИМЕННО дроном.
      // Гейт по калибру: этой же функцией пользуются «Чернобыль» АЭС и
      // самоподрыв захваченной ульты, их сносы в ключ идти не должны. DORA.md
      // Недострой в ключи не идёт (фундамент — не «снесённое здание»).
      if (
        source === "drone" &&
        magnitudeType === UnitType.SuicideDrone &&
        Structures.has(unit.type()) &&
        unit.owner() !== destroyer &&
        !unit.isUnderConstruction()
      ) {
        mg.stats().dronedBuilding(destroyer);
      }
      // terron 24.08: ключ Депо смерти — ульт-здания под выстрелом Доры,
      // ЧУЖИЕ И СВОИ (решение владельца: «чужих-своих»). Исключения ревью
      // 24.08: нефтяная вышка (единственная «ульта» без лимита копий —
      // свои вышки в зоне доезда фармили бы ключ за один матч) и клад.
      if (
        source === "railgun" &&
        Ultimates.has(unit.type()) &&
        unit.type() !== UnitType.OilRig &&
        unit.type() !== UnitType.SecretTreasure &&
        !unit.isUnderConstruction()
      ) {
        mg.stats().railgunUltKill(destroyer);
      }
      const victim = unit.owner();
      if (victim.isPlayer()) hitPlayers.add(victim);
      unit.delete(true, destroyer);
    }
  }

  // Самоподрыв (захваченная ульта, Дора на чужой земле, «Чернобыль») — не
  // чей-то удар: союзы и отношения не трогаем.
  if (source !== "selfdestruct") {
    breakAlliancesOnDroneHit(destroyer, hitPlayers);
  }
}

/**
 * terron 12.10: последствия удара дроном для задетых игроков — ровно как у
 * ядерки (NukeExecution.maybeBreakAlliances): союз с бомбившим рвётся, нация
 * запоминает обиду. Порогов нет — взрыв дрона маленький, задел хоть тайл или
 * постройку союзника = ударил союзника.
 */
export const DRONE_HIT_RELATION_DELTA = -100;

export function breakAlliancesOnDroneHit(
  destroyer: Player,
  hit: Iterable<Player>,
): void {
  for (const victim of hit) {
    if (victim === destroyer) continue;
    const alliance = destroyer.allianceWith(victim);
    if (alliance !== null) destroyer.breakAlliance(alliance);
    victim.updateRelation(destroyer, DRONE_HIT_RELATION_DELTA);
  }
}
