import { Game } from "../game/Game";
import { TileRef } from "../game/GameMap";
import { PseudoRandom } from "../PseudoRandom";
import { PathFinder } from "./types";

export class AirPathFinder implements PathFinder<TileRef> {
  private seed: number;
  // terron 14.10 ПАМЯТЬ: каждый findPath начинает с ТОГО ЖЕ зерна, то есть тянет
  // одну и ту же последовательность чисел. Раньше на каждый вызов создавался новый
  // PseudoRandom (seedrandom: строка + таблица ARC4 на 256 ячеек) — а снаряды ПВО и
  // кораблей пересчитывают путь к движущейся цели КАЖДЫЙ ход (~8 % мусора
  // симуляции). Теперь генератор один, а уже вытянутые числа запоминаются и
  // переигрываются с начала: результат байт-в-байт прежний.
  private rng: PseudoRandom | null = null;
  private draws: number[] = [];
  private drawPos = 0;

  constructor(private game: Game) {
    this.seed = game.ticks();
  }

  private draw(): number {
    if (this.drawPos === this.draws.length) {
      this.rng ??= new PseudoRandom(this.seed);
      this.draws.push(this.rng.next());
    }
    return this.draws[this.drawPos++];
  }

  findPath(from: TileRef | TileRef[], to: TileRef): TileRef[] | null {
    if (Array.isArray(from)) {
      throw new Error("AirPathFinder does not support multiple start points");
    }

    this.drawPos = 0;
    const path: TileRef[] = [from];
    let current = from;

    while (current !== to) {
      const next = this.computeNext(current, to);
      if (next === current) break; // Prevent infinite loop if something breaks
      current = next;
      path.push(current);
    }

    return path;
  }

  private computeNext(from: TileRef, to: TileRef): TileRef {
    const x = this.game.x(from);
    const y = this.game.y(from);
    const dstX = this.game.x(to);
    const dstY = this.game.y(to);

    if (x === dstX && y === dstY) {
      return to;
    }

    let nextX = x;
    let nextY = y;
    const ratio = Math.floor(1 + Math.abs(dstY - y) / (Math.abs(dstX - x) + 1));

    if (x === dstX) {
      // Can only move in Y
      nextY += y < dstY ? 1 : -1;
    } else if (y === dstY) {
      // Can only move in X
      nextX += x < dstX ? 1 : -1;
    } else {
      // = PseudoRandom.chance(ratio): nextInt(0, ratio) === 0 (ratio — целое).
      if (Math.floor(this.draw() * ratio) === 0) {
        nextX += x < dstX ? 1 : -1;
      } else {
        nextY += y < dstY ? 1 : -1;
      }
    }

    return this.game.ref(nextX, nextY);
  }
}
