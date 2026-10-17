import type { PlayerState } from "../../client/render/types";
import type { EmojiMessage } from "./Game";
import {
  AllianceView,
  AttackUpdate,
  GameUpdateType,
  PlayerUpdate,
} from "./GameUpdates";

// terron 15.10 ПАМЯТЬ: дифф без замыкания на каждый вызов и с ЛЕНИВЫМ
// объектом — у неизменившегося игрока (большинство наций на большой карте)
// diffPlayerUpdate больше не выделяет ничего. Состояние модульное: функция
// синхронная и не реентерабельная.
let diffOut: PlayerUpdate | null = null;
let diffNext: PlayerUpdate | null = null;

function setIfDifferent<K extends keyof PlayerUpdate>(
  key: K,
  equal: boolean,
): void {
  if (equal) return;
  const next = diffNext!;
  diffOut ??= { type: GameUpdateType.Player, id: next.id };
  (diffOut[key] as PlayerUpdate[K]) = next[key] as PlayerUpdate[K];
}

/**
 * Build a partial PlayerUpdate containing only fields whose value differs
 * between `prev` and `next`. Returns null if nothing changed.
 *
 * `type` and `id` are always included on the returned diff. Array/object
 * fields are compared by structural equality (length + per-element);
 * `embargoes` is compared as a set; primitive fields by `===`.
 *
 * WARNING: this diff is field-by-field by design (no JSON.stringify, for
 * perf — see tests/perf/DiffPlayerUpdatePerf.ts). When you add a field to
 * PlayerUpdate, you MUST add a matching setIfDifferent(...) line here, and an
 * apply line in applyStateUpdate below. A field missing here is never diffed,
 * so its changes silently never reach the main thread after the first update.
 */
export function diffPlayerUpdate(
  prev: PlayerUpdate,
  next: PlayerUpdate,
): PlayerUpdate | null {
  diffOut = null;
  diffNext = next;

  setIfDifferent("clientID", prev.clientID === next.clientID);
  setIfDifferent("name", prev.name === next.name);
  setIfDifferent("displayName", prev.displayName === next.displayName);
  setIfDifferent("team", prev.team === next.team);
  setIfDifferent("smallID", prev.smallID === next.smallID);
  setIfDifferent("playerType", prev.playerType === next.playerType);
  setIfDifferent("isAlive", prev.isAlive === next.isAlive);
  setIfDifferent("isDisconnected", prev.isDisconnected === next.isDisconnected);
  setIfDifferent("tilesOwned", prev.tilesOwned === next.tilesOwned);
  setIfDifferent("gold", prev.gold === next.gold);
  setIfDifferent("troops", prev.troops === next.troops);
  setIfDifferent("isTraitor", prev.isTraitor === next.isTraitor);
  setIfDifferent(
    "traitorRemainingTicks",
    prev.traitorRemainingTicks === next.traitorRemainingTicks,
  );
  setIfDifferent("hasSpawned", prev.hasSpawned === next.hasSpawned);
  setIfDifferent("spawnTile", prev.spawnTile === next.spawnTile);
  setIfDifferent("betrayals", prev.betrayals === next.betrayals);
  setIfDifferent(
    "lastDeleteUnitTick",
    prev.lastDeleteUnitTick === next.lastDeleteUnitTick,
  );
  setIfDifferent("isLobbyCreator", prev.isLobbyCreator === next.isLobbyCreator);
  setIfDifferent("allies", numberArrayEqual(prev.allies, next.allies));
  setIfDifferent("targets", numberArrayEqual(prev.targets, next.targets));
  setIfDifferent(
    "outgoingAllianceRequests",
    stringArrayEqual(
      prev.outgoingAllianceRequests,
      next.outgoingAllianceRequests,
    ),
  );
  setIfDifferent("embargoes", stringSetEqual(prev.embargoes, next.embargoes));
  setIfDifferent(
    "outgoingEmojis",
    emojiArrayEqual(prev.outgoingEmojis, next.outgoingEmojis),
  );
  setIfDifferent(
    "outgoingAttacks",
    attackArrayEqual(prev.outgoingAttacks, next.outgoingAttacks),
  );
  setIfDifferent(
    "incomingAttacks",
    attackArrayEqual(prev.incomingAttacks, next.incomingAttacks),
  );
  setIfDifferent(
    "alliances",
    allianceArrayEqual(prev.alliances, next.alliances),
  );
  // terron: DEV эконом-снимок для /balance.
  setIfDifferent("econGold", econGoldEqual(prev.econGold, next.econGold));
  // terron: авиация — десантные плацдармы (таймер окружения).
  setIfDifferent(
    "airborneBeachheads",
    beachheadsEqual(prev.airborneBeachheads, next.airborneBeachheads),
  );
  // terron: авиация — счётчик высадок (цена в радиале).
  setIfDifferent(
    "airborneAssaultsBuilt",
    prev.airborneAssaultsBuilt === next.airborneAssaultsBuilt,
  );
  // terron: ультимейты — выбор фиксируется раз за матч, диф сработает единожды.
  setIfDifferent("ultimateChoice", prev.ultimateChoice === next.ultimateChoice);
  setIfDifferent(
    "stolenCasts",
    stringArrayEqual(prev.stolenCasts, next.stolenCasts),
  );
  setIfDifferent(
    "lateJoinImmuneUntil",
    prev.lateJoinImmuneUntil === next.lateJoinImmuneUntil,
  );
  setIfDifferent(
    "pirateShipReadyAt",
    prev.pirateShipReadyAt === next.pirateShipReadyAt,
  );
  // terron 07.10: ЛЕНД-ЛИЗ.
  setIfDifferent("stolenSource", prev.stolenSource === next.stolenSource);
  setIfDifferent("outcastUntil", prev.outcastUntil === next.outcastUntil);
  setIfDifferent("debtLeft", prev.debtLeft === next.debtLeft);
  // terron: ультимейты — суммарные метрики (растут максимум раз в секунду).
  setIfDifferent("ultStolen", prev.ultStolen === next.ultStolen);
  setIfDifferent(
    "ultStolenGained",
    prev.ultStolenGained === next.ultStolenGained,
  );
  setIfDifferent(
    "ultMirvLaunches",
    prev.ultMirvLaunches === next.ultMirvLaunches,
  );
  setIfDifferent("ultMirvTiles", prev.ultMirvTiles === next.ultMirvTiles);
  setIfDifferent("ultFortTiles", prev.ultFortTiles === next.ultFortTiles);
  setIfDifferent("ultSplitTiles", prev.ultSplitTiles === next.ultSplitTiles);
  setIfDifferent(
    "ultReligionTiles",
    prev.ultReligionTiles === next.ultReligionTiles,
  );
  setIfDifferent(
    "ultReligionTithe",
    prev.ultReligionTithe === next.ultReligionTithe,
  );
  setIfDifferent("ultWaterTiles", prev.ultWaterTiles === next.ultWaterTiles);
  setIfDifferent("ultLandTiles", prev.ultLandTiles === next.ultLandTiles);
  // terron: РЕВАНШИЗМ — список обидчиков растёт редко (раз на нового агрессора),
  // поэтому сравниваем по длине: содержимое только ДОПОЛНЯЕТСЯ, не меняется.
  setIfDifferent(
    "aggressors",
    (prev.aggressors?.length ?? 0) === (next.aggressors?.length ?? 0),
  );
  // terron: РЕВАНШИЗМ — живые показания ховера/тултипа.

  setIfDifferent(
    "revanchismLevel",
    prev.revanchismLevel === next.revanchismLevel,
  );
  setIfDifferent(
    "revanchismSlowPct",
    prev.revanchismSlowPct === next.revanchismSlowPct,
  );
  setIfDifferent(
    "revanchismLostPct",
    prev.revanchismLostPct === next.revanchismLostPct,
  );
  // terron: ультимейты — Раскол: маркер одной цифры-таймера спасения Т.
  setIfDifferent(
    "splitRescue",
    splitRescueEqual(prev.splitRescue, next.splitRescue),
  );

  const out = diffOut;
  diffOut = null;
  diffNext = null;
  return out;
}

// terron: ультимейты — Раскол: равенство маркера спасения Т (null-безопасно).
function splitRescueEqual(
  a: PlayerUpdate["splitRescue"],
  b: PlayerUpdate["splitRescue"],
): boolean {
  const an = a ?? null;
  const bn = b ?? null;
  if (an === null || bn === null) return an === bn;
  return (
    an.x === bn.x && an.y === bn.y && an.w === bn.w && an.expiry === bn.expiry
  );
}

// terron: авиация — равенство списков плацдармов (порядок стабилен: из Map).
function beachheadsEqual(
  a: PlayerUpdate["airborneBeachheads"],
  b: PlayerUpdate["airborneBeachheads"],
): boolean {
  const al = a?.length ?? 0;
  const bl = b?.length ?? 0;
  if (al !== bl) return false;
  for (let i = 0; i < al; i++) {
    if (a![i].tile !== b![i].tile || a![i].expiryTick !== b![i].expiryTick) {
      return false;
    }
  }
  return true;
}

function econGoldEqual(
  a: PlayerUpdate["econGold"],
  b: PlayerUpdate["econGold"],
): boolean {
  if (a === undefined || b === undefined) return a === b;
  return (
    a.port === b.port &&
    a.factory === b.factory &&
    a.airport === b.airport &&
    a.railExt === b.railExt
  );
}

/**
 * Merge a partial PlayerUpdate into a long-lived PlayerState in place.
 *
 * Only fields present on `pu` are applied; `undefined` means "no change since
 * last emission". The first emission per player carries every field, so the
 * target state is fully populated after one merge of the initial update.
 */
export function applyStateUpdate(target: PlayerState, pu: PlayerUpdate): void {
  // smallID is identity — never changes for a given player.
  if (pu.isAlive !== undefined) target.isAlive = pu.isAlive;
  if (pu.isDisconnected !== undefined)
    target.isDisconnected = pu.isDisconnected;
  if (pu.tilesOwned !== undefined) target.tilesOwned = pu.tilesOwned;
  if (pu.gold !== undefined) target.gold = Number(pu.gold);
  if (pu.troops !== undefined) target.troops = pu.troops;
  if (pu.isTraitor !== undefined) target.isTraitor = pu.isTraitor;
  if (pu.traitorRemainingTicks !== undefined) {
    target.traitorRemainingTicks = Math.max(0, pu.traitorRemainingTicks);
  }
  if (pu.betrayals !== undefined) target.betrayals = pu.betrayals;
  if (pu.hasSpawned !== undefined) target.hasSpawned = pu.hasSpawned;
  if (pu.spawnTile !== undefined) target.spawnTile = pu.spawnTile;
  if (pu.lastDeleteUnitTick !== undefined) {
    target.lastDeleteUnitTick = pu.lastDeleteUnitTick;
  }
  // Slice() to detach from the wire object — accumulated state mustn't share
  // mutable arrays with per-tick update payloads.
  if (Array.isArray(pu.allies)) target.allies = pu.allies.slice();
  if (Array.isArray(pu.targets)) target.targets = pu.targets.slice();
  if (Array.isArray(pu.outgoingAllianceRequests)) {
    target.outgoingAllianceRequests = pu.outgoingAllianceRequests.slice();
  }
  if (Array.isArray(pu.outgoingAttacks)) {
    target.outgoingAttacks = pu.outgoingAttacks;
  }
  if (Array.isArray(pu.incomingAttacks)) {
    target.incomingAttacks = pu.incomingAttacks;
  }
  if (Array.isArray(pu.alliances)) target.alliances = pu.alliances;
  if (pu.outgoingEmojis !== undefined)
    target.outgoingEmojis = pu.outgoingEmojis;
  // terron: авиация — десантные плацдармы (таймер окружения).
  if (Array.isArray(pu.airborneBeachheads)) {
    target.airborneBeachheads = pu.airborneBeachheads.slice();
  }
  // terron: авиация — счётчик высадок (цена в радиале).
  if (pu.airborneAssaultsBuilt !== undefined) {
    target.airborneAssaultsBuilt = pu.airborneAssaultsBuilt;
  }
  // terron: ультимейты — зафиксированный выбор.
  if (pu.lateJoinImmuneUntil !== undefined) {
    target.lateJoinImmuneUntil = pu.lateJoinImmuneUntil;
  }
  if (pu.pirateShipReadyAt !== undefined) {
    target.pirateShipReadyAt = pu.pirateShipReadyAt;
  }
  if (pu.ultimateChoice !== undefined) {
    target.ultimateChoice = pu.ultimateChoice;
  }
  if (Array.isArray(pu.stolenCasts)) target.stolenCasts = pu.stolenCasts.slice();
  if (pu.stolenSource !== undefined) target.stolenSource = pu.stolenSource;
  if (pu.outcastUntil !== undefined) target.outcastUntil = pu.outcastUntil;
  if (pu.debtLeft !== undefined) target.debtLeft = pu.debtLeft;
  // terron: ультимейты — суммарные метрики (тултип слота ульты).
  if (pu.ultStolen !== undefined) target.ultStolen = pu.ultStolen;
  if (pu.ultStolenGained !== undefined) {
    target.ultStolenGained = pu.ultStolenGained;
  }
  if (pu.ultMirvLaunches !== undefined) {
    target.ultMirvLaunches = pu.ultMirvLaunches;
  }
  if (pu.ultMirvTiles !== undefined) target.ultMirvTiles = pu.ultMirvTiles;
  if (pu.ultFortTiles !== undefined) target.ultFortTiles = pu.ultFortTiles;
  if (pu.ultSplitTiles !== undefined) target.ultSplitTiles = pu.ultSplitTiles;
  if (pu.ultReligionTiles !== undefined)
    target.ultReligionTiles = pu.ultReligionTiles;
  if (pu.ultReligionTithe !== undefined)
    target.ultReligionTithe = pu.ultReligionTithe;
  if (pu.ultWaterTiles !== undefined) target.ultWaterTiles = pu.ultWaterTiles;
  if (pu.ultLandTiles !== undefined) target.ultLandTiles = pu.ultLandTiles;
  if (pu.aggressors !== undefined) target.aggressors = pu.aggressors;
  // terron: РЕВАНШИЗМ — живые показания. Гасший монумент приезжает НУЛЁМ, а не
  // отсутствием поля (см. PlayerImpl.revanchismReadout), поэтому гард обычный:
  // undefined здесь честно значит «за этот тик не менялось».
  if (pu.revanchismLevel !== undefined)
    target.revanchismLevel = pu.revanchismLevel;
  if (pu.revanchismSlowPct !== undefined)
    target.revanchismSlowPct = pu.revanchismSlowPct;
  if (pu.revanchismLostPct !== undefined)
    target.revanchismLostPct = pu.revanchismLostPct;
  // terron: ультимейты — Раскол: маркер цифры-таймера спасения Т (null = снять).
  if (pu.splitRescue !== undefined) target.splitRescue = pu.splitRescue;
}

function numberArrayEqual(a?: number[], b?: number[]): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function stringArrayEqual(a?: string[], b?: string[]): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function stringSetEqual(a?: Set<string>, b?: Set<string>): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

function attackArrayEqual(a?: AttackUpdate[], b?: AttackUpdate[]): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.attackerID !== y.attackerID ||
      x.targetID !== y.targetID ||
      x.troops !== y.troops ||
      x.id !== y.id ||
      x.retreating !== y.retreating
    ) {
      return false;
    }
  }
  return true;
}

function allianceArrayEqual(a?: AllianceView[], b?: AllianceView[]): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.other !== y.other ||
      x.createdAt !== y.createdAt ||
      x.expiresAt !== y.expiresAt ||
      x.hasExtensionRequest !== y.hasExtensionRequest
    ) {
      return false;
    }
  }
  return true;
}

function emojiArrayEqual(a?: EmojiMessage[], b?: EmojiMessage[]): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.message !== y.message ||
      x.senderID !== y.senderID ||
      x.recipientID !== y.recipientID ||
      x.createdAt !== y.createdAt
    ) {
      return false;
    }
  }
  return true;
}
