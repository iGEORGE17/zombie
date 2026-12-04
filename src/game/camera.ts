import type { Camera } from './types';

/**
 * Screen ↔ world mapping for whichever renderer is drawing. The 2D renderer is a plain scale and offset;
 * the 3D renderer installs `cam.proj` (a ray cast onto the ground plane). The sim only ever calls these,
 * so it never needs to know which renderer is active.
 */
export interface Projection {
  toWorld(sx: number, sy: number): { x: number; y: number };
  toScreen(x: number, y: number, h?: number): { x: number; y: number };
}

export function screenToWorld(cam: Camera, sx: number, sy: number) {
  return cam.proj ? cam.proj.toWorld(sx, sy) : { x: sx / cam.z + cam.x, y: sy / cam.z + cam.y };
}

/** `h`: height above the ground in world px (3D only; ignored in 2D). */
export function worldToScreen(cam: Camera, x: number, y: number, h = 0) {
  return cam.proj ? cam.proj.toScreen(x, y, h) : { x: (x - cam.x) * cam.z, y: (y - cam.y) * cam.z };
}
