import { colord } from "colord";
import { assetUrl } from "../core/AssetUrls";
import { UserSettings } from "../core/game/UserSettings";
import { SKIN_DIM } from "./render/gl/passes/SkinAtlasArray";

// terron: ЕДИНЫЙ рендерер превью скина — как в игре. Карта + наша территория,
// окружённая соседями ВПЛОТНУЮ (общие границы), залитая скином по режиму.
// Используется ВЕЗДЕ (редактор скинов, магазин, «мои скины») — один метод, один вид.
//
// renderSkinPreview({skinUrl, mode, dim, tileTiles}) → data-URL картинки превью.
//   mode: 1 фикс(clamp) · 2 стретч(cover) · 3 тайл(fract) · 4 статичный · 0 штамп
//   dim: 0..1 (видимость скина) · tileTiles: масштаб тайла (как uSkinTileTiles)
//
// terron 06.10 (репорт владельца «превью не такое, как в игре»): превью раньше
// рисовало территорию НЕПРОЗРАЧНОЙ поверх сжатой в окошко карты Африки, гладкими
// дольками, а границу — затемнённым скином. В игре всё иначе, и теперь превью
// повторяет territory.frag.glsl + Renderer.drawBaseLayer буквально:
//   • заливка территории (вместе со скином) рисуется с альфой 150/255 ПОВЕРХ
//     рельефа (WebGLFrameBuilder.writePaletteEntry) — рельеф просвечивает;
//   • рельеф — настоящий кусок карты в ИГРОВОМ масштабе (тайл = тайл), а не вся
//     Африка, ужатая в 148 тайлов; вода территорией не занимается;
//   • владение по ТАЙЛАМ (край территории ступенькой, как в игре), а скин
//     семплится по непрерывной координате (как vWorldPos в шейдере);
//   • граница = непрозрачный цвет ИГРОКА, затемнённый на 12.5% (PastelTheme.
//     borderColor), толщиной в тайл — скин под границу не заходит;
//   • «истинные цвета» (настройка, по умолчанию ВКЛ) → «видимость» не действует,
//     как и в игре (uSkinTrueColor);
//   • статичный режим (4) растягивает картинку на ВСЮ карту (D от uMapSize), так
//     что на своей территории виден лишь её кусок — ровно как в матче;
//   • атлас 1024×1024 (SKIN_DIM) с той же впиской, что SkinAtlasArray.
// Геометрия (сиды фиксированы) статична → считается один раз и кешируется; при
// таскании слайдеров пересчитывается только заливка скином.

// Логическая сетка в ТАЙЛАХ (окно камеры). Рендерим SS пикселей на тайл.
const LW = 148;
const LH = 66;
const SS = 4;
const OW = LW * SS;
const OH = LH * SS;

// Рельеф: кусок карты Африки (берег Гвинейского залива) в игровом масштабе.
// Размер карты — из resources/maps/africa/manifest.json, он же «uMapSize» для
// статичного режима. Миниатюра карты нарисована той же палитрой, что игра.
const MAP_W = 1948;
const MAP_H = 2032;
const CROP_X = 234; // левый верхний тайл окна на карте
const CROP_Y = 870;

// Альфа заливки территории в игре (WebGLFrameBuilder.writePaletteEntry).
const FILL_ALPHA = 150 / 255;

const PLAYER_COLOR = [0xca, 0xa8, 0x6f]; // базовый цвет территории игрока
// палитра соседей (разные цвета — чтобы видеть контраст границ). Песочных нет:
// их граница сливалась с границей игрока, и не видно было, где кончается своя зона.
const NEI_COLORS = [
  [0x7f, 0xa8, 0xd0],
  [0xcf, 0x90, 0x90],
  [0x97, 0xc4, 0x8a],
  [0xd6, 0x9c, 0xc4],
  [0xb0, 0x90, 0xcc],
  [0x86, 0xc6, 0xc0],
  [0x9a, 0xa6, 0xd8],
];

// PastelTheme.borderColor = territoryColor.darken(0.125) — тот же colord.
function borderOf(c: number[]): number[] {
  const r = colord({ r: c[0], g: c[1], b: c[2] }).darken(0.125).toRgb();
  return [r.r, r.g, r.b];
}
const PLAYER_BORDER = borderOf(PLAYER_COLOR);
const NEI_BORDERS = NEI_COLORS.map(borderOf);

// сиды (логические координаты): игрок в центре + кольцо соседей со всех сторон,
// чтобы у игрока была граница с каждой стороны. Игроку больший вес → крупнее.
const PCX = 74;
const PCY = 33;
const BASE_SEEDS: { x: number; y: number; w2: number }[] = [
  { x: PCX, y: PCY, w2: 1.5 * 1.5 }, // 0 = игрок
  { x: 30, y: 15, w2: 1 },
  { x: 74, y: 11, w2: 1 },
  { x: 118, y: 16, w2: 1 },
  { x: 124, y: 44, w2: 1 },
  { x: 96, y: 57, w2: 1 },
  { x: 50, y: 57, w2: 1 },
  { x: 24, y: 45, w2: 1 },
];

// позиции сидов с детерминированным дрожанием по сиду рандома (для ⟳-разнообразия).
// игрока (i=0) почти не двигаем — он должен оставаться в центре.
function seedsFor(seed: number): { x: number; y: number; w2: number }[] {
  return BASE_SEEDS.map((s, i) => {
    if (i === 0) return s;
    const j = seed * 1.7 + i * 2.3;
    return {
      x: s.x + Math.sin(j) * 9,
      y: s.y + Math.cos(j * 1.31 + 1.1) * 6,
      w2: s.w2 * (0.85 + 0.3 * (0.5 + 0.5 * Math.sin(j * 0.7))),
    };
  });
}

// доменный варп: смещаем координату псевдо-шумом → границы становятся
// волнистыми и органичными (как пиксельные территории в игре, а не ровные дольки).
function warp(lx: number, ly: number, seed: number): [number, number] {
  const s = seed * 1.3;
  const nx =
    Math.sin(lx * 0.17 + ly * 0.05 + s) * 5.5 +
    Math.sin(ly * 0.31 - s * 1.7) * 3;
  const ny =
    Math.cos(ly * 0.19 - lx * 0.06 - s * 0.8) * 5 +
    Math.cos(lx * 0.29 + s * 1.3) * 2.5;
  return [lx + nx, ly + ny];
}

// занятая часть суши: эллипс с волнистым краем; за ним — ничейная земля
function inClaimed(x: number, y: number): boolean {
  const dx = (x - PCX) / 71;
  const dy = (y - PCY) / 31;
  const a = Math.atan2(y - PCY, x - PCX);
  const wob = 0.92 + 0.1 * Math.sin(a * 3 + 0.6) + 0.05 * Math.sin(a * 5 + 2);
  return dx * dx + dy * dy < wob * wob;
}

// ближайший сид (взвешенно) по варп-координате: индекс сида или -1 (ничейное)
function ownerAt(
  lx: number,
  ly: number,
  seeds: { x: number; y: number; w2: number }[],
  seed: number,
): number {
  const [wx, wy] = warp(lx, ly, seed);
  if (!inClaimed(wx, wy)) return -1;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    const dx = wx - s.x;
    const dy = wy - s.y;
    const d = (dx * dx + dy * dy) / s.w2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

// ── рельеф ──
interface Terrain {
  bg: Uint8ClampedArray; // OW×OH RGBA — рельеф окна
  water: Uint8Array; // LW×LH: 1 = вода (территорией не занимается)
}
let terrain: Terrain | null = null;
let terrainLoading: Promise<Terrain | null> | null = null;

function getTerrain(): Promise<Terrain | null> {
  if (terrain) return Promise.resolve(terrain);
  terrainLoading ??= loadImg(assetUrl("maps/africa/thumbnail.webp")).then(
    (im) => {
      if (!im || !im.naturalWidth) return null;
      // миниатюра меньше карты: пересчёт тайлы → пиксели миниатюры
      const kx = im.naturalWidth / MAP_W;
      const ky = im.naturalHeight / MAP_H;
      const cv = document.createElement("canvas");
      cv.width = OW;
      cv.height = OH;
      const ctx = cv.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(
        im,
        CROP_X * kx,
        CROP_Y * ky,
        LW * kx,
        LH * ky,
        0,
        0,
        OW,
        OH,
      );
      const bg = ctx.getImageData(0, 0, OW, OH).data;
      // маска воды по центру каждого тайла (вода в палитре — явно синяя)
      const water = new Uint8Array(LW * LH);
      for (let ty = 0; ty < LH; ty++)
        for (let tx = 0; tx < LW; tx++) {
          const p = ((ty * SS + (SS >> 1)) * OW + tx * SS + (SS >> 1)) * 4;
          const r = bg[p];
          const g = bg[p + 1];
          const b = bg[p + 2];
          if (b > r + 30 && b >= g) water[ty * LW + tx] = 1;
        }
      terrain = { bg, water };
      return terrain;
    },
  );
  return terrainLoading;
}

// ── геометрия владения (по тайлам) ──
interface Geo {
  ownT: Int8Array; // LW×LH владелец тайла: -1 ничейное/вода, 0 игрок, 1..N сосед
  borderT: Uint8Array; // LW×LH 1 = пограничный тайл
  own: Int8Array; // OW×OH то же по пикселям (для ховера)
  // AABB территории игрока в тайлах окна (max — ВКЛЮЧАЯ дальний тайл, +1 как
  // TerritoryPass.computeAllBBoxes)
  mnx: number;
  mny: number;
  mxx: number;
  mxy: number;
}
let geoCache: { seed: number; withWater: boolean; geo: Geo } | null = null;

function getGeo(seed: number): Geo {
  const water = terrain?.water ?? null;
  if (
    geoCache &&
    geoCache.seed === seed &&
    geoCache.withWater === (water !== null)
  )
    return geoCache.geo;
  const seeds = seedsFor(seed);
  const ownT = new Int8Array(LW * LH);
  let mnx = Infinity;
  let mny = Infinity;
  let mxx = -Infinity;
  let mxy = -Infinity;
  for (let ty = 0; ty < LH; ty++)
    for (let tx = 0; tx < LW; tx++) {
      const i = ty * LW + tx;
      const o =
        water && water[i] ? -1 : ownerAt(tx + 0.5, ty + 0.5, seeds, seed);
      ownT[i] = o;
      if (o === 0) {
        if (tx < mnx) mnx = tx;
        if (tx + 1 > mxx) mxx = tx + 1;
        if (ty < mny) mny = ty;
        if (ty + 1 > mxy) mxy = ty + 1;
      }
    }
  // граница: у тайла есть сосед по 4 сторонам с другим владельцем (край окна
  // границей не считаем — территория продолжается за кадром)
  const borderT = new Uint8Array(LW * LH);
  for (let ty = 0; ty < LH; ty++)
    for (let tx = 0; tx < LW; tx++) {
      const i = ty * LW + tx;
      const o = ownT[i];
      if (o < 0) continue;
      if (
        (tx > 0 && ownT[i - 1] !== o) ||
        (tx < LW - 1 && ownT[i + 1] !== o) ||
        (ty > 0 && ownT[i - LW] !== o) ||
        (ty < LH - 1 && ownT[i + LW] !== o)
      )
        borderT[i] = 1;
    }
  const own = new Int8Array(OW * OH);
  for (let oy = 0; oy < OH; oy++) {
    const row = ((oy / SS) | 0) * LW;
    for (let ox = 0; ox < OW; ox++)
      own[oy * OW + ox] = ownT[row + ((ox / SS) | 0)];
  }
  const geo: Geo = { ownT, borderT, own, mnx, mny, mxx, mxy };
  geoCache = { seed, withWater: water !== null, geo };
  return geo;
}

// карта владельцев для ховера по зонам (как в игре): owners[y*ow+x] = -1 ничейное,
// 0 игрок, 1..N сосед. Размер ow×oh. Геометрия кеширована — дёшево.
export function getPreviewGeo(seed = 0): {
  owners: Int8Array;
  ow: number;
  oh: number;
} {
  return { owners: getGeo(seed).own, ow: OW, oh: OH };
}

const imgCache = new Map<string, Promise<HTMLImageElement | null>>();

function loadImg(src: string): Promise<HTMLImageElement | null> {
  let p = imgCache.get(src);
  if (!p) {
    p = new Promise((res) => {
      const im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = src;
    });
    imgCache.set(src, p);
    // data-URL черновика меняется на каждый сдвиг ползунка — не копим их
    if (imgCache.size > 24) {
      const first = imgCache.keys().next().value;
      if (first !== undefined) imgCache.delete(first);
    }
  }
  return p;
}

// ── слой атласа: картинка, вписанная в SKIN_DIM² ровно как SkinAtlasArray ──
// stretch — режимы 1/2/3, contain (letterbox) — 4, cover — 0 (штамп).
type Fit = "stretch" | "contain" | "cover";
function fitFor(mode: number): Fit {
  if (mode === 1 || mode === 2 || mode === 3) return "stretch";
  if (mode === 4) return "contain";
  return "cover";
}
const layerCache = new Map<string, Uint8ClampedArray>();

function atlasLayer(
  img: HTMLImageElement,
  key: string,
  fit: Fit,
): Uint8ClampedArray | null {
  const ck = `${fit}|${key}`;
  const hit = layerCache.get(ck);
  if (hit) return hit;
  const cv = document.createElement("canvas");
  cv.width = SKIN_DIM;
  cv.height = SKIN_DIM;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  if (fit === "stretch") {
    ctx.drawImage(img, 0, 0, SKIN_DIM, SKIN_DIM);
  } else {
    const sc = (fit === "contain" ? Math.min : Math.max)(
      SKIN_DIM / img.naturalWidth,
      SKIN_DIM / img.naturalHeight,
    );
    const w = (img.naturalWidth * sc) | 0;
    const h = (img.naturalHeight * sc) | 0;
    ctx.drawImage(
      img,
      ((SKIN_DIM - w) / 2) | 0,
      ((SKIN_DIM - h) / 2) | 0,
      w,
      h,
    );
  }
  const data = ctx.getImageData(0, 0, SKIN_DIM, SKIN_DIM).data;
  layerCache.set(ck, data);
  // слой = 4 МБ; держим пару последних (ползунки фильтров дают новые url)
  while (layerCache.size > 3) {
    const first = layerCache.keys().next().value;
    if (first === undefined) break;
    layerCache.delete(first);
  }
  return data;
}

/** Настройка «истинные цвета скина» текущего игрока (по умолчанию ВКЛ). */
export function skinTrueColorsOn(): boolean {
  try {
    return new UserSettings().skinTrueColors();
  } catch {
    return true;
  }
}

export async function renderSkinPreview(opts: {
  skinUrl: string;
  mode: number;
  dim: number;
  tileTiles: number;
  seed?: number;
  /** «истинные цвета»; по умолчанию — из настроек игрока, как в матче */
  trueColor?: boolean;
}): Promise<string> {
  const [img, ter] = await Promise.all([loadImg(opts.skinUrl), getTerrain()]);
  if (!img || !img.naturalWidth) return "";
  const layer = atlasLayer(img, opts.skinUrl, fitFor(opts.mode));
  if (!layer) return "";

  const cv = document.createElement("canvas");
  cv.width = OW;
  cv.height = OH;
  const ctx = cv.getContext("2d");
  if (!ctx) return "";
  const out = ctx.createImageData(OW, OH);
  const od = out.data;
  if (ter) od.set(ter.bg);
  else
    for (let i = 0; i < od.length; i += 4) {
      od[i] = 0x5e;
      od[i + 1] = 0x7f;
      od[i + 2] = 0xa3;
      od[i + 3] = 255;
    }

  const { ownT, borderT, mnx, mny, mxx, mxy } = getGeo(opts.seed ?? 0);
  const mode = opts.mode;
  const aspect = img.naturalWidth / img.naturalHeight || 1; // imgW/imgH
  const trueColor = opts.trueColor ?? skinTrueColorsOn();
  // как в шейдере: dim 0/неуст. → 1; «истинные цвета» → dim не действует
  const dim = trueColor ? 1 : opts.dim > 0.001 ? opts.dim : 1;
  const t = Math.max(1, opts.tileTiles);
  // якорь = тайл спавна (центр игрока) в МИРОВЫХ координатах
  const ax = CROP_X + PCX;
  const ay = CROP_Y + PCY;
  // mode 2: прямоугольник истинных пропорций, покрывающий AABB зоны
  const zw = Math.max(mxx - mnx, 1);
  const zh = Math.max(mxy - mny, 1);
  const za = zw / zh;
  const rw = aspect >= za ? zh * aspect : zw;
  const rh = aspect >= za ? zh : zw / aspect;
  const zcx = CROP_X + (mnx + mxx) / 2;
  const zcy = CROP_Y + (mny + mxy) / 2;
  // mode 4: квадрат-контейнер, вписанный в КАРТУ
  const D =
    aspect >= 1
      ? Math.min(MAP_W, MAP_H * aspect)
      : Math.min(MAP_H, MAP_W / aspect);

  const A = FILL_ALPHA;
  for (let oy = 0; oy < OH; oy++) {
    const ty = (oy / SS) | 0;
    const wy = CROP_Y + (oy + 0.5) / SS; // непрерывная мировая координата
    for (let ox = 0; ox < OW; ox++) {
      const tx = (ox / SS) | 0;
      const ti = ty * LW + tx;
      const o = ownT[ti];
      if (o < 0) continue; // ничейная земля/вода — рельеф как есть
      const po = (oy * OW + ox) * 4;
      if (borderT[ti]) {
        // граница — непрозрачный цвет владельца, затемнённый (скин не заходит)
        const bc =
          o === 0 ? PLAYER_BORDER : NEI_BORDERS[(o - 1) % NEI_BORDERS.length];
        od[po] = bc[0];
        od[po + 1] = bc[1];
        od[po + 2] = bc[2];
        continue;
      }
      let r: number;
      let g: number;
      let b: number;
      if (o === 0) {
        r = PLAYER_COLOR[0];
        g = PLAYER_COLOR[1];
        b = PLAYER_COLOR[2];
        const wx = CROP_X + (ox + 0.5) / SS;
        let u: number;
        let v: number;
        let inB = true;
        if (mode === 1 || mode === 3) {
          u = (wx - ax) / t;
          v = ((wy - ay) * aspect) / t;
        } else if (mode === 2) {
          u = (wx - zcx) / rw + 0.5;
          v = (wy - zcy) / rh + 0.5;
        } else if (mode === 4) {
          u = (wx - (ax - D / 2)) / D;
          v = (wy - (ay - D / 2)) / D;
          inB = u >= 0 && u <= 1 && v >= 0 && v <= 1;
        } else {
          u = (wx - ax) / SKIN_DIM + 0.5;
          v = (wy - ay) / SKIN_DIM + 0.5;
          inB = u >= 0 && u <= 1 && v >= 0 && v <= 1;
        }
        if (inB) {
          // REPEAT-обёртка атласа (тайл бесшовный), ближайший тексель
          let sx = Math.floor(u * SKIN_DIM) % SKIN_DIM;
          let sy = Math.floor(v * SKIN_DIM) % SKIN_DIM;
          if (sx < 0) sx += SKIN_DIM;
          if (sy < 0) sy += SKIN_DIM;
          const si = (sy * SKIN_DIM + sx) * 4;
          const sa = (layer[si + 3] / 255) * dim;
          if (sa > 0) {
            r += (layer[si] - r) * sa;
            g += (layer[si + 1] - g) * sa;
            b += (layer[si + 2] - b) * sa;
          }
        }
      } else {
        const c = NEI_COLORS[(o - 1) % NEI_COLORS.length];
        r = c[0];
        g = c[1];
        b = c[2];
      }
      // заливка поверх рельефа с игровой альфой — рельеф просвечивает
      od[po] = od[po] + (r - od[po]) * A;
      od[po + 1] = od[po + 1] + (g - od[po + 1]) * A;
      od[po + 2] = od[po + 2] + (b - od[po + 2]) * A;
    }
  }

  ctx.putImageData(out, 0, 0);
  return cv.toDataURL();
}
