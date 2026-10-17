import type { FrameEvents } from "./FrameEvents";
import type {
  AttackRingInput,
  NameEntry,
  NukeTelegraphData,
  PlayerState,
  PlayerStatusData,
  TilePair,
  UnitState,
} from "./Renderer";

/**
 * FrameData — the boundary contract between game integration and features.
 *
 * Produced once per frame by a driver (shim for live, codec for replay).
 * All feature consumers (renderer, minimap, stats) read from this interface.
 * They never touch game internals directly.
 */
export interface FrameData {
  // ── Core accumulated state ────────────────────────────────────────────

  readonly tick: number;
  /** True during spawn phase (before gameplay begins). Always false for replay. */
  readonly inSpawnPhase: boolean;
  readonly tileState: Uint16Array;
  readonly trailState: Uint8Array;
  readonly railroadState: Uint8Array;
  readonly units: ReadonlyMap<number, UnitState>;
  readonly players: ReadonlyMap<number, PlayerState>;
  readonly names: ReadonlyMap<string, NameEntry>;

  // ── Per-frame events ──────────────────────────────────────────────────

  /** Everything that happened this frame — rendering FX and stats events. */
  readonly events: FrameEvents;

  // ── Upload hints ──────────────────────────────────────────────────────

  /**
   * Changed tiles this frame for delta uploads.
   * - `null` or `undefined` → full upload needed (live mode or keyframe seek)
   * - array → delta upload (replay sequential advance)
   */
  readonly changedTiles?: TilePair[] | null;
  readonly railroadDirty: boolean;
  /**
   * terron 14.10: строки, тронутые за тик (1 = перезалить). null = «залей всё».
   * Читать синхронно в этом же тике — буфер переиспользуется.
   */
  readonly railroadDirtyRows?: Uint8Array | null;
  readonly revealedRailTiles: number[];

  /**
   * Trail dirty row range for partial GPU upload.
   * - `dirtyRowMin > dirtyRowMax` → no trail changes (skip upload)
   * - Otherwise → upload rows [min, max] from trailState
   * Only meaningful in `tileMode: "live"`.
   */
  readonly trailDirtyRowMin: number;
  readonly trailDirtyRowMax: number;
  /** terron 14.10: тронутые строки следов внутри [min, max] (1 = перезалить). */
  readonly trailDirtyRows?: Uint8Array | null;

  /**
   * terron: скины пепла — «чей пепел» per tile (биты 0-11 smallID бомбившего,
   * биты 12-15 индекс узора). Ленивый буфер: null до первой ядерки. Грязные
   * строки — как у trail (`min > max` → нечего грузить).
   */
  readonly falloutOwnerState: Uint16Array | null;
  readonly falloutOwnerDirtyRowMin: number;
  readonly falloutOwnerDirtyRowMax: number;
  // terron 27.08: какие ИМЕННО строки грязные (1 = грязная). Диапазон выше
  // остался как быстрое окно сканирования; заливаются только помеченные.
  readonly falloutOwnerDirtyRows: Uint8Array | null;

  // ── Derived (computed once by producer) ────────────────────────────────

  readonly playerStatus: ReadonlyMap<number, PlayerStatusData>;
  readonly relationMatrix: Uint8Array;
  readonly relationSize: number;
  /**
   * terron ПЕРФ (Р10.1): союзы/эмбарго/команды менялись в этом тике. Только
   * тогда матрица отношений пересобрана и её нужно грузить на GPU (иначе —
   * 1МБ fill + 1МБ texSubImage + ПОЛНОКАРТОЧНЫЙ пересчёт границ КАЖДЫЙ тик).
   */
  readonly relationsDirty: boolean;
  readonly allianceClusters: ReadonlyMap<number, number>;
  readonly nukeTelegraphs: NukeTelegraphData[];
  readonly attackRings: AttackRingInput[];
  /** True when structures changed this tick (added/removed/level change). */
  readonly structuresDirty: boolean;
  // terron 27.08: какие юниты изменились за тик (null = «не знаю, пересобери всё»).
  readonly changedUnitIds: readonly number[] | null;

  // ── Upload semantics ──────────────────────────────────────────────────

  /**
   * How tile data should reach the GPU:
   * - `"live"` — arrays are mutated in-place by shim each tick (zero-copy refs)
   * - `"copy"` — arrays may be swapped/reconstructed (renderer must copy)
   */
  readonly tileMode: "live" | "copy";
}
