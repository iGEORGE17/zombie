import * as THREE from 'three';
import { T } from '../config';

/** World px → scene units (1 unit = 1 tile). */
export const U = 1 / T;

const parsed = new Map<string, [number, number, number, number]>();
/** '#rgb', '#rrggbb', 'rgb(…)' or 'rgba(…)' → linear-space RGB plus alpha. Cached: the game reuses a few dozen strings. */
export function rgba(css: string): [number, number, number, number] {
  let v = parsed.get(css);
  if (v) return v;
  let r = 1, g = 1, b = 1, a = 1;
  const m = css.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)/);
  if (m) { r = +m[1] / 255; g = +m[2] / 255; b = +m[3] / 255; a = m[4] === undefined ? 1 : +m[4]; }
  else {
    const c = new THREE.Color();
    try { c.setStyle(css, THREE.SRGBColorSpace); } catch { /* keep white */ }
    c.convertLinearToSRGB(); r = c.r; g = c.g; b = c.b;
  }
  const lin = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
  v = [lin.r, lin.g, lin.b, a];
  parsed.set(css, v);
  return v;
}

export const color = (css: string) => { const [r, g, b] = rgba(css); return new THREE.Color(r, g, b); };

/** A canvas drawn once and wrapped as a texture. */
export function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, srgb = true) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft white disc fading to transparent: blob shadows, glows, particles. */
export const softDisc = (() => {
  let t: THREE.Texture | null = null;
  return () => t ??= canvasTexture(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  });
})();

/** Flat ring on the ground with UVs running round it (u = turns), so a texture can dash it. */
export function ringGeometry(inner: number, outer: number, seg = 48) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(c * inner, 0, s * inner, c * outer, 0, s * outer);
    uv.push(i / seg, 0, i / seg, 1);
    if (i < seg) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Ground-hugging quad (XZ plane), 1×1, centred. */
export function groundQuad() {
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** Reusable scratch objects. */
export const tmp = {
  m: new THREE.Matrix4(), m2: new THREE.Matrix4(), q: new THREE.Quaternion(), v: new THREE.Vector3(), v2: new THREE.Vector3(),
  s: new THREE.Vector3(), e: new THREE.Euler(), c: new THREE.Color(),
};
