import type {
  AttackRingInput,
  BonusEvent,
  ConquestFx,
  DeadUnitFx,
  FrameData,
  NameEntry,
  NukeTelegraphData,
  PlayerState,
  PlayerStatusData,
  TilePair,
  UnitState,
} from "../types";

/**
 * Structural interface for the GPU view target.
 * Satisfied by GameView through TypeScript structural typing.
 */
export interface FrameUploadTarget {
  uploadTileAndTrailState(tileState: Uint16Array, trailState: Uint8Array): void;
  uploadLiveDelta(tileState: Uint16Array, changedTiles: TilePair[]): void;
  uploadLiveTrailDelta(
    trailState: Uint8Array,
    dirtyRowMin: number,
    dirtyRowMax: number,
    dirtyRows?: Uint8Array | null,
  ): void;
  uploadFalloutOwners(
    falloutOwnerState: Uint16Array,
    dirtyRowMin: number,
    dirtyRowMax: number,
    dirtyRows: Uint8Array | null,
  ): void;
  applyFullTiles(tileState: Uint16Array, trailState: Uint8Array): void;
  applyDelta(changedTiles: TilePair[], trailState: Uint8Array): void;
  uploadRailroadState(data: Uint8Array, dirtyRows?: Uint8Array | null): void;
  applyRailroadDust(tileRefs: number[]): void;
  updateUnits(
    units: ReadonlyMap<number, UnitState>,
    gameTick: number,
    changedIds: readonly number[] | null,
  ): void;
  updateStructures(units: ReadonlyMap<number, UnitState>): void;
  applyDeadUnits(deadUnits: DeadUnitFx[]): void;
  applyConquestEvents(events: ConquestFx[]): void;
  applyBonusEvents(events: BonusEvent[]): void;
  updateAttackRings(rings: AttackRingInput[]): void;
  updateNukeTelegraphs(data: NukeTelegraphData[]): void;
  updateNames(
    names: ReadonlyMap<string, NameEntry>,
    players: ReadonlyMap<number, PlayerState>,
    snap: boolean,
    statusData?: ReadonlyMap<number, PlayerStatusData>,
  ): void;
  updateRelations(data: Uint8Array, size: number): void;
  setSAMAllianceClusters(clusters: ReadonlyMap<number, number>): void;
}

export interface UploadOptions {
  /** Snap name positions instantly (seek mode). Default: false. */
  snap?: boolean;
  /** Skip tile upload — caller already handled tiles (e.g. seek with bloom reset). */
  skipTileUpload?: boolean;
  /**
   * terron 15.10: замер под-шагов. Боевая телеметрия (perf_summary.wi) почти
   * всегда называла худшим шагом приёма хода целый «upload» — на Android
   * медиана 59 мс, у 10 % — 275 мс, — но не говорила, что внутри.
   */
  lap?: (step: string) => void;
}

/**
 * Upload a FrameData snapshot to the GPU view.
 *
 * Handles tile upload mode switching, all view update calls, and conditional
 * railroad/ephemeral uploads. The FrameData itself carries semantic differences
 * (seek sets deadUnits=[], conquestEvents=[] etc.) — this function is a
 * straightforward dispatch loop.
 */
export function uploadFrameData(
  view: FrameUploadTarget,
  frame: FrameData,
  opts?: UploadOptions,
): void {
  const snap = opts?.snap ?? false;
  const skipTileUpload = opts?.skipTileUpload ?? false;
  const lap = opts?.lap;

  // --- Tiles + Trails ---
  // Live mode: changedTiles[] means "only these tiles changed" (empty = nothing changed, skip upload).
  //            changedTiles null/undefined means "no delta info" (first tick — full upload needed).
  // Copy mode: changedTiles[] = delta playback, null = full seek.
  if (!skipTileUpload) {
    if (frame.tileMode === "live" && frame.changedTiles) {
      // Live delta path — tiles and trails uploaded independently
      if (frame.changedTiles.length > 0) {
        view.uploadLiveDelta(frame.tileState, frame.changedTiles);
      }
      // Trail dirty rows come from TrailManager, independent of tile deltas
      if (frame.trailDirtyRowMax >= 0) {
        view.uploadLiveTrailDelta(
          frame.trailState,
          frame.trailDirtyRowMin,
          frame.trailDirtyRowMax,
          frame.trailDirtyRows,
        );
      }
    } else if (frame.tileMode === "live") {
      view.uploadTileAndTrailState(frame.tileState, frame.trailState);
    } else if (!frame.changedTiles) {
      view.applyFullTiles(frame.tileState, frame.trailState);
    } else {
      view.applyDelta(frame.changedTiles, frame.trailState);
    }
  }

  lap?.("upload:tiles");

  // --- Fallout owners (terron: скины пепла) ---
  // Вне skipTileUpload-гейта нарочно: буфер аккумулирующий (не дельта тика),
  // повторная загрузка строк идемпотентна.
  if (frame.falloutOwnerState && frame.falloutOwnerDirtyRowMax >= 0) {
    view.uploadFalloutOwners(
      frame.falloutOwnerState,
      frame.falloutOwnerDirtyRowMin,
      frame.falloutOwnerDirtyRowMax,
      frame.falloutOwnerDirtyRows,
    );
  }

  lap?.("upload:fallout");

  // --- Railroads ---
  if (frame.railroadDirty) {
    view.uploadRailroadState(frame.railroadState, frame.railroadDirtyRows);
    if (frame.revealedRailTiles.length > 0) {
      view.applyRailroadDust(frame.revealedRailTiles);
    }
  }

  lap?.("upload:rails");

  // --- Units + structures ---
  view.updateUnits(frame.units, frame.tick, frame.changedUnitIds);
  lap?.("upload:units");
  if (frame.structuresDirty) {
    view.updateStructures(frame.units);
  }
  lap?.("upload:structures");

  // --- Ephemeral effects ---
  if (frame.events.deadUnits.length > 0) {
    view.applyDeadUnits(frame.events.deadUnits);
  }
  if (frame.events.conquestEvents.length > 0) {
    view.applyConquestEvents(frame.events.conquestEvents);
  }
  if (frame.events.bonusEvents.length > 0) {
    view.applyBonusEvents(frame.events.bonusEvents);
  }

  lap?.("upload:fx");

  // --- Attack rings + nuke telegraphs ---
  view.updateAttackRings(frame.attackRings);
  view.updateNukeTelegraphs(frame.nukeTelegraphs);

  lap?.("upload:rings");

  // --- Names + player status ---
  view.updateNames(frame.names, frame.players, snap, frame.playerStatus);
  lap?.("upload:names");

  // --- Relations + alliance clusters ---
  // terron ПЕРФ (Р10.1): только при реальной смене союзов/эмбарго/команд —
  // updateRelations форсит полнокарточный пересчёт границ (BorderComputePass
  // globalDirty), гонять его каждый тик незачем.
  if (frame.relationsDirty) {
    view.updateRelations(frame.relationMatrix, frame.relationSize);
    view.setSAMAllianceClusters(frame.allianceClusters);
  }
  lap?.("upload:relations");
}
