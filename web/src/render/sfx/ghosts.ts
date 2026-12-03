// Yo-yo ghosts (Plan/41 section 18.1, WP-REND-31; `CTailEffectModel` TailEffectMng.cpp:374-520, created by `CSfxItemYoyoAtk::Process` Sfx.cpp:1330-1347 with
// `AddEffect(.., type 100, fadeSpeed 30)`): the flying yo-yo leaves copies of its model behind that fade out.
//
//   belt      one per flight, made at the first tick the yo-yo really moves (retried while the 32 slots of the manager are full), mesh = the `.o3d` the flight shows;
//             it dies WITH the flight (`~CSfxItemYoyoAtk` deletes it at once)
//   node      pushed AFTER the flight's step on every tick in which the yo-yo moved (not the six waiting ticks, not the tick it ends): a pure translation to the
//             flight position with `factor 255`
//   age       the same tick's `g_TailEffectMng.Process()` runs after the push: `FrameMove` skips a node with `factor < 10`, else `factor = trunc(factor - 30)`; so a node
//             stays 255 for no drawn frame and then shows 225, 195, 165, 135, 105, 75, 45, 15 (eight ticks) and is gone. The C++ never prunes (it stops at 512 nodes):
//             the dead nodes are dropped here
//   draw      each live node is the yo-yo model with `SetBlendFactor(factor)`, `XE_NOBUMP`, cull none, through the translucent model queue (pass 13; the plan's table
//             says pass 10)
//
// LEFT-HANDED positions; the draw maps `(x, y, z)` to `(x, y, -z)`.

import { Matrix4, type Object3D } from 'three';
import { Prio } from '../../workers/priority';
import { XE } from '../gl/materials/key';
import type { ModelGeometry } from '../objects/ModelCache';
import type { ModelInstanceOptions } from '../objects/ModelInstance';

/** `AddEffect(.., 100, 30.0f)`: the manager type and the fade speed. */
export const GHOST_TYPE = 100;
export const GHOST_FADE_SPEED = 30;
/** `MAX_TAIL`: `CreateTail` fails while the belt holds more than this many nodes. */
export const GHOST_MAX_NODES = 512;
/** `m_nFactor < 10` is neither aged nor drawn. */
export const GHOST_MIN_FACTOR = 10;
/** The factor a node is pushed with. */
export const GHOST_START_FACTOR = 255;

export type V3 = readonly [number, number, number];

/** One node of the belt. */
export interface GhostNode {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  factor: number;
}

/** `CTailEffectModel`: the ghosts of one flight. */
export class GhostBelt {
  /** Live nodes, oldest first. */
  readonly nodes: GhostNode[] = [];

  constructor(
    /** The `.o3d` the ghosts show. */
    readonly mesh: string,
    readonly fadeSpeed = GHOST_FADE_SPEED,
  ) {}

  /** `CreateTail`: a node at `pos`; `false` when the belt is over its 512 nodes. */
  push(pos: V3): boolean {
    if (this.nodes.length > GHOST_MAX_NODES) return false;
    this.nodes.push({ x: pos[0], y: pos[1], z: pos[2], factor: GHOST_START_FACTOR });
    return true;
  }

  /** `FrameMove`: ages every node and drops the dead ones. */
  step(): void {
    let w = 0;
    for (const n of this.nodes) {
      if (n.factor >= GHOST_MIN_FACTOR) n.factor = Math.trunc(n.factor - this.fadeSpeed);
      if (n.factor >= GHOST_MIN_FACTOR) this.nodes[w++] = n;
    }
    this.nodes.length = w;
  }

  /** Nodes that are drawn (`factor >= 10`). */
  get count(): number {
    return this.nodes.length;
  }
}

// ---- drawing -----------------------------------------------------------------------------------------------------------------------

/** What a ghost needs of a model instance (`ModelInstance` satisfies it; the tests fake it). */
export interface GhostInstance {
  readonly root: Object3D;
  setTransform(m: Matrix4): void;
  setModelBlend(blend: number): void;
}

export interface GhostHost {
  createInstance(
    model: ModelGeometry,
    options: ModelInstanceOptions,
    parent?: Object3D,
  ): GhostInstance;
  removeInstance(inst: GhostInstance): void;
}

export interface GhostRendererDeps {
  /** The models of the client (`ModelProvider.model`): `null` when the file does not exist (the ghosts are invisible, KQ-30). */
  readonly models: { model(path: string, prio?: Prio): Promise<ModelGeometry | null> };
  readonly host: GhostHost;
}

interface Pool {
  model: ModelGeometry | null;
  state: 'loading' | 'ready' | 'failed';
  readonly instances: GhostInstance[];
}

export interface GhostStats {
  /** Nodes drawn in the last frame. */
  nodes: number;
  /** Instances in the pools (drawn or idle). */
  instances: number;
  /** Belts whose model is loading / does not exist. */
  loading: number;
  failed: number;
}

const _m = new Matrix4();

/** Draws the nodes of the ghost belts: one pooled `ModelInstance` per live node, blended by the node's factor. */
export class GhostRenderer {
  readonly stats: GhostStats = { nodes: 0, instances: 0, loading: 0, failed: 0 };
  private readonly pools = new Map<GhostBelt, Pool>();
  private disposed = false;

  constructor(private readonly deps: GhostRendererDeps) {}

  /** Shows the nodes of `belts` (call once per frame); belts that are no longer listed lose their instances. */
  render(belts: readonly GhostBelt[]): void {
    if (this.disposed) return;
    const st = this.stats;
    st.nodes = 0;
    st.loading = 0;
    st.failed = 0;
    const live = new Set<GhostBelt>(belts);
    for (const [belt, pool] of this.pools) {
      if (!live.has(belt)) {
        this.release(pool);
        this.pools.delete(belt);
      }
    }
    for (const belt of belts) {
      let pool = this.pools.get(belt);
      if (!pool) {
        pool = { model: null, state: 'loading', instances: [] };
        this.pools.set(belt, pool);
        this.load(belt, pool);
      }
      if (pool.state === 'loading') st.loading++;
      if (pool.state === 'failed') st.failed++;
      const model = pool.model;
      if (pool.state !== 'ready' || !model) continue;
      let used = 0;
      for (const node of belt.nodes) {
        if (node.factor < 10) continue;
        let inst = pool.instances[used];
        if (!inst) {
          // `XE_NOBUMP` plus cull none (`D3DCULL_NONE`); the blend factor makes the blocks translucent
          inst = this.deps.host.createInstance(model, {
            modelBlend: node.factor,
            elementEffect: XE.TWO_SIDE,
          });
          pool.instances.push(inst);
        }
        inst.setModelBlend(node.factor);
        // a pure translation, LH -> three.js
        inst.setTransform(_m.makeTranslation(node.x, node.y, -node.z));
        inst.root.visible = true;
        used++;
      }
      for (let i = used; i < pool.instances.length; i++) {
        const inst = pool.instances[i];
        if (inst) inst.root.visible = false;
      }
      st.nodes += used;
    }
    let total = 0;
    for (const p of this.pools.values()) total += p.instances.length;
    st.instances = total;
  }

  private load(belt: GhostBelt, pool: Pool): void {
    void this.deps.models.model(belt.mesh, Prio.Fx).then(
      (m) => {
        if (this.disposed || !this.pools.has(belt)) return;
        pool.model = m;
        pool.state = m ? 'ready' : 'failed';
      },
      () => {
        pool.state = 'failed';
      },
    );
  }

  private release(pool: Pool): void {
    for (const inst of pool.instances) this.deps.host.removeInstance(inst);
    pool.instances.length = 0;
  }

  dispose(): void {
    this.disposed = true;
    for (const p of this.pools.values()) this.release(p);
    this.pools.clear();
  }
}
