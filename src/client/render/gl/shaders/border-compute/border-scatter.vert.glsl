#version 300 es
precision highp float;
precision highp int;

// Per-patch tile coord (integer in [0, mapW) × [0, mapH))
layout(location = 0) in vec2 aPos;

uniform vec2 uMapSize;

void main() {
  // Position the point at the center of the target pixel so a 1×1 point
  // rasterizes into exactly that texel. Same trick as TileScatterPass.
  vec2 ndc = tileClip(aPos); // terron 14.10: раскладка карты (MapLayout.ts)
  gl_Position = vec4(ndc, 0.0, 1.0);
  gl_PointSize = 1.0;
}
