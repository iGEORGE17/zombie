import * as THREE from 'three';

/**
 * See-through cut-out: walls and roofs between the camera and the survivor (or their target) are
 * stippled away in a soft circle round them, so nobody is ever lost behind a building. One uniform
 * per point: (buffer px x, buffer px y, radius px, view depth). Radius 0 switches a point off.
 */
export const seeUniforms = {
  uSeeA: { value: new THREE.Vector4() },
  uSeeB: { value: new THREE.Vector4() },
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
      .replace('#include <common>', '#include <common>\nvarying float vSeeZ;\nuniform vec4 uSeeA;\nuniform vec4 uSeeB;\n' + CUT)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nseeCut(uSeeA); seeCut(uSeeB);');
  };
  m.customProgramCacheKey = () => `${prevKey()}|see`;
  return m;
}

const CUT = `
void seeCut(vec4 s) {
  if (s.z <= 0.0 || vSeeZ >= s.w) return;
  vec2 d = (gl_FragCoord.xy - s.xy) / s.z;
  float k = 1.0 - smoothstep(0.55, 1.0, length(d));
  if (k <= 0.0) return;
  vec2 f = mod(floor(gl_FragCoord.xy), 4.0);
  float bayer = mod(f.x * 2.0 + f.y * 3.0 + floor(f.x / 2.0) * 1.5, 4.0) / 4.0 + 0.125;
  if (bayer < k * 0.85) discard;
}`;
