import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { screenToWorld, worldToScreen } from '../src/game/camera';
import type { Camera } from '../src/game/types';
import { AIM_H, CLOSE, FOV, aimCamera, frame3d, projection } from '../src/render3d/projection';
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
    aimCamera(c3, 30, 25, 26, 7.5);
    const p = projection(c3, w, h, () => ({ x: 0, y: 0 }));
    const centre = p.toScreen(30 * T, 25 * T), north = p.toScreen(30 * T, 20 * T), east = p.toScreen(35 * T, 25 * T);
    expect(centre.x).toBeCloseTo(w / 2, 3); expect(centre.y).toBeCloseTo(h / 2, 3);
    expect(north.y).toBeLessThan(centre.y);
    expect(east.x).toBeGreaterThan(centre.x);
  });

  /** Ground tiles visible straight below the focus, and across the screen at the focus. */
  function reach(w: number, h: number) {
    const T2 = 32, Z = Math.min(Math.max(Math.min(w, h) / (15 * T2), 0.66), 1.5), f = frame3d(w / Z, h / Z), ww = f.ww / T2, wh = f.wh / T2;
    const c3 = new THREE.PerspectiveCamera(FOV, w / h, 0.5, 400);
    aimCamera(c3, 50, 50, ww, wh / 2); // as the renderer frames it
    const r = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
    r.setFromCamera(new THREE.Vector2(0, -1), c3);
    const south = r.ray.intersectPlane(ground, hit)!.z - 50;
    const p = projection(c3, w, h, () => ({ x: 0, y: 0 }));
    const across = (w / (p.toScreen(51 * T, 50 * T).x - p.toScreen(50 * T, 50 * T).x));
    return { south, across, ww, wh };
  }

  it('3D: the low camera sits CLOSE× nearer than 2D, still showing that share of its reach towards you and most of its width', () => {
    expect(CLOSE).toBeGreaterThanOrEqual(1);
    for (const [w, h] of [[1280, 720], [800, 450], [844, 390], [390, 844]]) {
      const { south, across, ww, wh } = reach(w, h);
      expect(south).toBeGreaterThanOrEqual(wh / 2 - 0.05);
      expect(across).toBeLessThanOrEqual(ww + 0.05);
      expect(across).toBeGreaterThan(ww * 0.75);
    }
  });
});
