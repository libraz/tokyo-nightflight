import type { Color } from './landmark-detail.ts';

export function dim(color: Color, amount: number): Color {
  return [color[0] * amount, color[1] * amount, color[2] * amount];
}

// Adjacent windows share a tenant's light colour, but their blinds differ.
// Keep the variation stable across tile reloads and camera movement.
export function paneLight(color: Color, floor: number, bay: number, face: number): Color {
  const value = Math.sin((floor + 7) * 27.19 + bay * 9.71 + face * 16.3) * 27193.7;
  return dim(color, 0.62 + 0.32 * (Math.abs(value) % 1));
}
