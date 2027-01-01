/**
 * A tiny software rasteriser that renders a three.js scene graph into SVG.
 *
 * Why: this sandbox has no headless browser and no WebGL, so the only way to
 * *see* what the game builds is to project the real scene graph ourselves. It is
 * a verification tool, not part of the game: flat shading, no textures, no
 * shadows. Every vertex still comes from the actual meshes the game uses.
 */

import * as THREE from 'three';

export interface RenderOptions {
  width: number;
  height: number;
  background?: string;
  ambient?: number;
  /** Mesh names to leave out (e.g. the ground disc outside the house). */
  skipNames?: string[];
  lightDirection?: THREE.Vector3;
}

interface Triangle {
  points: string;
  depth: number;
  fill: string;
  opacity: number;
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _n = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _colour = new THREE.Color();
const _mat = new THREE.Matrix4();
const _view = new THREE.Matrix4();

function toScreen(position: THREE.Vector3, camera: THREE.Camera, width: number, height: number): {
  x: number;
  y: number;
  z: number;
  ok: boolean;
} {
  const clip = new THREE.Vector4(position.x, position.y, position.z, 1).applyMatrix4(camera.projectionMatrix);
  if (clip.w <= 0.0001) return { x: 0, y: 0, z: clip.z, ok: false };
  const ndcX = clip.x / clip.w;
  const ndcY = clip.y / clip.w;
  const ndcZ = clip.z / clip.w;
  if (ndcZ < -1 || ndcZ > 1) return { x: 0, y: 0, z: ndcZ, ok: false };
  return {
    x: (ndcX * 0.5 + 0.5) * width,
    y: (1 - (ndcY * 0.5 + 0.5)) * height,
    z: ndcZ,
    ok: true,
  };
}

export function renderSceneToSvg(scene: THREE.Scene, camera: THREE.PerspectiveCamera, options: RenderOptions): string {
  const width = options.width;
  const height = options.height;
  const background = options.background ?? '#05070c';
  const ambient = options.ambient ?? 0.42;
  const light = (options.lightDirection ?? new THREE.Vector3(-0.4, 0.85, 0.35)).clone().normalize();
  const skip = new Set(options.skipNames ?? []);

  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  _view.copy(camera.matrixWorld).invert();

  const triangles: Triangle[] = [];

  const pushTriangle = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    material: THREE.Material,
    matrixWorld: THREE.Matrix4,
    opacity: number,
    depth = 0,
  ): void => {
    // Split huge triangles (floors, skirting) so the painter's-algorithm depth
    // sort stays correct instead of a single quad blotting out the scene.
    const longest = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
    if (longest > 4 && depth < 5) {
      const ab = a.clone().add(b).multiplyScalar(0.5);
      const bc = b.clone().add(c).multiplyScalar(0.5);
      const ca = c.clone().add(a).multiplyScalar(0.5);
      pushTriangle(a, ab, ca, material, matrixWorld, opacity, depth + 1);
      pushTriangle(ab, b, bc, material, matrixWorld, opacity, depth + 1);
      pushTriangle(ca, bc, c, material, matrixWorld, opacity, depth + 1);
      pushTriangle(ab, bc, ca, material, matrixWorld, opacity, depth + 1);
      return;
    }
    _a.copy(a).applyMatrix4(matrixWorld);
    _b.copy(b).applyMatrix4(matrixWorld);
    _c.copy(c).applyMatrix4(matrixWorld);
    _n.copy(_b).sub(_a).cross(_w.copy(_c).sub(_a)).normalize();

    const shading = material as THREE.MeshStandardMaterial;
    const side = material.side ?? THREE.FrontSide;
    // Face normal must point towards the camera for the triangle to be visible.
    const toCamera = _v.copy(camera.position).sub(_a).normalize();
    const facing = _n.dot(toCamera);
    if (side === THREE.FrontSide && facing < -0.02) return;
    if (side === THREE.BackSide && facing > 0.02) return;

    const normal = facing < 0 ? _n.clone().negate() : _n.clone();
    const diffuse = Math.max(0, normal.dot(light));
    const color = shading.color ? _colour.copy(shading.color) : _colour.set(0x888888);
    let intensity = ambient + diffuse * 0.9;
    if (material instanceof THREE.MeshBasicMaterial) intensity = 1;
    if (shading.emissive) {
      intensity += (shading.emissiveIntensity ?? 1) * shading.emissive.r * 0.6;
    }
    const r = Math.min(255, Math.round(color.r * 255 * intensity));
    const g = Math.min(255, Math.round(color.g * 255 * intensity));
    const bl = Math.min(255, Math.round(color.b * 255 * intensity));

    const pa = _a.applyMatrix4(_view);
    const pb = _b.applyMatrix4(_view);
    const pc = _c.applyMatrix4(_view);
    if (pa.z > -0.06 || pb.z > -0.06 || pc.z > -0.06) return;

    const sa = toScreen(pa, camera, width, height);
    const sb = toScreen(pb, camera, width, height);
    const sc = toScreen(pc, camera, width, height);
    if (!sa.ok || !sb.ok || !sc.ok) return;

    const area = (sb.x - sa.x) * (sc.y - sa.y) - (sc.x - sa.x) * (sb.y - sa.y);
    if (Math.abs(area) < 0.35) return;

    triangles.push({
      points: `${sa.x.toFixed(1)},${sa.y.toFixed(1)} ${sb.x.toFixed(1)},${sb.y.toFixed(1)} ${sc.x.toFixed(1)},${sc.y.toFixed(1)}`,
      depth: (pa.z + pb.z + pc.z) / 3,
      fill: `rgb(${r},${g},${bl})`,
      opacity,
    });
  };

  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !object.visible) return;
    if (skip.has(object.name) || skip.has(object.parent?.name ?? '')) return;
    const geometry = object.geometry as THREE.BufferGeometry;
    const position = geometry.getAttribute('position');
    if (!position) return;
    const index = geometry.getIndex();
    const material = (Array.isArray(object.material) ? object.material[0] : object.material) as THREE.MeshStandardMaterial;
    if (!material) return;
    const transparent = material.transparent && (material.opacity ?? 1) < 0.9;
    if (transparent) return; // decals and particles are skipped in this preview
    const opacity = 1;
    const instanced = object instanceof THREE.InstancedMesh ? object : null;

    const triangleCount = index ? index.count / 3 : position.count / 3;
    for (let t = 0; t < triangleCount; t++) {
      const ia = index ? index.getX(t * 3) : t * 3;
      const ib = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const ic = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      if (instanced) {
        for (let instance = 0; instance < instanced.count; instance++) {
          instanced.getMatrixAt(instance, _mat);
          const world = new THREE.Matrix4().multiplyMatrices(object.matrixWorld, _mat);
          const a = new THREE.Vector3().fromBufferAttribute(position, ia);
          const b = new THREE.Vector3().fromBufferAttribute(position, ib);
          const c = new THREE.Vector3().fromBufferAttribute(position, ic);
          pushTriangle(a, b, c, material, world, opacity);
        }
      } else {
        const a = new THREE.Vector3().fromBufferAttribute(position, ia);
        const b = new THREE.Vector3().fromBufferAttribute(position, ib);
        const c = new THREE.Vector3().fromBufferAttribute(position, ic);
        pushTriangle(a, b, c, material, object.matrixWorld, opacity);
      }
    }
  });

  triangles.sort((p, q) => p.depth - q.depth);

  const body = triangles
    .map((tri) => `<polygon points="${tri.points}" fill="${tri.fill}" fill-opacity="${tri.opacity.toFixed(2)}"/>`)
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${background}"/>${body}</svg>`;
}
