import * as THREE from "three";

/** One oversized triangle covering the viewport. `vUv` runs 0..1. */
export const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

let sharedTri: THREE.BufferGeometry | null = null;
let users = 0;

function acquireTriangle() {
  if (!sharedTri) {
    sharedTri = new THREE.BufferGeometry();
    sharedTri.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  }
  users++;
  return sharedTri;
}

function releaseTriangle() {
  users--;
  if (users <= 0 && sharedTri) {
    sharedTri.dispose();
    sharedTri = null;
    users = 0;
  }
}

/** Draw a material over a whole render target (or the screen) with one triangle. */
export class FullScreen {
  readonly mesh: THREE.Mesh;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private disposed = false;

  constructor(material: THREE.Material) {
    this.mesh = new THREE.Mesh(acquireTriangle(), material);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  get material() {
    return this.mesh.material as THREE.Material;
  }

  set material(m: THREE.Material) {
    this.mesh.material = m;
  }

  render(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null) {
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
  }

  /** Disposes the shared triangle when the last user goes; the material stays the caller's. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.remove(this.mesh);
    releaseTriangle();
  }
}
