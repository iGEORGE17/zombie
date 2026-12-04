import * as THREE from 'three';

/**
 * See-through cut-out: walls and roofs between the camera and the survivor (or their target) are
 * stippled away in a soft circle round them, so nobody is ever lost behind a building. One uniform
 * per point: (buffer px x, buffer px y, radius px, view depth). Radius 0 switches a point off.
 */
export const seeUniforms = {
  uSeeA: { value: new THREE.Vector4() },
  uSeeB: { value: new THREE.Vector4() },
  /** Foreground fade: geometry nearer the camera than x starts to stipple away, fully (75%) by y. 0,0: off. */
  uNear: { value: new THREE.Vector2() },
};

export function seeThrough<M extends THREE.Material>(m: M): M {
  const prev = m.onBeforeCompile.bind(m), prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, r) => {
    prev(sh, r);
    Object.assign(sh.uniforms, seeUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSeeZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvSeeZ = -mvPosition.z;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSeeZ;\nuniform vec4 uSeeA;\nuniform vec4 uSeeB;\nuniform vec2 uNear;\n' + CUT)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nseeCut(uSeeA); seeCut(uSeeB); nearCut();');
  };
  m.customProgramCacheKey = () => `${prevKey()}|see`;
  return m;
}

const CUT = `
float bayer4() {
  vec2 f = mod(floor(gl_FragCoord.xy), 4.0);
  return mod(f.x * 2.0 + f.y * 3.0 + floor(f.x / 2.0) * 1.5, 4.0) / 4.0 + 0.125;
}
void nearCut() {
  if (uNear.x <= 0.0 || vSeeZ >= uNear.x) return;
  float k = clamp((uNear.x - vSeeZ) / max(0.001, uNear.x - uNear.y), 0.0, 1.0);
  if (bayer4() < k * 0.75) discard;
}
void seeCut(vec4 s) {
  if (s.z <= 0.0 || vSeeZ >= s.w) return;
  // Taller than wide: at the low camera, walls in front cover a character from feet to well above the head
  vec2 d = (gl_FragCoord.xy - s.xy) / vec2(s.z, s.z * 1.45);
  float k = 1.0 - smoothstep(0.55, 1.0, length(d));
  if (k <= 0.0) return;
  if (bayer4() < k * 0.85) discard;
}`;

/**
 * Stencil tags for the silhouette pass: city geometry marks the pixels it covers with 1, characters
 * reset theirs to 0. A character's silhouette is then drawn only where the city hides it (stencil 1
 * and further away), never through its own limbs.
 */
export function occluder<M extends THREE.Material>(m: M): M {
  m.stencilWrite = true; m.stencilRef = 1; m.stencilFunc = THREE.AlwaysStencilFunc; m.stencilZPass = THREE.ReplaceStencilOp;
  return m;
}
export function occludee<M extends THREE.Material>(m: M): M {
  m.stencilWrite = true; m.stencilRef = 0; m.stencilFunc = THREE.AlwaysStencilFunc; m.stencilZPass = THREE.ReplaceStencilOp;
  return m;
}
/** Flat see-through tint, drawn once per pixel (the first part to land bumps the stencil past 1). */
export function silhouette(color: number, opacity: number) {
  return new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, depthFunc: THREE.GreaterDepth, toneMapped: false,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.IncrementStencilOp,
  });
}
