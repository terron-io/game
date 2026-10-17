// terron 14.10 ПАМЯТЬ: ОДИН на карту буфер «посещён ли тайл» для коротких
// обходов (поиск берега, подбор места под постройку). Вместо Set посещённых на
// каждый вызов — штамп поколения: 2 байта на тайл, буфер живёт весь матч,
// переполнение счётчика — сброс раз в 65 535 обходов. Обходы синхронные и не
// вложены друг в друга, поэтому общий буфер безопасен.
import { GameMap, TileRef } from "./GameMap";

interface Scratch {
  seen: Uint16Array;
  gen: number;
  stack: TileRef[];
}
const scratch = new WeakMap<object, Scratch>();

/** Начать новый обход: свежее поколение + пустой общий стек. */
export function beginTileWalk(map: GameMap): Scratch {
  const n = map.width() * map.height();
  let st = scratch.get(map);
  if (st === undefined || st.seen.length < n) {
    st = { seen: new Uint16Array(n), gen: 0, stack: [] };
    scratch.set(map, st);
  }
  st.gen++;
  if (st.gen === 0xffff) {
    st.seen.fill(0);
    st.gen = 1;
  }
  st.stack.length = 0;
  return st;
}

/**
 * Тот же обход, что GameMap.bfs (стек; соседи верх, низ, лево, право; тайл
 * засчитывается при обнаружении), но результат — в `out` в порядке
 * обнаружения, без Set и массивов соседей. Порядок совпадает с порядком
 * элементов Set, который возвращал bfs.
 */
export function bfsInto(
  map: GameMap,
  start: TileRef,
  filter: (t: TileRef) => boolean,
  out: TileRef[],
): void {
  const st = beginTileWalk(map);
  const { seen, gen, stack } = st;
  const w = map.width();
  const lastRow = (map.height() - 1) * w;
  if (filter(start)) {
    seen[start] = gen;
    out.push(start);
    stack.push(start);
  }
  while (stack.length > 0) {
    const c = stack.pop()!;
    const x = c % w;
    if (c >= w) {
      const t = c - w;
      if (seen[t] !== gen && filter(t)) {
        seen[t] = gen;
        out.push(t);
        stack.push(t);
      }
    }
    if (c < lastRow) {
      const t = c + w;
      if (seen[t] !== gen && filter(t)) {
        seen[t] = gen;
        out.push(t);
        stack.push(t);
      }
    }
    if (x !== 0) {
      const t = c - 1;
      if (seen[t] !== gen && filter(t)) {
        seen[t] = gen;
        out.push(t);
        stack.push(t);
      }
    }
    if (x !== w - 1) {
      const t = c + 1;
      if (seen[t] !== gen && filter(t)) {
        seen[t] = gen;
        out.push(t);
        stack.push(t);
      }
    }
  }
}

/**
 * terron 14.10 ПАМЯТЬ: соседи клетки в ТОМ ЖЕ порядке, что GameMap.neighbors()
 * (верх, низ, лево, право), но в переданный буфер, без нового массива на вызов.
 * Возвращает число соседей. Буфер не реентерабелен: на вложенный обход — свой.
 */
export function neighborsInto(
  map: { width(): number; height(): number },
  ref: TileRef,
  out: Int32Array,
): number {
  const w = map.width();
  const x = ref % w;
  let n = 0;
  if (ref >= w) out[n++] = ref - w;
  if (ref < (map.height() - 1) * w) out[n++] = ref + w;
  if (x !== 0) out[n++] = ref - 1;
  if (x !== w - 1) out[n++] = ref + 1;
  return n;
}
