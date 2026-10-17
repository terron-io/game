// terron 14.10: «СКЛАДЫВАНИЕ» ТЕКСТУР РАЗМЕРОМ С КАРТУ.
//
// Текстуры карты (рельеф, владельцы тайлов, границы, туман, пепел, рельсы…)
// создаются ровно W×H. У части телефонов MAX_TEXTURE_SIZE = 4096 (по телеметрии
// окна ошибки ~9 % отчётов), а у нас есть карты шире: Амазонка 5536, Проход
// 6000, Миссисипи 4200 в высоту, гигантская карта мира 4108. texImage2D такой
// текстуры падает с INVALID_VALUE, текстура остаётся пустой, всё читается как
// нули — и карта рисуется сплошной водой (репорт Smart 13.10, Амазонка).
//
// Лечение — хранить карту ЛИНЕЙНО: тайл (x, y) лежит в тексели с номером
// i = y·W + x, а текстура имеет ширину texW ≤ лимита. Когда карта влезает,
// texW = W и раскладка ТОЖДЕСТВЕННА прежней — обычные карты не меняются ни в
// одном байте. Те же типизированные массивы (длиной W·H, порядок y·W+x) годятся
// как данные текстуры без перекладки: меняется только разбиение на строки.
//
// В шейдерах: mapTx(p) — тайл → тексель, txMap(t) — тексель → тайл. Функции
// дописываются в каждый шейдер при компиляции (withMapLayout в GlUtils).

export interface MapLayout {
  mapW: number;
  mapH: number;
  texW: number;
  texH: number;
  folded: boolean;
}

/** Раскладка для карты W×H при лимите текстуры maxTex. */
export function computeMapLayout(
  mapW: number,
  mapH: number,
  maxTex: number,
): MapLayout {
  if (mapW <= maxTex && mapH <= maxTex) {
    return { mapW, mapH, texW: mapW, texH: mapH, folded: false };
  }
  const total = mapW * mapH;
  // Почти квадрат: меньше пустого хвоста и обе стороны далеко от лимита.
  // Ширина кратна 4: строки 1-байтовых текстур выровнены под UNPACK_ALIGNMENT=4.
  let texW = Math.min(maxTex, Math.ceil(Math.sqrt(total) / 4) * 4);
  const texH = Math.ceil(total / texW);
  if (texH > maxTex) texW = maxTex; // карта больше maxTex² — дальше не влезет никак
  return {
    mapW,
    mapH,
    texW,
    texH: Math.ceil(total / texW),
    folded: true,
  };
}

let current: MapLayout = {
  mapW: 1,
  mapH: 1,
  texW: 1,
  texH: 1,
  folded: false,
};

export function setMapLayout(l: MapLayout): void {
  current = l;
}

export function mapLayout(): MapLayout {
  return current;
}

/** Тайл → тексель (CPU-зеркало mapTx из шейдера). */
export function tileTexel(x: number, y: number): [number, number] {
  const l = current;
  if (!l.folded) return [x, y];
  const i = y * l.mapW + x;
  return [i % l.texW, Math.floor(i / l.texW)];
}

/**
 * GLSL-пролог для текущей раскладки (дописывается сразу после #version, ДО
 * precision-объявлений — поэтому у всех float-типов явный highp):
 *   MAP_SZ / TEX_SZ — размер карты в тайлах и текстуры карты в текселях;
 *   mapTx(тайл) → тексель, txMap(тексель) → тайл, txInMap(тексель) — не хвост;
 *   tileClip(тайл) — clip-координаты точки-штампа в FBO размером с карту;
 *   uvTile(uv) — тайл под UV квадрата карты (как texture() с NEAREST);
 *   MAP_FOLDED — define, только у сложенной раскладки.
 */
export function mapLayoutGlsl(l: MapLayout = current): string {
  const W = l.mapW;
  const H = l.mapH;
  const TW = l.texW;
  const N = l.mapW * l.mapH;
  let g =
    `const ivec2 MAP_SZ = ivec2(${W}, ${H});\n` +
    `const ivec2 TEX_SZ = ivec2(${TW}, ${l.texH});\n`;
  if (!l.folded) {
    g +=
      "ivec2 mapTx(ivec2 p) { return p; }\n" +
      "ivec2 txMap(ivec2 t) { return t; }\n" +
      "bool txInMap(ivec2 t) { return true; }\n" +
      `highp vec2 tileClip(highp vec2 tile) { return (tile + 0.5) / vec2(${W}.0, ${H}.0) * 2.0 - 1.0; }\n`;
  } else {
    g +=
      `ivec2 mapTx(ivec2 p) { highp int y = p.y; highp int i = y * ${W} + p.x; return ivec2(i - (i / ${TW}) * ${TW}, i / ${TW}); }\n` +
      `ivec2 txMap(ivec2 t) { highp int y = t.y; highp int i = y * ${TW} + t.x; return ivec2(i - (i / ${W}) * ${W}, i / ${W}); }\n` +
      `bool txInMap(ivec2 t) { highp int y = t.y; return y * ${TW} + t.x < ${N}; }\n` +
      `highp vec2 tileClip(highp vec2 tile) { highp vec2 t = vec2(mapTx(ivec2(floor(tile)))); return (t + 0.5) / vec2(${TW}.0, ${l.texH}.0) * 2.0 - 1.0; }\n` +
      // Линейная фильтрация рвётся на стыках рядов — шейдеры, что читают
      // карту через texture(), под этим флагом фильтруют вручную.
      "#define MAP_FOLDED 1\n";
  }
  g += `ivec2 uvTile(highp vec2 uv) { return clamp(ivec2(floor(uv * vec2(${W}.0, ${H}.0))), ivec2(0), ivec2(${W - 1}, ${H - 1})); }\n`;
  return g;
}

/**
 * Залить в текстуру карты логические строки y0..y1 (включительно) из
 * линейного буфера `data` (длина ≥ W·H, порядок y·W+x). Текстура должна быть
 * уже привязана к TEXTURE_2D. В обычной раскладке это один texSubImage2D, как
 * раньше; в сложенной — те же байты, разбитые на строки ширины texW.
 */
export function uploadMapRows(
  gl: WebGL2RenderingContext,
  y0: number,
  y1: number,
  format: number,
  type: number,
  data: ArrayBufferView & { subarray(a: number, b?: number): ArrayBufferView },
  channels = 1,
): void {
  const l = current;
  if (!l.folded) {
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      y0,
      l.mapW,
      y1 - y0 + 1,
      format,
      type,
      // terron 14.10: смещение в элементах вместо subarray (WebGL2).
      data,
      y0 * l.mapW * channels,
    );
    return;
  }
  const total = l.mapW * l.mapH;
  const start = y0 * l.mapW;
  const end = Math.min(total, (y1 + 1) * l.mapW);
  if (end <= start) return;
  const r0 = Math.floor(start / l.texW);
  const r1 = Math.floor((end - 1) / l.texW);
  // Полные строки текстуры. Последняя строка текстуры может быть неполной
  // (W·H не делится на texW) — её льём отдельно своей шириной.
  const fullRows = Math.floor(total / l.texW); // строки, целиком внутри данных
  const lastFull = Math.min(r1, fullRows - 1);
  if (lastFull >= r0) {
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      r0,
      l.texW,
      lastFull - r0 + 1,
      format,
      type,
      data,
      r0 * l.texW * channels,
    );
  }
  if (r1 > lastFull) {
    const w = total - r1 * l.texW;
    if (w > 0) {
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        r1,
        w,
        1,
        format,
        type,
        data,
        r1 * l.texW * channels,
      );
    }
  }
}

/** Буфер карты, дополненный нулями до texW·texH (хвост последней строки). */
export function padMapData<T extends Uint8Array | Uint16Array | Uint32Array>(
  data: T,
  channels = 1,
): T {
  const l = current;
  const need = l.texW * l.texH * channels;
  if (data.length >= need) return data;
  const out = new (data.constructor as new (n: number) => T)(need);
  out.set(data);
  return out;
}
