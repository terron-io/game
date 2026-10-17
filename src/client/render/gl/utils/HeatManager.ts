/**
 * HeatManager — GPU-side fallout heat decay and transition detection.
 *
 * Extracted from FalloutBloomPass. Owns the heat ping-pong textures, the
 * previous-tile-state snapshot, and the combined transition+decay shader.
 *
 * Used by both FalloutBloomPass (bloom extract reads heat) and LightmapPass
 * (fallout light reads heat). Shared heat textures come from GPUResources.
 */

import { mapLayout, uploadMapRows } from "./MapLayout";
import type { RenderSettings } from "../RenderSettings";
import {
  createFullscreenQuad,
  createProgram,
  createTexture2D,
  shaderSrc,
} from "./GlUtils";
import { FALLOUT_BIT, TILE_DEFINES } from "./TileCodec";

import heatDecayFragSrc from "../shaders/fallout-bloom/heat-decay.frag.glsl?raw";
import fullscreenNoUvVertSrc from "../shaders/shared/fullscreen-no-uv.vert.glsl?raw";

export class HeatManager {
  private gl: WebGL2RenderingContext;
  private settings: RenderSettings;
  private mapW: number;
  private mapH: number;
  private tileTex: WebGLTexture;

  // Heat ping-pong (R8, per-tile: 255=fresh, decays toward 0)
  private heatTexA: WebGLTexture;
  private heatTexB: WebGLTexture;
  private heatFboA: WebGLFramebuffer;
  private heatFboB: WebGLFramebuffer;
  /** 0 = read A / write B, 1 = read B / write A */
  private heatCurrent = 0;

  // Previous tile state (R16UI) — GPU-side snapshot for transition detection
  private prevTileTex: WebGLTexture;
  private prevTileFbo: WebGLFramebuffer;
  private tileTexReadFbo: WebGLFramebuffer;
  /** True on first frame and after seek — blit tileTex→prevTileTex without transitions. */
  private needsPrevTileCopy = true;

  // Pending CPU → GPU writes
  private pendingDecay = 0;
  private pendingFullHeat: Uint8Array | null = null;
  /**
   * True when heat may be non-zero anywhere — gates the decay pass.
   * Set true on each game tick (shader may detect new fallout transitions).
   * Set false once accumulated decay since last activation exceeds 255 (fully drained).
   */
  private heatActive = false;
  /** Accumulated decay since heatActive was last set true. */
  private decayAccumulated = 0;

  // Decay program. terron ПЕРФ (04.10): собирается при ПЕРВОЙ ядерке
  // (ensureFullSize), а не на экране загрузки — до неё updateHeat не гоняется,
  // а синхронная компиляция стоила ~0.5 с сборки рендера (slow_renderer_build,
  // фаза «п:heatManager»). Шейдер в прогреве не участвует, поэтому был промахом.
  private decayProg: WebGLProgram | null = null;
  private uDecayMapSize: WebGLUniformLocation | null = null;
  private uDecayAmount: WebGLUniformLocation | null = null;

  // Geometry
  private quadVao: WebGLVertexArrayObject;

  constructor(
    gl: WebGL2RenderingContext,
    mapW: number,
    mapH: number,
    tileTex: WebGLTexture,
    heatTexA: WebGLTexture,
    heatTexB: WebGLTexture,
    settings: RenderSettings,
  ) {
    this.gl = gl;
    this.settings = settings;
    this.mapW = mapW;
    this.mapH = mapH;
    this.tileTex = tileTex;
    this.heatTexA = heatTexA;
    this.heatTexB = heatTexB;

    this.heatFboA = this.createFboFor(heatTexA);
    this.heatFboB = this.createFboFor(heatTexB);

    // Previous tile state texture (R16UI, for GPU transition detection).
    // terron ПЕРФ (память): 1×1-заглушка, полный размер — ensureFullSize()
    // при первой ядерке (вместе с heatA/B из GpuResources; итого 4 байта/px
    // фоллаут-цепочки не занимают память до первого взрыва).
    this.prevTileTex = createTexture2D(gl, {
      width: 1,
      height: 1,
      internalFormat: gl.R16UI,
      format: gl.RED_INTEGER,
      type: gl.UNSIGNED_SHORT,
      data: null,
      filter: gl.NEAREST,
    });
    this.prevTileFbo = this.createFboFor(this.prevTileTex);
    this.tileTexReadFbo = this.createFboFor(tileTex);

    this.quadVao = createFullscreenQuad(gl);
  }

  /**
   * terron 15.10: исходники программы распада — для прогрева в простое
   * (`GPURenderer.warmLazyPasses`). Без него первая ядерка в полёте собирала
   * шейдер синхронно прямо в ходе (perf_summary: «upload:rings» на iOS
   * p90 ≈ 590 мс). Текстуры по-прежнему разворачиваются только при ядерке.
   */
  static decayProgramSources(): readonly [string, string] {
    return [fullscreenNoUvVertSrc, shaderSrc(heatDecayFragSrc, TILE_DEFINES)];
  }

  /** Decay program (tile-space, combined transition + decay) — лениво. */
  private buildDecayProgram(): void {
    if (this.decayProg !== null) return;
    const gl = this.gl;
    const [vertSrc, fragSrc] = HeatManager.decayProgramSources();
    const prog = createProgram(gl, vertSrc, fragSrc);
    this.uDecayMapSize = gl.getUniformLocation(prog, "uMapSize");
    this.uDecayAmount = gl.getUniformLocation(prog, "uDecay");
    gl.useProgram(prog);
    gl.uniform1i(gl.getUniformLocation(prog, "uHeatTex"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "uTileTex"), 1);
    gl.uniform1i(gl.getUniformLocation(prog, "uPrevTileTex"), 2);
    this.decayProg = prog;
  }

  private createFboFor(tex: WebGLTexture): WebGLFramebuffer {
    const gl = this.gl;
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return fbo;
  }

  /** Current heat read texture. */
  private get heatReadTex(): WebGLTexture {
    return this.heatCurrent === 0 ? this.heatTexA : this.heatTexB;
  }
  private get heatWriteFbo(): WebGLFramebuffer {
    return this.heatCurrent === 0 ? this.heatFboB : this.heatFboA;
  }
  private swapHeat(): void {
    this.heatCurrent = 1 - this.heatCurrent;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  // terron ПЕРФ (память): вся фоллаут-цепочка (heatA/B R8 + prevTileTex R16UI =
  // 4 байта/px) живёт 1×1-заглушками до ПЕРВОЙ ядерки. Читатели (bloom extract,
  // lightmap) сэмплят нулевую 1×1 → свечения нет, что и корректно. Заодно до
  // первого взрыва не гоняется полнокарточный decay-пасс каждый тик.
  private fullSize = false;

  /** Развёрнута ли heat-цепочка (для дешёвых внешних гейтов, Р10.2). */
  isFullSize(): boolean {
    return this.fullSize;
  }

  /** Развернуть heat-текстуры в полный размер (идемпотентно; первая ядерка). */
  ensureFullSize(): void {
    if (this.fullSize) return;
    this.buildDecayProgram();
    this.fullSize = true;
    const gl = this.gl;
    const resize = (
      tex: WebGLTexture,
      internalFormat: number,
      format: number,
      type: number,
    ) => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        internalFormat,
        mapLayout().texW, // terron 14.10: раскладка карты (MapLayout.ts)
        mapLayout().texH,
        0,
        format,
        type,
        null,
      );
    };
    resize(this.heatTexA, gl.R8, gl.RED, gl.UNSIGNED_BYTE);
    resize(this.heatTexB, gl.R8, gl.RED, gl.UNSIGNED_BYTE);
    resize(this.prevTileTex, gl.R16UI, gl.RED_INTEGER, gl.UNSIGNED_SHORT);
    this.needsPrevTileCopy = true;
    this.heatCurrent = 0;
    this.pendingDecay = 0;
    this.decayAccumulated = 0;
  }

  /** Current heat texture for reading (bloom extract and lightmap). */
  getHeatTex(): WebGLTexture {
    return this.heatReadTex;
  }

  /**
   * terron ПЕРФ (Р8): есть ли смысл гонять fallout-bloom (4 фулскрин-пасса на
   * кадр)? До первой ядерки цепочка спит (fullSize=false) — блум не рисуем.
   */
  bloomActive(): boolean {
    return this.fullSize && this.heatActive;
  }

  /**
   * Run GPU heat update: detect fallout-bit transitions, apply decay,
   * then snapshot tileTex → prevTileTex.
   *
   * Call once per frame after tile texture is flushed to GPU.
   */
  updateHeat(): void {
    if (!this.fullSize) return; // ядерок ещё не было — фоллаут-цепочка спит
    const gl = this.gl;
    const mw = this.mapW;
    const mh = this.mapH;

    // 1. Upload reconstructed heat on seek
    if (this.pendingFullHeat) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.heatReadTex);
      uploadMapRows(
        gl,
        0,
        mh - 1,
        gl.RED,
        gl.UNSIGNED_BYTE,
        this.pendingFullHeat,
      );
      this.pendingFullHeat = null;
    }

    // 2. First frame / seek: copy tileTex → prevTileTex, skip transitions
    if (this.needsPrevTileCopy) {
      this.blitTileToPrev();
      this.needsPrevTileCopy = false;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return;
    }

    // 3. Skip decay pass when nothing to do — no pending decay and heat already settled.
    // Still blit tileTex→prevTileTex when a tick fired (pendingDecay > 0) so transition
    // detection stays accurate if heat activates later.
    if (!this.heatActive && this.pendingDecay === 0) return;
    if (!this.heatActive) {
      // Tick fired but no heat — just keep prevTileTex in sync and bail.
      this.blitTileToPrev();
      this.pendingDecay = 0;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return;
    }

    // 4. Combined transition detection + decay (GPU ping-pong)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.heatWriteFbo);
    gl.viewport(0, 0, mapLayout().texW, mapLayout().texH);
    gl.disable(gl.BLEND);

    gl.useProgram(this.decayProg);
    gl.uniform2f(this.uDecayMapSize, mw, mh);
    gl.uniform1f(this.uDecayAmount, this.pendingDecay);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.heatReadTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.prevTileTex);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    this.swapHeat();
    this.decayAccumulated += this.pendingDecay;
    if (this.decayAccumulated >= 255) this.heatActive = false;
    this.pendingDecay = 0;

    // 5. Snapshot current tileTex → prevTileTex for next frame
    this.blitTileToPrev();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** GPU blit: tileTex → prevTileTex (R16UI, NEAREST). */
  private blitTileToPrev(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.tileTexReadFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.prevTileFbo);
    gl.blitFramebuffer(
      0,
      0,
      mapLayout().texW,
      mapLayout().texH,
      0,
      0,
      mapLayout().texW,
      mapLayout().texH,
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST,
    );
  }

  /**
   * Reset heat state on seek. Reconstructs heat from nuke history and
   * masks out recaptured tiles.
   */
  resetForSeek(
    tileState: Uint16Array,
    nukeEvents?: Array<{ tick: number; tiles: number[] }>,
    currentTick?: number,
  ): void {
    let hasHeat = false;
    if (nukeEvents && nukeEvents.length > 0 && currentTick !== undefined) {
      // Реконнект/сик в матч, где ядерки уже летали → нужна полная цепочка.
      this.ensureFullSize();
      const heat = this.reconstructHeat(nukeEvents, currentTick);
      this.maskHeat(heat, tileState);
      this.pendingFullHeat = heat;
      hasHeat = heat.some((v) => v > 0);
    } else if (this.fullSize) {
      this.pendingFullHeat = new Uint8Array(this.mapW * this.mapH);
    } else {
      // Цепочка ещё спит (1×1) — полноразмерный нулевой аплоад не нужен.
      this.pendingFullHeat = null;
    }
    this.pendingDecay = 0;
    this.decayAccumulated = 0;
    this.heatActive = hasHeat;
    this.needsPrevTileCopy = true;
  }

  /** Accumulate heat decay for one game tick. */
  decayHeat(): void {
    if (!this.fullSize) return; // до первой ядерки греть нечего
    this.pendingDecay += this.settings.falloutBloom.heatDecayPerTick;
    // A tick fired — the shader may detect new fallout transitions, so heat is potentially active.
    if (!this.heatActive) {
      this.heatActive = true;
      this.decayAccumulated = 0;
    }
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private reconstructHeat(
    nukeEvents: Array<{ tick: number; tiles: number[] }>,
    currentTick: number,
  ): Uint8Array {
    const heat = new Uint8Array(this.mapW * this.mapH);
    const decay = this.settings.falloutBloom.heatDecayPerTick;
    for (const evt of nukeEvents) {
      if (evt.tick > currentTick) continue;
      const elapsed = currentTick - evt.tick;
      const h = Math.round(255 - elapsed * decay);
      if (h <= 0) continue;
      for (const ref of evt.tiles) {
        if (heat[ref] < h) heat[ref] = h;
      }
    }
    return heat;
  }

  private maskHeat(heat: Uint8Array, tileState: Uint16Array): void {
    for (let i = 0; i < heat.length; i++) {
      if (heat[i] > 0 && (tileState[i] & FALLOUT_BIT) === 0) {
        heat[i] = 0;
      }
    }
  }

  dispose(): void {
    const gl = this.gl;
    if (this.decayProg !== null) gl.deleteProgram(this.decayProg);
    gl.deleteFramebuffer(this.heatFboA);
    gl.deleteFramebuffer(this.heatFboB);
    gl.deleteFramebuffer(this.prevTileFbo);
    gl.deleteFramebuffer(this.tileTexReadFbo);
    gl.deleteTexture(this.prevTileTex);
    gl.deleteVertexArray(this.quadVao);
  }
}
