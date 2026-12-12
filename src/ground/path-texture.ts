export const PATH_TEXTURE_WIDTH = 2048;

export const PATH_GLSL = /* glsl */ `
uniform sampler2D uPaths;
// XYZ is the deck position. W holds road centreline distance or rail heading.
vec4 pathSample(float index) {
  int i = int(index + 0.5);
  return texelFetch(uPaths, ivec2(i % ${PATH_TEXTURE_WIDTH}, i / ${PATH_TEXTURE_WIDTH}), 0);
}
`;

export interface PathSpan {
  /** Index of the first sample in the atlas. */
  start: number;
  segments: number;
  /** Length in metres. */
  length: number;
}
