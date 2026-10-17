/**
 * terron 14.10 ПАМЯТЬ: полноэкранный 2D-холст оверлея держит бэкбуфер
 * ширина×высота×DPR²×4 байта — на iPhone с DPR 3 это ~12 МБ на КАЖДЫЙ холст,
 * а контроллеров с таким холстом шесть. Раньше все они держали буфер весь
 * матч, даже когда их фича не используется (нет танков, мин, госта…), и ещё
 * чистили его каждый кадр. Здесь холст живёт полноразмерным только пока ему
 * есть что рисовать; в остальное время он 0×0 — браузер отдаёт память.
 */
export class OverlaySurface {
  private cssW = -1;
  private cssH = -1;

  /**
   * Подготовить холст к кадру.
   * @returns true — холст подогнан под экран, очищен, transform под DPR;
   *   false — рисовать нечего, холст ужат до 0×0.
   */
  prepare(
    canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
    active: boolean,
  ): boolean {
    if (!active) {
      if (canvas.width !== 0 || canvas.height !== 0) {
        canvas.width = 0;
        canvas.height = 0;
      }
      this.cssW = -1;
      this.cssH = -1;
      return false;
    }
    const dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w !== this.cssW || h !== this.cssH) {
      this.cssW = w;
      this.cssH = h;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return true;
  }
}
