import type { PlayerState } from "../../types";

// terron 15.10 телефоны: пересчёт идёт на каждой смене союзов/эмбарго, а игроков
// с племенами бывает 400+ — новые Map на каждый пересчёт давали мусор главному
// потоку (а Map.clear() в V8 тоже выделяет новую таблицу). Рабочий массив —
// общий типизированный, результат переписывается в `out` на месте: перезапись
// существующего ключа памяти не берёт, удаляются только ушедшие игроки.
let parent = new Int32Array(256);

function find(x: number): number {
  while (parent[x] !== x) {
    const p = parent[x];
    parent[x] = parent[p];
    x = p;
  }
  return x;
}

/**
 * Compute alliance clusters via union-find.
 * Returns a map of `playerSmallID → clusterRootID` (into `out` when given).
 * Used by SAM radius pass to color allies as a group.
 */
export function computeAllianceClusters(
  players: ReadonlyMap<number, PlayerState>,
  out: Map<number, number> = new Map(),
): Map<number, number> {
  let max = 0;
  for (const ps of players.values()) {
    if (ps.smallID > max) max = ps.smallID;
  }
  if (parent.length <= max) {
    parent = new Int32Array(Math.max(max + 1, parent.length * 2));
  }
  for (const ps of players.values()) {
    if (ps.smallID > 0) parent[ps.smallID] = ps.smallID;
  }

  for (const ps of players.values()) {
    if (!ps.allies || ps.smallID <= 0) continue;
    for (const allyID of ps.allies) {
      if (allyID <= 0 || allyID > max || parent[allyID] === 0) continue;
      const ra = find(ps.smallID);
      const rb = find(allyID);
      if (ra !== rb) parent[rb] = ra;
    }
  }

  for (const id of out.keys()) {
    if (id <= 0 || id > max || parent[id] === 0) out.delete(id);
  }
  for (const ps of players.values()) {
    const id = ps.smallID;
    if (id > 0 && out.get(id) !== find(id)) out.set(id, find(id));
  }
  for (const ps of players.values()) {
    if (ps.smallID > 0) parent[ps.smallID] = 0;
  }
  return out;
}
