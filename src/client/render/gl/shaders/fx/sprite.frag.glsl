#version 300 es
precision highp float;

uniform sampler2D uAtlas;

in vec2  vAtlasUV;
#ifdef FX_SAFE
in float vAlpha;
#else
flat in float vAlpha;
#endif

out vec4 fragColor;

void main() {
  vec4 texel = texture(uAtlas, vAtlasUV);
  if (texel.a < 0.01) discard;
  fragColor = vec4(texel.rgb, texel.a * vAlpha);
}
