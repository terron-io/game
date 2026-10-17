#version 300 es
precision highp float;

// One instanced quad per defense post. The quad is a box centered on the post,
// sized to cover the post's range; the fragment shader trims it to a circle and
// filters by tile owner. See DefenseCoveragePass.

layout(location = 0) in vec2 aCorner;  // unit quad corner, [0,1]²
layout(location = 1) in vec4 aPost;     // (tileX, tileY, ownerID, range)

uniform vec2 uMapSize;

flat out vec2 vPostCenter;
flat out float vOwner;
flat out float vRange;

void main() {
  vPostCenter = aPost.xy;
  vOwner = aPost.z;
  vRange = aPost.w;

#ifdef MAP_FOLDED
  // terron 14.10: сложенная раскладка — круг в тайлах раскидан по рядам
  // текстуры, поэтому рисуем полосу ПОЛНОЙ ширины по всем рядам, где лежат
  // строки круга; лишнее отсекает проверка круга во фрагментном.
  int r = int(vRange) + 1;
  int y0 = clamp(int(aPost.y) - r, 0, MAP_SZ.y - 1);
  int y1 = clamp(int(aPost.y) + r, 0, MAP_SZ.y - 1);
  highp int lo = y0 * MAP_SZ.x;
  highp int hi = (y1 + 1) * MAP_SZ.x;
  float row0 = float(lo / TEX_SZ.x);
  float row1 = float((hi - 1) / TEX_SZ.x + 1);
  vec2 texPos = vec2(aCorner.x * float(TEX_SZ.x), mix(row0, row1, aCorner.y));
  vec2 ndc = (texPos / vec2(TEX_SZ)) * 2.0 - 1.0;
#else

  // Box spanning [center - range, center + range] in tile coords, plus a
  // 1-tile margin so the boundary tiles at exactly `range` are rasterized
  // (their pixel centers sit just past the un-padded edge).
  vec2 tilePos = aPost.xy + (aCorner * 2.0 - 1.0) * (vRange + 1.0);

  // Tile-resolution FBO (viewport = map size), so map straight to clip space.
  vec2 ndc = (tilePos / uMapSize) * 2.0 - 1.0;
#endif
  gl_Position = vec4(ndc, 0.0, 1.0);
}
