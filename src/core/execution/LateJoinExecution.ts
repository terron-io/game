// terron 14.10: ПОЗДНИЙ ВХОД В ЖИВОЙ МАТЧ (решение владельца 14.10).
//
// Игрок, зашедший в уже идущий матч, кликает по земле живого ПЛЕМЕНИ и берёт его
// под контроль: земля и войска племени становятся его, сам он получает личную
// защиту на TERRON_LATE_JOIN_IMMUNITY_TICKS. Племена съедают примерно за первую
// минуту — так окно входа закрывается само: кончились племена — извиняй.
// В фазе спавна (и в грейс после неё) клик по пустой суше = обычный спавн.
//
// Игрока в симуляции ещё НЕТ: стартовый ростер собран без него, поэтому
// исполнение создаёт его само — из имени, которое поставил сервер. Всё
// детерминировано: id из хэша clientID+gameID, порядок захвата — по расстоянию
// от точки клика (ничья — по номеру тайла).
//
// Захват идёт не разом, а кольцами от точки клика к краям за
// TERRON_LATE_JOIN_ANIM_TICKS — на карте это и есть анимация «цвет расходится
// из центра», ни строчки клиентского кода.

import {
  TERRON_LATE_JOIN_ANIM_TICKS,
  TERRON_LATE_JOIN_GOLD_PER_TILE,
  TERRON_LATE_JOIN_IMMUNITY_TICKS,
} from "../configuration/TerronTuning";
import {
  Execution,
  Game,
  MessageType,
  Player,
  PlayerInfo,
  PlayerType,
} from "../game/Game";
import { TileRef } from "../game/GameMap";
import { PseudoRandom } from "../PseudoRandom";
import { ClientID, GameID } from "../Schemas";
import { simpleHash } from "../Util";
import { PlayerExecution } from "./PlayerExecution";
import { SpawnExecution } from "./SpawnExecution";

export class LateJoinExecution implements Execution {
  private active = true;
  private mg!: Game;
  private human: Player | null = null;
  private tribe: Player | null = null;
  private queue: TileRef[] = [];
  private cursor = 0;
  private perTick = 1;

  constructor(
    private gameID: GameID,
    private clientID: ClientID,
    private username: string,
    private clanTag: string | null,
    private tile: TileRef,
  ) {}

  init(mg: Game): void {
    this.mg = mg;
  }

  activeDuringSpawnPhase(): boolean {
    return true;
  }

  isActive(): boolean {
    return this.active;
  }

  tick(): void {
    if (this.human === null) {
      this.start();
      return;
    }
    this.step();
  }

  private start(): void {
    const mg = this.mg;
    if (mg.getWinner() !== null || !mg.isValidRef(this.tile)) {
      this.active = false;
      return;
    }
    // Уже есть в матче и заспавнился (стартовый игрок, повторный клик,
    // второй вход после смерти) — второй жизни нет.
    const existing = mg.playerByClientID(this.clientID);
    if (existing !== null && existing.hasSpawned()) {
      this.active = false;
      return;
    }

    const owner = mg.owner(this.tile);
    const isTribe =
      owner.isPlayer() && owner.type() === PlayerType.Bot && owner.isAlive();

    if (!isTribe) {
      // Пустая суша — это обычный спавн, только пока он разрешён (фаза спавна
      // и грейс; проверки — внутри SpawnExecution). Игрока создаём тут же:
      // исполнение спавна ищет его по id.
      if (owner.isPlayer() || !mg.isLand(this.tile)) {
        this.active = false;
        return;
      }
      const human = existing ?? this.createHuman();
      mg.addExecution(new SpawnExecution(this.gameID, human.info(), this.tile));
      this.active = false;
      return;
    }

    const tribe = owner as Player;
    const human = existing ?? this.createHuman();
    this.human = human;
    this.tribe = tribe;

    // Порядок захвата: от точки клика к краям.
    const tiles = Array.from(tribe.tiles());
    const dist = new Map<TileRef, number>();
    for (const t of tiles) dist.set(t, mg.manhattanDist(t, this.tile));
    tiles.sort((a, b) => dist.get(a)! - dist.get(b)! || a - b);
    this.queue = tiles;
    this.perTick = Math.max(
      1,
      Math.ceil(tiles.length / TERRON_LATE_JOIN_ANIM_TICKS),
    );

    // Войска племени — новому хозяину (не меньше обычного старта).
    const tribeTroops = tribe.removeTroops(tribe.troops());
    if (tribeTroops > human.troops()) {
      human.addTroops(tribeTroops - human.troops());
    }
    // Стартовый баланс: казна племени + надбавка за его землю (см. тюнинг).
    const tribeGold = tribe.removeGold(tribe.gold());
    human.addGold(
      tribeGold + BigInt(tiles.length) * TERRON_LATE_JOIN_GOLD_PER_TILE,
    );

    human.setSpawnTile(this.tile);
    human.setLateJoinImmuneUntil(mg.ticks() + TERRON_LATE_JOIN_IMMUNITY_TICKS);
    mg.addExecution(new PlayerExecution(human));

    mg.displayMessage(
      "events_display.tribe_taken",
      MessageType.CONQUERED_PLAYER,
      null,
      undefined,
      { name: human.displayName(), tribe: tribe.displayName() },
    );
    mg.displayMessage(
      "events_display.late_join_protected",
      MessageType.TRUCE,
      human.id(),
      undefined,
      { seconds: Math.round(TERRON_LATE_JOIN_IMMUNITY_TICKS / 10) },
    );

    // Первая порция в тот же тик: у заспавнившегося игрока земля обязана быть
    // сразу, иначе его исполнение сочтёт его мёртвым.
    this.step();
  }

  private step(): void {
    const human = this.human!;
    const tribe = this.tribe!;
    const end = Math.min(this.queue.length, this.cursor + this.perTick);
    for (; this.cursor < end; this.cursor++) {
      const t = this.queue[this.cursor];
      // Пока шла анимация, кусок могли отъесть соседи — его не трогаем.
      if (this.mg.owner(t) === tribe) human.conquer(t);
    }
    if (this.cursor >= this.queue.length) this.active = false;
  }

  private createHuman(): Player {
    const name =
      this.username.trim().slice(0, 27) ||
      `Player${simpleHash(this.clientID) % 1000}`;
    const random = new PseudoRandom(
      simpleHash(this.clientID) + simpleHash(this.gameID),
    );
    let id = random.nextID();
    while (this.mg.hasPlayer(id)) id = random.nextID();
    return this.mg.addPlayer(
      new PlayerInfo(
        name,
        PlayerType.Human,
        this.clientID,
        id,
        false,
        this.clanTag,
      ),
    );
  }
}
