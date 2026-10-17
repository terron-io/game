// terron 07.10: РОЙ — каст «Налёт роя» (решения владельца в бета-чате 07.10,
// new-units/SWARM.md).
//
// Слайдер атаки задаёт число дронов 1…10 (войска не тратятся), каждый стоит
// TERRON_SWARM_DRONE_COST — деньги списываются сразу за всех. Дронов собирают до
// TERRON_SWARM_MAX_AIRPORTS ближайших своих аэропортов, каждый по
// TERRON_SWARM_BUILD_TICKS на дрона. Вылет из каждого аэропорта рассчитан так,
// чтобы весь рой пришёл одновременно: прилёт = max(конец сборки + полёт), вылет =
// прилёт − полёт. Точки взрыва случайны внутри круга swarmRadius(N) (генератор
// сима — у всех клиентов одинаково). Снесли или захватили аэропорт до вылета —
// его дроны пропали вместе с деньгами: в этом и контрплей.
import {
  swarmRadius,
  TERRON_SWARM_BUILD_TICKS,
  TERRON_SWARM_MAX_AIRPORTS,
  TERRON_SWARM_MAX_DRONES,
} from "../configuration/TerronTuning";
import {
  Execution,
  Game,
  MessageType,
  Player,
  Unit,
  UnitType,
} from "../game/Game";
import { TileRef } from "../game/GameMap";
import { PseudoRandom } from "../PseudoRandom";
import { simpleHash } from "../Util";
import {
  droneFlightTicks,
  SuicideDroneExecution,
} from "./SuicideDroneExecution";

interface SwarmLaunch {
  airport: Unit;
  target: TileRef;
  launchTick: number;
}

export class SwarmStrikeExecution implements Execution {
  private active = true;
  private mg: Game;
  private planned = false;
  private launches: SwarmLaunch[] = [];

  constructor(
    private player: Player,
    private dst: TileRef,
    private drones: number,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
  }

  tick(ticks: number): void {
    if (!this.planned) {
      this.planned = true;
      if (!this.plan(ticks)) {
        this.active = false;
        return;
      }
    }
    const rest: SwarmLaunch[] = [];
    for (const l of this.launches) {
      if (l.launchTick > ticks) {
        rest.push(l);
        continue;
      }
      this.mg.addExecution(
        new SuicideDroneExecution(this.player, l.target, {
          airport: l.airport,
        }),
      );
    }
    this.launches = rest;
    if (this.launches.length === 0) this.active = false;
  }

  /** Списать деньги, раздать дронов аэропортам и рассчитать вылеты. */
  private plan(ticks: number): boolean {
    if (this.player.canBuild(UnitType.SwarmStrike, this.dst) === false) {
      return false;
    }
    const price = this.mg
      .config()
      .unitInfo(UnitType.SwarmStrike)
      .cost(this.mg, this.player);
    let n = Math.max(1, Math.min(TERRON_SWARM_MAX_DRONES, this.drones | 0));
    if (price > 0n) {
      const affordable = this.player.gold() / price;
      if (affordable < BigInt(n)) n = Number(affordable);
    }
    if (n < 1) return false;

    const airports = this.player
      .units(UnitType.Airport)
      .filter(
        (a) =>
          a.isActive() && !a.isUnderConstruction() && !a.isMarkedForDeletion(),
      )
      .sort(
        (a, b) =>
          this.mg.manhattanDist(a.tile(), this.dst) -
            this.mg.manhattanDist(b.tile(), this.dst) || a.id() - b.id(),
      )
      .slice(0, TERRON_SWARM_MAX_AIRPORTS);
    if (airports.length === 0) return false;

    this.player.removeGold(price * BigInt(n));

    // Точки взрыва: внутри круга, только по существующей карте.
    const targets = this.targets(n, ticks);

    // Раздаём дронов по кругу: аэропорт i собирает своих по очереди.
    const perAirport = airports.map(() => 0);
    const plan: { airport: number; target: TileRef; flight: number }[] = [];
    for (let k = 0; k < n; k++) {
      const i = k % airports.length;
      perAirport[i]++;
      const src = airports[i].tile();
      plan.push({
        airport: i,
        target: targets[k],
        flight: droneFlightTicks(this.mg, this.player, src, targets[k]),
      });
    }
    // Прилёт всех — когда успеет самый поздний: конец сборки + полёт.
    let arrive = 0;
    for (const p of plan) {
      const ready = ticks + perAirport[p.airport] * TERRON_SWARM_BUILD_TICKS;
      arrive = Math.max(arrive, ready + p.flight);
    }
    this.launches = plan.map((p) => ({
      airport: airports[p.airport],
      target: p.target,
      launchTick: arrive - p.flight,
    }));
    // terron 08.10 (видео Smart из беты: «что за задержка?»): пока аэропорты
    // собирают дронов, на карте нет ничего — каст читался как лаг. Сразу
    // говорим, сколько дронов и через сколько секунд удар (10 тиков = 1 с).
    this.mg.displayMessage(
      "events_display.swarm_launching",
      MessageType.RAILGUN,
      this.player.id(),
      undefined,
      { n, sec: Math.ceil((arrive - ticks) / 10) },
    );
    return true;
  }

  private targets(n: number, ticks: number): TileRef[] {
    if (n === 1) return [this.dst];
    const r = swarmRadius(n);
    const cx = this.mg.x(this.dst);
    const cy = this.mg.y(this.dst);
    const rnd = new PseudoRandom(simpleHash(this.player.id()) + ticks * 7919);
    const out: TileRef[] = [];
    for (let k = 0; k < n; k++) {
      let picked = this.dst;
      for (let attempt = 0; attempt < 12; attempt++) {
        const dx = rnd.nextInt(-r, r + 1);
        const dy = rnd.nextInt(-r, r + 1);
        if (dx * dx + dy * dy > r * r) continue;
        if (!this.mg.isValidCoord(cx + dx, cy + dy)) continue;
        picked = this.mg.ref(cx + dx, cy + dy);
        break;
      }
      out.push(picked);
    }
    return out;
  }

  isActive(): boolean {
    return this.active;
  }

  owner(): Player {
    return this.player;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }
}
