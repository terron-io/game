// terron 07.10: РЕВАНШИЗМ v2 — каст «Учебники истории» (решение владельца
// 07.10: «можно ретроспективно объявить кого угодно давним врагом, переиздав
// учебники по истории; кастую на врага — он попадает в список тех, кто меня
// атаковал, с небольшим бонусом, например атаки по этой стране +20 %»).
//
// Цель — страна другого игрока. Она навсегда (до конца матча) становится
// «давним врагом» кастера: пока стоит монумент Реваншизма, атаки кастера по ней
// эффективнее на TERRON_TEXTBOOKS_BONUS_PCT (Config.attackLogic). Настоящий
// обидчик (напал первым) и так получает месть +50 % — бонусы не складываются.
// new-units/REVANCHISM-TEXTBOOKS.md
import { Execution, Game, MessageType, Player, UnitType } from "../game/Game";
import { TileRef } from "../game/GameMap";

export class HistoryTextbooksExecution implements Execution {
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
    if (this.player.canBuild(UnitType.HistoryTextbooks, this.tile) === false) {
      return;
    }
    const owner = this.mg.owner(this.tile);
    if (!owner.isPlayer()) return;
    const target = owner as Player;
    const cost = this.mg
      .config()
      .unitInfo(UnitType.HistoryTextbooks)
      .cost(this.mg, this.player);
    this.player.removeGold(cost);
    this.player.declareHistoricEnemy(target);
    this.mg.displayMessage(
      "events_display.textbooks_done",
      MessageType.CAPTURED_ENEMY_UNIT,
      this.player.id(),
      undefined,
      { name: target.displayName() },
    );
    this.mg.displayMessage(
      "events_display.textbooks_on_you",
      MessageType.ATTACK_FAILED,
      target.id(),
      undefined,
      { name: this.player.displayName() },
    );
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }
}
