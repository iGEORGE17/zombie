import * as THREE from 'three';
import { T } from '../config';
import type { Projection } from '../game/camera';
import { U } from './util';

/**
 * Camera angle above the horizon: 50° on wide screens, mostly top-down but tilted enough that
 * buildings stand up and walls and bodies show their sides; 58° on tall phone screens (lower, a
 * portrait view stretches far up the map). Dev builds take `?pitch=NN` to try another angle.
 */
export const PITCH_WIDE = 50, PITCH_TALL = 58, FOV = 34;
const devPitch = (() => {
  if (!import.meta.env?.DEV || typeof location === 'undefined') return NaN;
  return Number(new URLSearchParams(location.search).get('pitch') ?? NaN);
})();
export function pitchFor(aspect: number) {
  if (devPitch >= 10 && devPitch <= 89) return THREE.MathUtils.degToRad(devPitch);
  const k = THREE.MathUtils.clamp((aspect - 0.6) / (1.3 - 0.6), 0, 1);
  return THREE.MathUtils.degToRad(PITCH_TALL + (PITCH_WIDE - PITCH_TALL) * k);
}
/** Mouse aim lands on this height above the ground (torso height), so pointing at a body picks it. */
export const AIM_H = 0.55;

/**
 * Look at ground point (fx, fz), in tiles, from the tilt. Back far enough that `wwTiles` fit across the
 * screen at that point, but no further than shows `southTiles` of ground below it (the 2D view's reach),
 * so enemies coming from the camera side appear as early as they did in 2D. Returns the distance.
 */
export function aimCamera(cam: THREE.PerspectiveCamera, fx: number, fz: number, wwTiles: number, southTiles = Infinity) {
  const P = pitchFor(cam.aspect), half = THREE.MathUtils.degToRad(cam.fov / 2);
  const byWidth = wwTiles / (2 * Math.tan(half) * cam.aspect);
  const southPerUnit = Math.cos(P) - Math.sin(P) / Math.tan(P + half);
  const d = Math.min(byWidth, southTiles / southPerUnit);
  cam.position.set(fx, d * Math.sin(P), fz + d * Math.cos(P));
  cam.lookAt(fx, 0, fz);
  cam.updateMatrixWorld();
  return d;
}

/** Screen px ↔ world px through a perspective camera; `toWorld` hits the aim plane. */
export function projection(cam: THREE.Camera, w: number, h: number, miss: () => { x: number; y: number }): Projection {
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -AIM_H);
  const hit = new THREE.Vector3(), v = new THREE.Vector3(), ndc = new THREE.Vector2();
  return {
    toWorld(px, py) {
      ndc.set((px / w) * 2 - 1, -(py / h) * 2 + 1);
      ray.setFromCamera(ndc, cam);
      return ray.ray.intersectPlane(plane, hit) ? { x: hit.x * T, y: hit.z * T } : miss();
    },
    toScreen(x, y, hh = 0) {
      v.set(x * U, hh * U, y * U).project(cam);
      return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
    },
  };
}
