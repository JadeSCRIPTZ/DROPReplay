import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute,
  InstancedMesh, LineBasicMaterial, LineLoop, LineSegments, Matrix4, Mesh, MeshBasicMaterial, RingGeometry, Color, ShaderMaterial,
} from 'three';
import { PAWN_CAPSULE_HALF_HEIGHT_CM } from '@shared/constants';
import { ueToThree } from '../core/coords';
import { EVENT_COLOR } from '../core/events';
import { teamColor } from '../core/palette';
import { stormAt } from '../core/storm';
import { engine } from '../state/engine';
import { useApp } from '../state/store';
import { frame } from './frameState';

const FEET = PAWN_CAPSULE_HALF_HEIGHT_CM;

/* ------------------------------------------------------------------ */
/* Storm                                                                */
/* ------------------------------------------------------------------ */
const circlePoints = (n: number) => {
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; a[i * 3] = Math.cos(t); a[i * 3 + 2] = Math.sin(t); }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(a, 3));
  return g;
};

export function StormLayer() {
  const replay = useApp((s) => s.replay)!;
  const show = useApp((s) => s.showStorm);
  const { storm, bounds, ground } = replay.data;
  const baseY = ((ground ? Math.min(...ground.heights) : (bounds?.minZ ?? 0)) - 100) * 0.01;

  const rig = useMemo(() => {
    const group = new Group();
    const wallGeo = new CylinderGeometry(1, 1, 1, 160, 1, true).translate(0, 0.5, 0);
    // Only the inner faces are drawn (BackSide): from outside the circle you see the far side of
    // the wall, so it never veils the map. Alpha fades out towards the top.
    const wallMat = new ShaderMaterial({
      transparent: true, depthWrite: false, side: BackSide, blending: AdditiveBlending,
      uniforms: { uColor: { value: new Color('#8f4dff') } },
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <logdepthbuf_pars_fragment>
        uniform vec3 uColor; varying vec2 vUv;
        void main() {
          #include <logdepthbuf_fragment>
          float a = pow(1.0 - vUv.y, 1.8);
          float bands = 0.8 + 0.2 * sin(vUv.x * 300.0);
          gl_FragColor = vec4(uColor, a * 0.5 * bands);
        }`,
    });
    const wall = new Mesh(wallGeo, wallMat);
    const rimGeo = circlePoints(192);
    const rim = new LineLoop(rimGeo, new LineBasicMaterial({ color: '#b68aff' }));
    const nextGeo = circlePoints(192);
    const next = new LineLoop(nextGeo, new LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9 }));
    const nextWallGeo = new CylinderGeometry(1, 1, 1, 160, 1, true).translate(0, 0.5, 0);
    const nextWall = new Mesh(nextWallGeo, new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.06, side: BackSide, depthWrite: false }));
    for (const o of [wall, rim, next, nextWall]) { o.frustumCulled = false; group.add(o); }
    return { group, wall, rim, next, nextWall, geos: [wallGeo, rimGeo, nextGeo, nextWallGeo] };
  }, []);
  useEffect(() => () => {
    rig.geos.forEach((g) => g.dispose());
    [rig.wall, rig.nextWall].forEach((m) => (m.material as ShaderMaterial | MeshBasicMaterial).dispose());
    [rig.rim, rig.next].forEach((l) => (l.material as LineBasicMaterial).dispose());
  }, [rig]);

  useFrame(() => {
    const st = stormAt(storm, engine.time);
    rig.group.visible = show && st.current !== null;
    if (!rig.group.visible || !st.current) return;
    const c = ueToThree(st.current.center.x, st.current.center.y, 0);
    const r = st.current.radius * 0.01;
    rig.wall.position.set(c.x, baseY, c.z); rig.wall.scale.set(r, 450, r);
    rig.rim.position.set(c.x, baseY + 0.5, c.z); rig.rim.scale.set(r, 1, r);
    (rig.rim.material as LineBasicMaterial).color.set(st.shrinking ? '#ffb86b' : '#b68aff');
    rig.next.visible = rig.nextWall.visible = st.next !== null;
    if (st.next) {
      const n = ueToThree(st.next.center.x, st.next.center.y, 0);
      const nr = st.next.radius * 0.01;
      rig.next.position.set(n.x, baseY + 0.8, n.z); rig.next.scale.set(nr, 1, nr);
      rig.nextWall.position.set(n.x, baseY, n.z); rig.nextWall.scale.set(nr, 200, nr);
    }
  });
  return storm.length ? <primitive object={rig.group} /> : null;
}

/* ------------------------------------------------------------------ */
/* Trails                                                               */
/* ------------------------------------------------------------------ */
const TRAIL_SEC = 25;
const MAX_TRAIL_SEGMENTS = 30_000;
const MAX_TRAIL_PLAYERS = 120;
const MAX_POINTS_PER_TRAIL = 1024;

export function Trails() {
  const replay = useApp((s) => s.replay)!;
  const selectedId = useApp((s) => s.selectedId);
  const showFull = useApp((s) => s.showFullPath);

  const rig = useMemo(() => {
    const geo = new BufferGeometry();
    const pos = new BufferAttribute(new Float32Array(MAX_TRAIL_SEGMENTS * 6), 3).setUsage(DynamicDrawUsage);
    const col = new BufferAttribute(new Float32Array(MAX_TRAIL_SEGMENTS * 6), 3).setUsage(DynamicDrawUsage);
    geo.setAttribute('position', pos);
    geo.setAttribute('color', col);
    geo.setDrawRange(0, 0);
    // Additive blending: darker vertex colour reads as a fainter, older trail.
    const mat = new LineBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false });
    const lines = new LineSegments(geo, mat);
    lines.frustumCulled = false;
    lines.renderOrder = 3;
    return {
      lines, geo, pos, col, mat,
      pts: new Float32Array(MAX_POINTS_PER_TRAIL * 3),
      brk: new Uint8Array(MAX_POINTS_PER_TRAIL),
      tmp: ueToThree(0, 0, 0),
    };
  }, []);
  useEffect(() => () => { rig.geo.dispose(); rig.mat.dispose(); }, [rig]);

  // The selected player's whole path, built once per selection (static line).
  const full = useMemo(() => {
    if (!showFull || selectedId === null) return null;
    const seg: number[] = [];
    const t = ueToThree(0, 0, 0);
    let prev: [number, number, number] | null = null;
    replay.tracks.forEachSample(selectedId, 0, replay.data.meta.durationSec, (x, y, z, brk) => {
      ueToThree(x, y, z - FEET + 25, t);
      if (prev && !brk) seg.push(prev[0], prev[1], prev[2], t.x, t.y, t.z);
      prev = [t.x, t.y, t.z];
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(seg), 3));
    const l = new LineSegments(g, new LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, depthWrite: false }));
    l.frustumCulled = false;
    return l;
  }, [replay, selectedId, showFull]);
  useEffect(() => () => { full?.geometry.dispose(); (full?.material as LineBasicMaterial | undefined)?.dispose(); }, [full]);

  useFrame(() => {
    const { trailMode, selectedId: sel, hidden } = useApp.getState();
    if (trailMode === 'off') { rig.geo.setDrawRange(0, 0); return; }
    const t = engine.time;
    const ids: number[] = [];
    if (trailMode === 'selected') { if (sel !== null) ids.push(sel); }
    else for (let i = 0; i < frame.count && ids.length < MAX_TRAIL_PLAYERS; i++) ids.push(frame.ids[i]!);

    const P = rig.pos.array as Float32Array;
    const C = rig.col.array as Float32Array;
    const { pts, brk, tmp } = rig;
    const players = replay.data.players;
    let n = 0;

    for (const id of ids) {
      if (hidden.has(id) || n >= MAX_TRAIL_SEGMENTS - MAX_POINTS_PER_TRAIL) continue;
      const pl = players[id]!;
      const tc = teamColor(pl.team, pl.id, pl.isBot);

      // 1) collect this player's recent samples (oldest first)
      let m = 0;
      replay.tracks.forEachSample(id, t - TRAIL_SEC, t, (x, y, z, isBreak) => {
        if (m >= MAX_POINTS_PER_TRAIL) return;
        ueToThree(x, y, z - FEET + 25, tmp);
        pts[m * 3] = tmp.x; pts[m * 3 + 1] = tmp.y; pts[m * 3 + 2] = tmp.z;
        brk[m] = isBreak ? 1 : 0;
        m++;
      });
      // 2) attach the trail to the model's current interpolated position
      const slot = frame.slotOf[id]!;
      if (slot >= 0 && m > 0 && m < MAX_POINTS_PER_TRAIL) {
        pts[m * 3] = frame.pos[slot * 3]!; pts[m * 3 + 1] = frame.pos[slot * 3 + 1]! + 0.25; pts[m * 3 + 2] = frame.pos[slot * 3 + 2]!;
        brk[m] = 0;
        m++;
      }
      // 3) emit segments with an age fade (newest = brightest)
      for (let i = 1; i < m && n < MAX_TRAIL_SEGMENTS; i++) {
        if (brk[i]) continue;
        const f = 0.12 + 0.88 * (i / (m - 1));
        const o = n * 6;
        P[o] = pts[(i - 1) * 3]!; P[o + 1] = pts[(i - 1) * 3 + 1]!; P[o + 2] = pts[(i - 1) * 3 + 2]!;
        P[o + 3] = pts[i * 3]!; P[o + 4] = pts[i * 3 + 1]!; P[o + 5] = pts[i * 3 + 2]!;
        C[o] = C[o + 3] = tc.r * f; C[o + 1] = C[o + 4] = tc.g * f; C[o + 2] = C[o + 5] = tc.b * f;
        n++;
      }
    }
    rig.geo.setDrawRange(0, n * 2);
    rig.pos.needsUpdate = true;
    rig.col.needsUpdate = true;
  });

  return (
    <>
      <primitive object={rig.lines} />
      {full ? <primitive object={full} /> : null}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Event markers (rings + beams around recent events that have a position) */
/* ------------------------------------------------------------------ */
const MAX_MARKERS = 32;
const PAST_SEC = 9;
const LEAD_SEC = 0.3;

export function EventMarkers() {
  const replay = useApp((s) => s.replay)!;
  const rig = useMemo(() => {
    const ringGeo = new RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2);
    const beamGeo = new BoxGeometry(0.5, 1, 0.5).translate(0, 0.5, 0);
    const mat = (o: number) => new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: o, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
    const mk = (g: BufferGeometry, m: MeshBasicMaterial) => {
      const im = new InstancedMesh(g, m, MAX_MARKERS);
      im.instanceMatrix.setUsage(DynamicDrawUsage);
      im.instanceColor = new InstancedBufferAttribute(new Float32Array(MAX_MARKERS * 3), 3).setUsage(DynamicDrawUsage);
      im.frustumCulled = false; im.count = 0; im.renderOrder = 4;
      return im;
    };
    const rings = mk(ringGeo, mat(0.9));
    const beams = mk(beamGeo, mat(0.45));
    const group = new Group(); group.add(rings, beams);
    return { group, rings, beams, ringGeo, beamGeo };
  }, []);
  useEffect(() => () => { rig.ringGeo.dispose(); rig.beamGeo.dispose(); (rig.rings.material as MeshBasicMaterial).dispose(); (rig.beams.material as MeshBasicMaterial).dispose(); }, [rig]);

  const tmpM = useMemo(() => new Matrix4(), []);
  const tmpC = useMemo(() => new Color(), []);

  useFrame((state) => {
    const show = useApp.getState().showEvents;
    const t = engine.time;
    const cam = state.camera.position;
    let n = 0;
    if (show) {
      const ev = replay.data.events;
      // binary search first event with e.t >= t - PAST_SEC
      let lo = 0, hi = ev.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (ev[mid]!.t < t - PAST_SEC) lo = mid + 1; else hi = mid; }
      for (let i = lo; i < ev.length && n < MAX_MARKERS; i++) {
        const e = ev[i]!;
        if (e.t > t + LEAD_SEC) break;
        if (!e.position || e.type === 'storm') continue;
        const age = t - e.t;
        const k = Math.min(1, Math.max(0, age / PAST_SEC));
        const p = ueToThree(e.position.x, e.position.y, e.position.z - FEET);
        const d = Math.hypot(cam.x - p.x, cam.y - p.y, cam.z - p.z);
        const base = Math.max(1, d * 0.02);
        const radius = base * (1.5 + k * 5);
        tmpM.makeScale(radius, 1, radius).setPosition(p.x, p.y + 0.15, p.z);
        rig.rings.setMatrixAt(n, tmpM);
        const bh = (40 + d * 0.15) * (1 - k * 0.85);
        tmpM.makeScale(base * 0.5, bh, base * 0.5).setPosition(p.x, p.y, p.z);
        rig.beams.setMatrixAt(n, tmpM);
        tmpC.set(EVENT_COLOR[e.type]).multiplyScalar(1 - k * 0.8);
        rig.rings.setColorAt(n, tmpC); rig.beams.setColorAt(n, tmpC);
        n++;
      }
    }
    for (const m of [rig.rings, rig.beams]) { m.count = n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  });

  return <primitive object={rig.group} />;
}

