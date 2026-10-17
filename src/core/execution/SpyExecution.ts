// terron 07.10: ПРОМЫШЛЕННЫЙ ШПИОНАЖ — каст «Шпион» (new-units/SPY.md): у
// игрока под тайлом копируются активки его выбранной ульты. Копия НАВСЕГДА,
// но работает, только пока стоит свой штаб шпионажа (гейт castAvailable).
// Цель видит, что у неё украли, — иначе каст был бы невидим, а у жертвы
// пропал бы повод снести шпионский штаб.
import {
  CAST_UNLOCKED_BY,
  Execution,
  Game,
  MessageType,
  Player,
  ULTIMATE_REGISTRY,
  UnitType,
} from "../game/Game";
import { TileRef } from "../game/GameMap";

export class SpyExecution implements Execution {
  private active = true;
  private mg: Game;

  constructor(
    private player: Player,
    private tile: TileRef,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
  }

  tick(ticks: number): void {
    this.active = false;
    if (this.player.canBuild(UnitType.Spy, this.tile) === false) return;
    const owner = this.mg.owner(this.tile);
    if (!owner.isPlayer()) return;
    const target = owner as Player;
    const building = target.ultimateChoice();
    if (building === null) return;
    const cost = this.mg.unitInfo(UnitType.Spy).cost(this.mg, this.player);
    this.player.removeGold(cost);
    const stolen = this.player.stealCasts(building);
    for (const cast of stolen) {
      const key = castKey(cast);
      this.mg.displayMessage(
        "events_display.spy_stole",
        MessageType.CAPTURED_ENEMY_UNIT,
        this.player.id(),
        undefined,
        { name: target.displayName(), unit: key },
      );
      this.mg.displayMessage(
        "events_display.spy_stolen_from_you",
        MessageType.UNIT_CAPTURED_BY_ENEMY,
        target.id(),
        undefined,
        { name: this.player.displayName(), unit: key },
      );
    }
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }
}

/** Ключ имени каста в словаре (`unit_type.<key>` из реестра ульт). */
function castKey(cast: UnitType): string {
  const building = CAST_UNLOCKED_BY[cast]?.building;
  const def = ULTIMATE_REGISTRY.find((u) => u.type === building);
  const c = [def?.cast, ...(def?.extraCasts ?? [])].find(
    (x) => x?.type === cast,
  );
  return c === undefined ? String(cast) : `unit_type.${c.key}`;
}
