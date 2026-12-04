import * as THREE from 'three';
import { T } from '../config';
import type { Projection } from '../game/camera';
import { U } from './util';

/** Camera tilt back from straight down (60° above the horizon) and vertical field of view. */
export const PITCH = (60 * Math.PI) / 180, FOV = 34;
/** Mouse aim lands on this height above the ground (torso height), so pointing at a body picks it. */
export const AIM_H = 0.55;

/** Look at ground point (fx, fz) in tiles from the tilt, far enough back that `wwTiles` fit across the screen. */
export function aimCamera(cam: THREE.PerspectiveCamera, fx: number, fz: number, wwTiles: number) {
  const d = wwTiles / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect);
  cam.position.set(fx, d * Math.sin(PITCH), fz + d * Math.cos(PITCH));
  cam.lookAt(fx, 0, fz);
  cam.updateMatrixWorld();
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
