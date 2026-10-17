import { renderTroops } from "../../client/Utils";
import {
  Attack,
  Difficulty,
  Execution,
  Game,
  MessageType,
  Player,
  PlayerID,
  PlayerType,
  TerrainType,
  TerraNullius,
} from "../game/Game";
import { TileRef } from "../game/GameMap";
import { PseudoRandom } from "../PseudoRandom";
import { assertNever } from "../Util";
import { FlatBinaryHeap } from "./utils/FlatBinaryHeap"; // adjust path if needed
import type { AttackLogicResult } from "../configuration/Config";

// terron 15.10 ПАМЯТЬ: общий приёмник attackLogic — значения сразу
// разбираются в локальные, ссылку никто не хранит.
const ATTACK_LOGIC_SCRATCH: AttackLogicResult = {
  attackerTroopLoss: 0,
  defenderTroopLoss: 0,
  tilesPerTickUsed: 0,
};

const malusForRetreat = 25;
export class AttackExecution implements Execution {
  private active: boolean = true;
  private toConquer = new FlatBinaryHeap();

  private random = new PseudoRandom(123);

  private target: Player | TerraNullius;

  private mg: Game;

  private attack: Attack | null = null;

  constructor(
    private startTroops: number | null = null,
    private _owner: Player,
    private _targetID: PlayerID | null,
    private sourceTile: TileRef | null = null,
    private removeTroops: boolean = true,
  ) {}

  public targetID(): PlayerID | null {
    return this._targetID;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  private _startedAt = 0;

  init(mg: Game, ticks: number) {
    if (!this.active) {
      return;
    }
    this.mg = mg;
    this._startedAt = ticks;

    if (this._targetID !== null && !mg.hasPlayer(this._targetID)) {
      console.warn(`target ${this._targetID} not found`);
      this.active = false;
      return;
    }

    this.target =
      this._targetID === this.mg.terraNullius().id()
        ? mg.terraNullius()
        : mg.player(this._targetID);

    if (this._owner === this.target) {
      console.error(`Player ${this._owner} cannot attack itself`);
      this.active = false;
      return;
    }

    // ALLIANCE CHECK — block attacks on friendly (ally or same team)
    if (this.target.isPlayer()) {
      const targetPlayer = this.target as Player;
      if (this._owner.isFriendly(targetPlayer)) {
        console.warn(
          `${this._owner.displayName()} cannot attack ${targetPlayer.displayName()} because they are friendly (allied or same team)`,
        );
        this.active = false;
        return;
      }
    }

    if (this.target && this.target.isPlayer()) {
      const targetPlayer = this.target as Player;
      if (
        targetPlayer.type() !== PlayerType.Bot &&
        this._owner.type() !== PlayerType.Bot
      ) {
        // Don't let bots embargo since they can't trade anyway.
        targetPlayer.addEmbargo(this._owner, true);
        this.rejectIncomingAllianceRequests(targetPlayer);
      }
    }

    if (this.target.isPlayer() && !this._owner.canAttackPlayer(this.target)) {
      this.active = false;
      return;
    }

    this.startTroops ??= this.mg
      .config()
      .attackAmount(this._owner, this.target);
    if (this.removeTroops) {
      this.startTroops = Math.min(this._owner.troops(), this.startTroops);
      this._owner.removeTroops(this.startTroops);
    }
    this.attack = this._owner.createAttack(
      this.target,
      this.startTroops,
      this.sourceTile,
      new Set<TileRef>(),
    );

    if (this.sourceTile !== null) {
      this.addNeighbors(this.sourceTile);
    } else {
      this.refreshToConquer();
    }

    // Record stats
    this.mg.stats().attack(this._owner, this.target, this.startTroops);

    for (const incoming of this._owner.incomingAttacks()) {
      if (incoming.attacker() === this.target) {
        // Target has opposing attack, cancel them out
        if (incoming.troops() > this.attack.troops()) {
          incoming.setTroops(incoming.troops() - this.attack.troops());
          this.attack.delete();
          this.active = false;
          return;
        } else {
          this.attack.setTroops(this.attack.troops() - incoming.troops());
          incoming.delete();
        }
      }
    }
    for (const outgoing of this._owner.outgoingAttacks()) {
      if (
        outgoing !== this.attack &&
        outgoing.target() === this.attack.target() &&
        // Boat attacks (sourceTile is not null) are not combined with other attacks
        this.attack.sourceTile() === null
      ) {
        this.attack.setTroops(this.attack.troops() + outgoing.troops());
        outgoing.delete();
      }
    }

    if (this.target.isPlayer()) {
      const difficulty = this.mg.config().gameConfig().difficulty;
      let relationChange: number;
      switch (difficulty) {
        case Difficulty.Easy:
          relationChange = -60;
          break;
        case Difficulty.Medium:
          relationChange = -70;
          break;
        case Difficulty.Hard:
          relationChange = -80;
          break;
        case Difficulty.Impossible:
          relationChange = -100;
          break;
        default:
          assertNever(difficulty);
      }
      this.target.updateRelation(this._owner, relationChange);
    }
  }

  private refreshToConquer() {
    if (this.attack === null) {
      throw new Error("Attack not initialized");
    }

    this.toConquer.clear();
    this.attack.clearBorder();
    for (const tile of this._owner.borderTiles()) {
      this.addNeighbors(tile);
    }
  }

  private retreat(malusPercent = 0) {
    if (this.attack === null) {
      throw new Error("Attack not initialized");
    }

    const deaths = this.attack.troops() * (malusPercent / 100);
    if (deaths) {
      this.mg.displayMessage(
        "events_display.attack_cancelled_retreat",
        MessageType.ATTACK_CANCELLED,
        this._owner.id(),
        undefined,
        { troops: renderTroops(deaths) },
      );
    }
    if (this.removeTroops === false && this.sourceTile === null) {
      // startTroops are always added to attack troops at init but not always removed from owner troops
      // subtract startTroops from attack troops so we don't give back startTroops to owner that were never removed
      // boat attacks (sourceTile !== null) are the exception: troops were removed at departure and must be returned after attack still
      this.attack.setTroops(this.attack.troops() - (this.startTroops ?? 0));
    }

    const survivors = this.attack.troops() - deaths;
    this._owner.addTroops(survivors);
    this.attack.delete();
    this.active = false;

    // Not all retreats are canceled attacks
    if (this.attack.retreated()) {
      // Record stats
      this.mg.stats().attackCancel(this._owner, this.target, survivors);
    }
  }

  tick(ticks: number) {
    if (this.attack === null) {
      throw new Error("Attack not initialized");
    }
    let troopCount = this.attack.troops(); // cache troop count
    const targetIsPlayer = this.target.isPlayer(); // cache target type
    const targetPlayer = targetIsPlayer ? (this.target as Player) : null; // cache target player

    if (this.attack.retreated()) {
      if (targetIsPlayer) {
        this.retreat(malusForRetreat);
      } else {
        this.retreat();
      }
      this.active = false;
      return;
    }

    // terron 13.10: Олимпийское перемирие и «Передышка» отзывают атаки через
    // orderRetreat(), а довести отзыв до конца было некому (его делает только
    // RetreatExecution по приказу игрока) — атака висела «отступающей» вечно,
    // войска заперты, отмена недоступна. Мир → атака снимается сразу, без
    // штрафа за отступление (игрок его не выбирал).
    if (
      targetPlayer !== null &&
      (this.mg.truceActive() ||
        this.mg.respiteActive(this._owner) ||
        this.mg.respiteActive(targetPlayer))
    ) {
      this.retreat();
      return;
    }

    if (this.attack.retreating()) {
      return;
    }

    if (!this.attack.isActive()) {
      this.active = false;
      return;
    }

    if (targetPlayer && this._owner.isFriendly(targetPlayer)) {
      // In this case a new alliance was created AFTER the attack started.
      // terron: ДВОРЕЦ НАЦИЙ — НАВЯЗАННЫЙ пакт не отзывает атаки, начатые до
      // него (канон PEACE.md: «добивающий удар нельзя украсть кнопкой»).
      const pact = this._owner.pactWith(targetPlayer);
      if (pact === null || this._startedAt >= pact) {
        this.retreat();
        return;
      }
    }

    let numTilesPerTick = this.mg
      .config()
      .attackTilesPerTick(
        troopCount,
        this._owner,
        this.target,
        this.attack.borderSize() + this.random.nextInt(0, 5),
      );

    while (numTilesPerTick > 0) {
      if (troopCount < 1) {
        this.attack.delete();
        this.active = false;
        return;
      }

      if (this.toConquer.size() === 0) {
        // terron ПЕРФ (15.08): здесь стоял refreshToConquer() — ПОЛНАЯ пересборка
        // очереди обходом ВСЕЙ границы владельца (все фронты: океан, союзники,
        // чужие) — результат которой никем не читался: retreat() строкой ниже
        // безусловно делает attack.delete() и active=false, экзекуция мертва.
        // Так завершается БОЛЬШИНСТВО атак (экспансия в пустошь, доедание
        // ботов); у поздней империи граница — десятки тысяч тайлов, у наций
        // Impossible до 100 параллельных атак. Чистая мёртвая работа.
        // Детерминизм цел: PRNG у экзекуции свой (не глобальный) и после
        // смерти не используется; мутации attack-границы уничтожает delete().
        this.retreat();
        return;
      }

      const tileToConquer = this.toConquer.dequeueTile();
      this.attack.removeBorderTile(tileToConquer);

      // terron 14.10 ПАМЯТЬ: колбэк — метод-поле, а не замыкание на КАЖДЫЙ
      // захваченный тайл (миллионы за матч). Логика прежняя.
      this.onBorderFound = false;
      this.mg.forEachNeighbor(tileToConquer, this.markOnBorder);
      const onBorder = this.onBorderFound;
      if (this.mg.owner(tileToConquer) !== this.target || !onBorder) {
        continue;
      }
      if (!this.mg.isLand(tileToConquer)) {
        continue;
      }
      this.addNeighbors(tileToConquer);
      const { attackerTroopLoss, defenderTroopLoss, tilesPerTickUsed } = this.mg
        .config()
        .attackLogic(
          this.mg,
          troopCount,
          this._owner,
          this.target,
          tileToConquer,
          ATTACK_LOGIC_SCRATCH,
        );
      numTilesPerTick -= tilesPerTickUsed;
      troopCount -= attackerTroopLoss;
      this.attack.setTroops(troopCount);
      if (targetPlayer) {
        targetPlayer.removeTroops(defenderTroopLoss);
      }
      this._owner.conquer(tileToConquer);
      this.handleDeadDefender();
    }
  }

  private rejectIncomingAllianceRequests(target: Player) {
    const request = this._owner
      .incomingAllianceRequests()
      .find((ar) => ar.requestor() === target);
    if (request !== undefined) {
      request.reject();
    }
  }

  private addNeighbors(tile: TileRef) {
    if (this.attack === null) {
      throw new Error("Attack not initialized");
    }

    // terron 04.09 ПЕРФ: колбэки соседей — методы-поля, а не замыкания на каждый
    // захваченный тайл (два замыкания × миллионы захватов за матч; addNeighbors
    // — 2.1 с из 53 в профиле). Порядок обхода и приоритеты байт-в-байт прежние.
    this.neighborTickNow = this.mg.ticks();
    this.mg.forEachNeighbor(tile, this.enqueueNeighbor);
  }

  private neighborTickNow = 0;
  private onBorderFound = false;
  private readonly markOnBorder = (n: TileRef): void => {
    if (!this.onBorderFound && this.mg.owner(n) === this._owner) {
      this.onBorderFound = true;
    }
  };
  private ownedByMeCount = 0;
  private readonly countOwnedByMe = (n: TileRef): void => {
    if (this.mg.owner(n) === this._owner) {
      this.ownedByMeCount++;
    }
  };
  private readonly enqueueNeighbor = (neighbor: TileRef): void => {
    if (this.mg.isWater(neighbor) || this.mg.owner(neighbor) !== this.target) {
      return;
    }
    this.attack!.addBorderTile(neighbor);
    this.ownedByMeCount = 0;
    this.mg.forEachNeighbor(neighbor, this.countOwnedByMe);
    const numOwnedByMe = this.ownedByMeCount;

    let mag: number;
    switch (this.mg.terrainType(neighbor)) {
      case TerrainType.Plains:
        mag = 1;
        break;
      case TerrainType.Highland:
        mag = 1.5;
        break;
      case TerrainType.Mountain:
        mag = 2;
        break;
      default:
        mag = 0;
        break;
    }

    const priority =
      (this.random.nextInt(0, 7) + 10) * (1 - numOwnedByMe * 0.5 + mag / 2) +
      this.neighborTickNow;

    this.toConquer.enqueue(neighbor, priority);
  };

  private handleDeadDefender() {
    if (!(this.target.isPlayer() && this.target.numTilesOwned() < 100)) return;
    const target: Player = this.target;

    this.mg.conquerPlayer(this._owner, target);

    for (let i = 0; i < 10; i++) {
      for (const tile of target.tiles()) {
        let borders = false;
        this.mg.forEachNeighbor(tile, (t) => {
          if (!borders && this.mg.owner(t) === this._owner) {
            borders = true;
          }
        });
        if (borders) {
          this._owner.conquer(tile);
        } else {
          let captured = false;
          this.mg.forEachNeighbor(tile, (neighbor) => {
            if (captured) return;
            const no = this.mg.owner(neighbor);
            if (no.isPlayer() && no !== target && !no.isFriendly(target)) {
              this.mg.player(no.id()).conquer(tile);
              captured = true;
            }
          });
        }
      }
    }
  }

  owner(): Player {
    return this._owner;
  }

  isActive(): boolean {
    return this.active;
  }
}
