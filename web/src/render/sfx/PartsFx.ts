// The GL side of the pass `partsFx` (Plan/41 section 2.4 "Parts effects: enchant fire/beam, sword trails", WP-REND-31/-32): the sword-trail strips and the
// lightning quads of the electric enchant. Everything is staged by the managers (`SwordForce.ts`, `Enchant.ts`) between `beginFrame` and `endFrame`:
//
//   sword strip   `CSwordForce::Draw`: vertex colour only, ONE / ONE, depth test on / write off, cull none, no fog. The model-space vertices are carried
//                 into the world by the mover's matrix of the frame (the trail rides with the mover); one shared buffer, one draw, the 64-triangle
//                 chunks of the original (`DrawPrimitiveUP`) draw the same strip
//   beam quad     `CPartsBeam::Render`: four vertices as a strip, texture x white, ONE / ONE, depth write off, fog off, cull none; one draw per texture
//
// The geometry is plain indexed `BufferGeometry` (not instanced): the buffers are re-created when a frame needs more room (`DynamicMesh.ensure`).

import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  GLSL3,
  Mesh,
  OneFactor,
  RawShaderMaterial,
  Scene,
  Sphere,
  Vector3,
  type Matrix4,
  type Texture,
} from 'three';
import type { RenderPass } from '../passes';

export interface PartsFxDeps {
  /** The three.js texture of a path when it is drawable now, else `null` (loading, failed: the quad draws nothing). */
  textureOf(path: string): Texture | null;
}

export interface PartsFxStats {
  /** Sword strips and their vertices / triangles of the last frame. */
  strips: number;
  stripVertices: number;
  stripTriangles: number;
  /** Lightning quads of the last frame and their draws (one per texture). */
  beams: number;
  beamDraws: number;
  /** Draw calls of the last frame (the strip draw plus the beam draws). */
  draws: number;
}

/** Floats per beam quad: 4 vertices x (x y z u v). */
export const BEAM_QUAD_FLOATS = 20;

/** Triangle-list indices of a strip of `vertices` vertices: `(i, i+1, i+2)` and `(i+1, i, i+2)` alternate. */
export function stripIndices(vertices: number, base: number, out: Uint32Array, at: number): number {
  let w = at;
  for (let i = 0; i + 2 < vertices; i++) {
    if ((i & 1) === 0) {
      out[w++] = base + i;
      out[w++] = base + i + 1;
      out[w++] = base + i + 2;
    } else {
      out[w++] = base + i + 1;
      out[w++] = base + i;
      out[w++] = base + i + 2;
    }
  }
  return w - at;
}

/** A dynamic indexed geometry with a growing capacity. */
class DynamicMesh {
  readonly mesh: Mesh;
  private cap: number;
  private arrays: { name: string; size: number; data: Float32Array }[];
  private index: Uint32Array;
  private attrs: BufferAttribute[] = [];
  private indexAttr: BufferAttribute | null = null;

  constructor(
    material: RawShaderMaterial,
    layout: readonly { name: string; size: number }[],
    scene: Scene,
  ) {
    this.cap = 256;
    this.arrays = layout.map((l) => ({ ...l, data: new Float32Array(this.cap * l.size) }));
    this.index = new Uint32Array(this.cap * 3);
    const geometry = new BufferGeometry();
    geometry.boundingSphere = new Sphere(new Vector3(), 1e9);
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.bind();
  }

  private bind(): void {
    const g = this.mesh.geometry;
    this.attrs = this.arrays.map((a) => {
      const attr = new BufferAttribute(a.data, a.size);
      attr.setUsage(DynamicDrawUsage);
      g.setAttribute(a.name, attr);
      return attr;
    });
    const ia = new BufferAttribute(this.index, 1);
    ia.setUsage(DynamicDrawUsage);
    g.setIndex(ia);
    this.indexAttr = ia;
  }

  /** Room for `vertices` vertices and `indices` indices (the buffers are replaced, the contents are not kept). */
  ensure(vertices: number, indices: number): void {
    if (vertices <= this.cap && indices <= this.index.length) return;
    let cap = this.cap;
    while (cap < vertices || cap * 3 < indices) cap *= 2;
    this.cap = cap;
    this.mesh.geometry.dispose();
    this.arrays = this.arrays.map((a) => ({ ...a, data: new Float32Array(cap * a.size) }));
    this.index = new Uint32Array(cap * 3);
    this.mesh.geometry = new BufferGeometry();
    this.mesh.geometry.boundingSphere = new Sphere(new Vector3(), 1e9);
    this.bind();
  }

  data(name: string): Float32Array {
    const a = this.arrays.find((x) => x.name === name);
    if (!a) throw new Error(`no attribute ${name}`);
    return a.data;
  }

  get indices(): Uint32Array {
    return this.index;
  }

  /** Publishes the first `vertices` vertices and `indices` indices. */
  commit(vertices: number, indices: number): void {
    this.attrs.forEach((attr, i) => {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, vertices * (this.arrays[i]?.size ?? 1));
      attr.needsUpdate = true;
    });
    if (this.indexAttr) {
      this.indexAttr.clearUpdateRanges();
      this.indexAttr.addUpdateRange(0, indices);
      this.indexAttr.needsUpdate = true;
    }
    this.mesh.geometry.setDrawRange(0, indices);
    this.mesh.visible = indices > 0;
  }

  hide(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

const STRIP_VERTEX = /* glsl */ `
precision highp float;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
in vec3 color;
out vec3 vColor;
void main() {
  vColor = color;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const STRIP_FRAGMENT = /* glsl */ `
precision highp float;
layout(location = 0) out highp vec4 fragColor;
in vec3 vColor;
void main() {
  fragColor = vec4(vColor, 1.0);
}
`;

const BEAM_VERTEX = /* glsl */ `
precision highp float;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const BEAM_FRAGMENT = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D uMap;
in vec2 vUv;
layout(location = 0) out highp vec4 fragColor;
void main() {
  fragColor = vec4(texture(uMap, vUv).rgb, 1.0);
}
`;

function additive(
  name: string,
  vertex: string,
  fragment: string,
  uniforms: Record<string, { value: unknown }>,
): RawShaderMaterial {
  return new RawShaderMaterial({
    name,
    glslVersion: GLSL3,
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms,
    side: DoubleSide,
    transparent: true,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    depthTest: true,
    depthWrite: false,
  });
}

interface BeamGroup {
  readonly path: string;
  /** Staged world-space quads (20 floats each: 4 x `x y z u v`). */
  data: Float32Array;
  quads: number;
}

/** The staging and drawing of pass `partsFx`. */
export class PartsFx {
  readonly scene = new Scene();
  readonly stats: PartsFxStats = {
    strips: 0,
    stripVertices: 0,
    stripTriangles: 0,
    beams: 0,
    beamDraws: 0,
    draws: 0,
  };
  private readonly stripMaterial = additive('sword-force', STRIP_VERTEX, STRIP_FRAGMENT, {});
  private readonly stripMesh: DynamicMesh;
  private readonly beamSlots: { mesh: DynamicMesh; material: RawShaderMaterial }[] = [];
  private readonly groups = new Map<string, BeamGroup>();
  // the staged strips (the vertices are written straight into the mesh buffers)
  private stripVerts = 0;
  private stripIdx = 0;
  private stripRoom = 0;
  private disposed = false;

  constructor(private readonly deps: PartsFxDeps) {
    this.scene.matrixAutoUpdate = false;
    this.scene.matrixWorldAutoUpdate = false;
    this.stripMesh = new DynamicMesh(
      this.stripMaterial,
      [
        { name: 'position', size: 3 },
        { name: 'color', size: 3 },
      ],
      this.scene,
    );
  }

  pass(): RenderPass {
    return {
      name: 'partsFx',
      enabled: true,
      render: (ctx) => {
        if (this.stats.draws > 0) ctx.device.renderLayer(this.scene, ctx.camera.camera, null, true);
      },
    };
  }

  /** Starts the staging of a frame. */
  beginFrame(): void {
    const s = this.stats;
    s.strips = 0;
    s.stripVertices = 0;
    s.stripTriangles = 0;
    s.beams = 0;
    s.beamDraws = 0;
    s.draws = 0;
    this.stripVerts = 0;
    this.stripIdx = 0;
    for (const g of this.groups.values()) g.quads = 0;
  }

  /**
   * Stages one sword strip: `count` model-space vertices (`spline`, `x y z`) with the colours `colours` (0..1, `r g b`), carried into the world by `world` (the mover's
   * matrix of the frame). Fewer than three vertices draw nothing.
   */
  addStrip(world: Matrix4, spline: Float32Array, colours: Float32Array, count: number): void {
    if (this.disposed || count < 3) return;
    const need = this.stripVerts + count;
    const needIdx = this.stripIdx + (count - 2) * 3;
    if (need > this.stripRoom || needIdx > this.stripMesh.indices.length) {
      // the buffers are replaced on growth: keep what is staged
      const keep = this.stripVerts;
      const oldPos = this.stripMesh.data('position').slice(0, keep * 3);
      const oldCol = this.stripMesh.data('color').slice(0, keep * 3);
      const oldIdx = this.stripMesh.indices.slice(0, this.stripIdx);
      this.stripMesh.ensure(need, needIdx);
      this.stripMesh.data('position').set(oldPos);
      this.stripMesh.data('color').set(oldCol);
      this.stripMesh.indices.set(oldIdx);
      this.stripRoom = this.stripMesh.data('position').length / 3;
    }
    const pos = this.stripMesh.data('position');
    const col = this.stripMesh.data('color');
    const e = world.elements;
    const base = this.stripVerts;
    for (let i = 0; i < count; i++) {
      const x = spline[i * 3] ?? 0;
      const y = spline[i * 3 + 1] ?? 0;
      const z = spline[i * 3 + 2] ?? 0;
      const o = (base + i) * 3;
      pos[o] = e[0] * x + e[4] * y + e[8] * z + e[12];
      pos[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      pos[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      col[o] = colours[i * 3] ?? 0;
      col[o + 1] = colours[i * 3 + 1] ?? 0;
      col[o + 2] = colours[i * 3 + 2] ?? 0;
    }
    this.stripIdx += stripIndices(count, base, this.stripMesh.indices, this.stripIdx);
    this.stripVerts += count;
    this.stats.strips++;
    this.stats.stripVertices += count;
    this.stats.stripTriangles += count - 2;
  }

  /**
   * Stages one lightning quad: `corners` are the four strip vertices `x y z u v` in the LEFT-HANDED local space of the weapon (as `laserCorners` writes them);
   * `world` = `moverWorld x attach` carries them into the world. A quad whose texture is not drawable (yet) is dropped.
   */
  addBeam(path: string, world: Matrix4, corners: ArrayLike<number>): void {
    if (this.disposed) return;
    let g = this.groups.get(path);
    if (!g) {
      g = { path, data: new Float32Array(BEAM_QUAD_FLOATS * 64), quads: 0 };
      this.groups.set(path, g);
    }
    if ((g.quads + 1) * BEAM_QUAD_FLOATS > g.data.length) {
      const bigger = new Float32Array(g.data.length * 2);
      bigger.set(g.data);
      g.data = bigger;
    }
    const e = world.elements;
    const o = g.quads * BEAM_QUAD_FLOATS;
    for (let v = 0; v < 4; v++) {
      const x = corners[v * 5] ?? 0;
      const y = corners[v * 5 + 1] ?? 0;
      const z = -(corners[v * 5 + 2] ?? 0); // LH local -> three.js local
      g.data[o + v * 5] = e[0] * x + e[4] * y + e[8] * z + e[12];
      g.data[o + v * 5 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      g.data[o + v * 5 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      g.data[o + v * 5 + 3] = corners[v * 5 + 3] ?? 0;
      g.data[o + v * 5 + 4] = corners[v * 5 + 4] ?? 0;
    }
    g.quads++;
  }

  /** Publishes the staged geometry and sets up the draws of the frame. */
  endFrame(): void {
    if (this.disposed) return;
    const s = this.stats;
    if (this.stripVerts > 0) {
      this.stripMesh.commit(this.stripVerts, this.stripIdx);
      s.draws++;
    } else {
      this.stripMesh.hide();
    }
    let slot = 0;
    for (const g of this.groups.values()) {
      if (g.quads === 0) continue;
      const tex = this.deps.textureOf(g.path);
      if (!tex) continue;
      const entry = this.beamSlots[slot] ?? this.newBeamSlot();
      slot++;
      const verts = g.quads * 4;
      const indices = g.quads * 6;
      entry.mesh.ensure(verts, indices);
      const pos = entry.mesh.data('position');
      const uv = entry.mesh.data('uv');
      const idx = entry.mesh.indices;
      for (let q = 0; q < g.quads; q++) {
        for (let v = 0; v < 4; v++) {
          const src = q * BEAM_QUAD_FLOATS + v * 5;
          const dst = q * 4 + v;
          pos[dst * 3] = g.data[src] ?? 0;
          pos[dst * 3 + 1] = g.data[src + 1] ?? 0;
          pos[dst * 3 + 2] = g.data[src + 2] ?? 0;
          uv[dst * 2] = g.data[src + 3] ?? 0;
          uv[dst * 2 + 1] = g.data[src + 4] ?? 0;
        }
        const b = q * 4;
        // the strip (0, 1, 2), (1, 3, 2)
        idx[q * 6] = b;
        idx[q * 6 + 1] = b + 1;
        idx[q * 6 + 2] = b + 2;
        idx[q * 6 + 3] = b + 1;
        idx[q * 6 + 4] = b + 3;
        idx[q * 6 + 5] = b + 2;
      }
      const u = entry.material.uniforms['uMap'];
      if (u) u.value = tex;
      entry.mesh.commit(verts, indices);
      s.beams += g.quads;
      s.beamDraws++;
      s.draws++;
    }
    for (let i = slot; i < this.beamSlots.length; i++) this.beamSlots[i]?.mesh.hide();
  }

  private newBeamSlot(): { mesh: DynamicMesh; material: RawShaderMaterial } {
    const material = additive('parts-beam', BEAM_VERTEX, BEAM_FRAGMENT, { uMap: { value: null } });
    const mesh = new DynamicMesh(
      material,
      [
        { name: 'position', size: 3 },
        { name: 'uv', size: 2 },
      ],
      this.scene,
    );
    const slot = { mesh, material };
    this.beamSlots.push(slot);
    return slot;
  }

  dispose(): void {
    this.disposed = true;
    this.stripMesh.dispose();
    this.stripMaterial.dispose();
    for (const s of this.beamSlots) {
      s.mesh.dispose();
      s.material.dispose();
    }
    this.beamSlots.length = 0;
    this.groups.clear();
    this.scene.clear();
  }
}
