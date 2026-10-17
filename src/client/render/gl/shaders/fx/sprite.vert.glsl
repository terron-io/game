#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec3 aInstPos;   // x, y, fxType
layout(location = 2) in vec2 aInstFlags; // frameIdx (uint8), alpha (uint8)

uniform mat3 uCamera;
uniform vec4 uFxUV[FX_TYPE_COUNT];    // vTop, vSpan, uFrameSpan, 0
uniform vec4 uFxWorld[FX_TYPE_COUNT]; // worldW, worldH, 0, 0

out vec2  vAtlasUV;
// terron 04.10: FX_SAFE — запасной вариант для Adreno 642L–730 (ANGLE), где
// основной не линкуется с пустым логом. Альфа одна на инстанс, поэтому без
// flat она интерполируется в то же самое значение.
#ifdef FX_SAFE
out float vAlpha;
#else
flat out float vAlpha;
#endif

void main() {
  int type = int(aInstPos.z + 0.5);
  float frameIdx = floor(aInstFlags.x + 0.5);
  float alpha = aInstFlags.y / 255.0;

#ifdef FX_SAFE
  // Константные индексы вместо uFxUV[type]: динамическое индексирование
  // uniform-массива в вершинном шейдере — первый подозреваемый.
  vec4 uv = vec4(0.0);
  vec4 world = vec4(0.0);
  for (int i = 0; i < FX_TYPE_COUNT; i++) {
    if (i == type) {
      uv = uFxUV[i];
      world = uFxWorld[i];
    }
  }
#else
  vec4 uv = uFxUV[type];
  vec4 world = uFxWorld[type];
#endif

  vec2 center = vec2(aInstPos.x + 0.5, aInstPos.y + 0.5);
  vec2 worldPos = center + (aPos - 0.5) * vec2(world.x, world.y);

  vec3 clip = uCamera * vec3(worldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);

  float u = (frameIdx + aPos.x) * uv.z;
  float v = uv.x + aPos.y * uv.y;
  vAtlasUV = vec2(u, v);
  vAlpha = alpha;
}
