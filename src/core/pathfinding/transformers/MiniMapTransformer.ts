import { GameMap, TileRef } from "../../game/GameMap";
import { PathFinder } from "../types";

export class MiniMapTransformer implements PathFinder<number> {
  constructor(
    private inner: PathFinder<number>,
    private map: GameMap,
    private miniMap: GameMap,
  ) {}

  findPath(from: TileRef | TileRef[], to: TileRef): TileRef[] | null {
    // Convert game coords → minimap coords (supports multi-source)
    const fromArray = Array.isArray(from) ? from : [from];
    const miniFromArray = fromArray.map((f) =>
      this.miniMap.ref(
        Math.floor(this.map.x(f) / 2),
        Math.floor(this.map.y(f) / 2),
      ),
    );
    const miniFrom =
      miniFromArray.length === 1 ? miniFromArray[0] : miniFromArray;

    const miniTo = this.miniMap.ref(
      Math.floor(this.map.x(to) / 2),
      Math.floor(this.map.y(to) / 2),
    );

    // Search on minimap
    const path = this.inner.findPath(miniFrom, miniTo);
    if (!path || path.length === 0) {
      return null;
    }

    // terron 14.10 ПАМЯТЬ: раньше каждая точка пути становилась объектом Cell,
    // путь копировался 3–4 раза (Cell → масштаб → сглаживание → ref) — ~5 % всего
    // мусора симуляции (у каждого корабля и десанта). Теперь всё на номерах
    // клеток. Арифметика та же (Math.round по тем же шагам), map.ref по тем же
    // координатам — путь байт-в-байт прежний.
    const upscaledPath = this.upscalePath(path);
    let refFrom: TileRef | undefined;
    if (Array.isArray(from)) {
      if (upscaledPath.length > 0) {
        const pathStart = upscaledPath[0];
        const sx = this.map.x(pathStart);
        const sy = this.map.y(pathStart);
        let minDist = Infinity;
        for (const f of from) {
          const fx = this.map.x(f);
          const fy = this.map.y(f);
          const dist = Math.abs(fx - sx) + Math.abs(fy - sy);
          if (dist < minDist) {
            minDist = dist;
            refFrom = this.map.ref(fx, fy);
          }
        }
      }
    } else {
      refFrom = this.map.ref(this.map.x(from), this.map.y(from));
    }
    const refTo = this.map.ref(this.map.x(to), this.map.y(to));
    return this.fixExtremes(upscaledPath, refTo, refFrom);
  }

  /** Путь мини-карты (refs) → сглаженный путь полной карты (refs), масштаб ×2. */
  private upscalePath(path: TileRef[], scaleFactor: number = 2): TileRef[] {
    const smoothPath: TileRef[] = [];
    const mini = this.miniMap;
    const n = path.length;
    for (let i = 0; i < n - 1; i++) {
      const cx = mini.x(path[i]) * scaleFactor;
      const cy = mini.y(path[i]) * scaleFactor;
      const nx = mini.x(path[i + 1]) * scaleFactor;
      const ny = mini.y(path[i + 1]) * scaleFactor;

      smoothPath.push(this.map.ref(cx, cy));

      const dx = nx - cx;
      const dy = ny - cy;
      const steps = Math.max(Math.abs(dx), Math.abs(dy));
      for (let step = 1; step < steps; step++) {
        smoothPath.push(
          this.map.ref(
            Math.round(cx + (dx * step) / steps),
            Math.round(cy + (dy * step) / steps),
          ),
        );
      }
    }
    if (n > 0) {
      smoothPath.push(
        this.map.ref(mini.x(path[n - 1]) * scaleFactor, mini.y(path[n - 1]) * scaleFactor),
      );
    }
    return smoothPath;
  }

  private fixExtremes(
    upscaled: TileRef[],
    dst: TileRef,
    src?: TileRef,
  ): TileRef[] {
    if (src !== undefined) {
      const srcIndex = upscaled.indexOf(src);
      if (srcIndex === -1) {
        upscaled.unshift(src);
      } else if (srcIndex !== 0) {
        upscaled = upscaled.slice(srcIndex);
      }
    }

    const dstIndex = upscaled.indexOf(dst);
    if (dstIndex === -1) {
      upscaled.push(dst);
    } else if (dstIndex !== upscaled.length - 1) {
      upscaled = upscaled.slice(0, dstIndex + 1);
    }
    return upscaled;
  }
}
