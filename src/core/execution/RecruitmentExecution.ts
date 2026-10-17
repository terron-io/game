// terron 07.10: РЕВАНШИЗМ — каст «Перевербовка» (идея tomsrn из бета-чата 07.10,
// решения владельца 07.10: «все разом — ультимативная защита», «половину мне,
// половину назад», «высадку — поглотить», «нет границы — добавлять мне», 5M).
//
// Все наземные атаки, которые в момент каста идут на кастера, снимаются (войска
// атакующего пропадают у него). Половина войск каждой атаки переходит кастеру,
// вторая половина разворачивается атакой на того, кто её прислал. Атака с
// высадки (`sourceTile !== null`) поглощается целиком. Нет общей границы с
// атакующим — вторая половина тоже остаётся кастеру. Корабли в пути — не атаки,
// их каст не трогает. new-units/REVANCHISM-RECRUIT.md
import { renderTroops } from "../../client/Utils";
import { Execution, Game, MessageType, Player, UnitType } from "../game/Game";
import { TileRef } from "../game/GameMap";
import { AttackExecution } from "./AttackExecution";

export class RecruitmentExecution implements Execution {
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
    if (this.player.canBuild(UnitType.Recruitment, this.tile) === false) return;
    const cost = this.mg
      .config()
      .unitInfo(UnitType.Recruitment)
      .cost(this.mg, this.player);
    this.player.removeGold(cost);

    let kept = 0;
    let sentTotal = 0;
    const incoming = this.player
      .incomingAttacks()
      .filter((a) => a.isActive() && a.attacker() !== this.player);
    for (const a of incoming) {
      const troops = Math.max(0, Math.floor(a.troops()));
      const enemy = a.attacker();
      const landing = a.sourceTile() !== null;
      a.delete();
      if (troops === 0) continue;
      if (landing) {
        kept += troops;
        continue;
      }
      const half = Math.floor(troops / 2);
      const back = troops - half;
      kept += half;
      if (back > 0 && enemy.isAlive() && this.player.sharesBorderWith(enemy)) {
        // Войска «появляются» у кастера и тут же уходят атакой: если атака не
        // стартует (перемирие, пакт), они так и останутся у него.
        this.player.addTroops(back);
        this.mg.addExecution(
          new AttackExecution(back, this.player, enemy.id(), null, true),
        );
        sentTotal += back;
        this.mg.displayMessage(
          "events_display.recruitment_turned_on_you",
          MessageType.ATTACK_FAILED,
          enemy.id(),
          undefined,
          { name: this.player.displayName(), troops: renderTroops(back) },
        );
      } else {
        kept += back;
      }
    }
    this.player.addTroops(kept);
    this.mg.displayMessage(
      "events_display.recruitment_done",
      MessageType.CAPTURED_ENEMY_UNIT,
      this.player.id(),
      undefined,
      { kept: renderTroops(kept), sent: renderTroops(sentTotal) },
    );
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }
}
