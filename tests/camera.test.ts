import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { screenToWorld, worldToScreen } from '../src/game/camera';
import type { Camera } from '../src/game/types';
import { AIM_H, FOV, aimCamera, projection } from '../src/render3d/projection';
import { T } from '../src/config';

const flat = (): Camera => ({ x: 300, y: 200, z: 1.25, kx: 0, ky: 0, ready: true });

describe('Screen ↔ world mapping', () => {
  it('2D: the plain scale and offset round-trips', () => {
    const cam = flat();
    for (const [x, y] of [[300, 200], [512, 333], [900, 640]]) {
      const s = worldToScreen(cam, x, y), w = screenToWorld(cam, s.x, s.y);
      expect(w.x).toBeCloseTo(x, 6); expect(w.y).toBeCloseTo(y, 6);
    }
    expect(worldToScreen(cam, 300, 200)).toEqual({ x: 0, y: 0 });
  });

  it('3D: a point at aim height projects to the screen and casts back to itself', () => {
    const w = 1280, h = 720, c3 = new THREE.PerspectiveCamera(FOV, w / h, 0.5, 200);
    aimCamera(c3, 30, 25, 26);
    const cam: Camera = { ...flat(), proj: projection(c3, w, h, () => ({ x: 0, y: 0 })) };
    for (const [x, y] of [[30 * T, 25 * T], [26 * T, 21 * T], [37 * T, 29 * T]]) {
      const s = worldToScreen(cam, x, y, AIM_H * T), back = screenToWorld(cam, s.x, s.y);
      expect(back.x).toBeCloseTo(x, 3); expect(back.y).toBeCloseTo(y, 3);
    }
  });

  it('3D: the camera looks at the focus from the south, so north is up the screen', () => {
    const w = 1280, h = 720, c3 = new THREE.PerspectiveCamera(FOV, w / h, 0.5, 200);
    aimCamera(c3, 30, 25, 26);
    const p = projection(c3, w, h, () => ({ x: 0, y: 0 }));
    const centre = p.toScreen(30 * T, 25 * T), north = p.toScreen(30 * T, 20 * T), east = p.toScreen(35 * T, 25 * T);
    expect(centre.x).toBeCloseTo(w / 2, 3); expect(centre.y).toBeCloseTo(h / 2, 3);
    expect(north.y).toBeLessThan(centre.y);
    expect(east.x).toBeGreaterThan(centre.x);
    // About 26 tiles fit across at the focus
    const left = p.toScreen(17 * T, 25 * T), right = p.toScreen(43 * T, 25 * T);
    expect(right.x - left.x).toBeCloseTo(w, -1);
  });
});
