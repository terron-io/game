#version 300 es
precision highp float;
precision highp usampler2D;
uniform sampler2D uHeatTex;
uniform usampler2D uTileTex;
uniform usampler2D uPrevTileTex;
uniform vec2 uMapSize;
uniform float uDecay;
out vec4 fragColor;
void main() {
  // terron 14.10: тексель FBO → тайл (раскладка карты, MapLayout.ts).
  ivec2 tcTex = ivec2(gl_FragCoord.xy);
  if (!txInMap(tcTex)) discard;
  ivec2 tc = txMap(tcTex);
  if (tc.x >= int(uMapSize.x) || tc.y >= int(uMapSize.y)) discard;

  float heat = texelFetch(uHeatTex, mapTx(tc), 0).r;
  uint curr = texelFetch(uTileTex, mapTx(tc), 0).r;
  uint prev = texelFetch(uPrevTileTex, mapTx(tc), 0).r;

  bool wasFallout = (prev & (1u << FALLOUT_BIT)) != 0u;
  bool isFallout  = (curr & (1u << FALLOUT_BIT)) != 0u;

  if (isFallout && !wasFallout) {
    heat = 1.0;
  } else if (!isFallout && wasFallout) {
    heat = 0.0;
  } else {
    heat = max(0.0, heat - uDecay / 255.0);
  }

  fragColor = vec4(heat, 0.0, 0.0, 1.0);
}
