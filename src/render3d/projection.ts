import * as THREE from 'three';
import { T } from '../config';
import type { Projection } from '../game/camera';
import { U } from './util';

/**
 * Camera angle above the horizon: a low, street-level 30° on wide screens, steepening to 45° on tall
 * phone screens (any lower and a portrait view stretches dozens of tiles north).
 * Dev builds take `?pitch=NN` and `?close=N.N` to try other framings.
 */
export const PITCH_WIDE = 30, PITCH_TALL = 45, FOV = 34;
const devParam = (k: string) => {
  if (!import.meta.env?.DEV || typeof location === 'undefined') return NaN;
  return Number(new URLSearchParams(location.search).get(k) ?? NaN);
};
const devPitch = devParam('pitch'), devClose = devParam('close');
/** How much closer than the 2D zoom the 3D camera sits: characters this much bigger, this much less ground round you. */
export const CLOSE = devClose >= 0.5 && devClose <= 3 ? devClose : 1.3;

/** The 3D view's share of the 2D view (world px): `ww` across, `wh` down. */
export const frame3d = (ww: number, wh: number) => ({ ww: ww / CLOSE, wh: wh / CLOSE });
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

/** Behind-the-shoulder rig, in tiles: back from the survivor, up, out to their right, and where it looks. */
export const BEHIND = { back: 4.4, up: 2.6, shoulder: 0.65, ahead: 5, lookH: 0.8, fov: 52 };

/** Sit behind and above the survivor at (px, pz) facing `yaw`, over their right shoulder. Returns the distance to them. */
export function behindCamera(cam: THREE.PerspectiveCamera, px: number, pz: number, yaw: number, shake = { x: 0, y: 0 }) {
  const fx = Math.cos(yaw), fz = Math.sin(yaw), rx = -fz, rz = fx;
  cam.position.set(px - fx * BEHIND.back + rx * BEHIND.shoulder + shake.x, BEHIND.up + shake.y * 0.5, pz - fz * BEHIND.back + rz * BEHIND.shoulder);
  cam.lookAt(px + fx * BEHIND.ahead + rx * BEHIND.shoulder * 0.5, BEHIND.lookH, pz + fz * BEHIND.ahead + rz * BEHIND.shoulder * 0.5);
  cam.updateMatrixWorld();
  return Math.hypot(BEHIND.back, BEHIND.up, BEHIND.shoulder);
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
      // Behind the camera the perspective divide flips the point; mirror it back and push it far
      // off-screen, so off-screen arrows still point the right way round.
      if (v.z > 1) { v.x = -v.x * 1e3; v.y = -v.y * 1e3; }
      return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
    },
  };
}
