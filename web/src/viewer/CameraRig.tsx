import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { MathUtils, MOUSE, Vector3, type PerspectiveCamera } from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { FLAG, PAWN_CAPSULE_HALF_HEIGHT_CM } from '@shared/constants';
import { ueToThree } from '../core/coords';
import { newSample } from '../core/trackData';
import { engine } from '../state/engine';
import { useApp, type CameraMode } from '../state/store';
import { look } from './cameraState';
import { frame } from './frameState';

const FEET = PAWN_CAPSULE_HALF_HEIGHT_CM;
const isOrbit = (m: CameraMode) => m === 'free' || m === 'follow' || m === 'top';
const smooth = (x: number) => x * x * (3 - 2 * x);
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

interface Transition {
  /** performance.now() at start: transitions follow wall-clock time, not frame count. */
  startedAt: number;
  dur: number;
  fromPos: Vector3;
  fromTarget: Vector3;
  toPos: Vector3;
  toTarget: Vector3;
}

export function CameraRig() {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const controls = useRef<OrbitControlsImpl>(null);
  const replay = useApp((s) => s.replay)!;
  const mode = useApp((s) => s.cameraMode);
  const focus = useApp((s) => s.focus);
  const resetToken = useApp((s) => s.resetToken);
  const { bounds } = replay.data;

  const r = useRef({
    trans: null as Transition | null,
    prevMode: mode as CameraMode,
    lookAt: new Vector3(),
    tp: { yaw: 0, pitch: 0.32, dist: 7, zoom: 1 },
    cin: { angle: 0, focus: new Vector3(), init: false },
    specTarget: -1,
    specGoneAt: -1,
    firstPose: true,
    sample: newSample(),
    v: new Vector3(),
    w: new Vector3(),
  });

  /** Feet-based head position of a player right now, or null if not present. */
  const headOf = useMemo(() => {
    const out = new Vector3();
    return (id: number | null, add = 1.45): { pos: Vector3; yawDeg: number; flags: number; speed: number } | null => {
      if (id === null || id < 0) return null;
      const s = r.current.sample;
      if (!replay.tracks.sample(id, engine.time, s)) return null;
      const p = ueToThree(s.x, s.y, s.z - FEET + add * 100);
      out.set(p.x, p.y, p.z);
      return { pos: out, yawDeg: s.yaw, flags: s.flags, speed: s.speed };
    };
  }, [replay]);

  const pickTarget = (): number | null => {
    const sel = useApp.getState().selectedId;
    if (sel !== null && headOf(sel)) return sel;
    for (let i = 0; i < frame.count; i++) {
      const id = frame.ids[i]!;
      if (!replay.data.players[id]!.isBot) return id;
    }
    return frame.count > 0 ? frame.ids[0]! : null;
  };

  const startTransition = (toPos: Vector3, toTarget: Vector3, dur = 0.9) => {
    const c = controls.current;
    if (!c) return;
    r.current.trans = { startedAt: performance.now(), dur, fromPos: camera.position.clone(), fromTarget: c.target.clone(), toPos, toTarget };
    c.enabled = false;
  };

  const overview = (): { pos: Vector3; target: Vector3 } => {
    const b = bounds ?? { minX: -100_000, maxX: 100_000, minY: -100_000, maxY: 100_000, minZ: 0, maxZ: 0 };
    const c = ueToThree((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, b.minZ);
    const ext = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.01;
    const d = ext * 1.3;
    const elev = MathUtils.degToRad(50);
    return { target: new Vector3(c.x, c.y, c.z), pos: new Vector3(c.x, c.y + Math.sin(elev) * d, c.z + Math.cos(elev) * d) };
  };

  // Test hook (only present with ?e2e): lets browser checks read the live camera.
  useEffect(() => {
    const hook = (window as unknown as { __drop?: Record<string, unknown> }).__drop;
    if (hook) { hook.camera = camera; hook.controls = controls.current; hook.gl = gl; }
  }, [camera, gl]);

  /* ---- reset / initial framing ---- */
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const o = overview();
    if (r.current.firstPose) {
      r.current.firstPose = false;
      camera.position.copy(o.pos);
      c.target.copy(o.target);
      camera.lookAt(o.target);
      c.update();
    } else startTransition(o.pos, o.target, 1.1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetToken]);

  /* ---- mode changes ---- */
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const prev = r.current.prevMode;
    r.current.prevMode = mode;
    if (mode === 'top') {
      c.enableRotate = false;
      c.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
      c.minPolarAngle = c.maxPolarAngle = 0.0005;
    } else {
      c.enableRotate = true;
      c.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
      c.minPolarAngle = 0.05;
      c.maxPolarAngle = 1.52;
    }
    if (!isOrbit(mode)) {
      r.current.trans = null;
      c.enabled = false;
      r.current.lookAt.copy(isOrbit(prev) ? c.target : r.current.lookAt);
      r.current.cin.init = false;
      r.current.specTarget = mode === 'spectator' ? (useApp.getState().selectedId ?? -1) : -1;
      return;
    }
    if (!isOrbit(prev)) c.target.copy(r.current.lookAt);
    const from = camera.position.clone();
    const tgt = c.target.clone();
    const toPos = from.clone();
    const toTgt = tgt.clone();
    if (mode === 'follow') {
      const h = headOf(pickTarget());
      if (h) {
        toTgt.copy(h.pos);
        const dir = from.clone().sub(tgt);
        const dist = MathUtils.clamp(dir.length(), 12, 45);
        dir.normalize();
        if (dir.y < 0.3) dir.y = 0.3;
        dir.normalize();
        toPos.copy(toTgt).addScaledVector(dir, dist);
      }
    } else if (mode === 'top') {
      // Whole-island map view: centred on the playable bounds, high enough to fit them.
      const o = overview();
      const persp = camera as PerspectiveCamera;
      const b = bounds ?? { minX: -100_000, maxX: 100_000, minY: -100_000, maxY: 100_000, minZ: 0, maxZ: 0 };
      const ext = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.01;
      const height = (ext / 2 / Math.tan(MathUtils.degToRad(persp.fov / 2))) * (1.06 / Math.min(1, persp.aspect));
      toTgt.copy(o.target);
      toPos.set(o.target.x, o.target.y + height, o.target.z + height * 0.002);
    }
    c.target.copy(tgt);
    startTransition(toPos, toTgt, 0.9);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  /* ---- focus requests (event click, double click, "focus selected") ---- */
  useEffect(() => {
    const c = controls.current;
    if (!c || !focus || !isOrbit(useApp.getState().cameraMode)) return;
    const t = ueToThree(focus.pos.x, focus.pos.y, focus.pos.z - FEET + 100);
    const target = new Vector3(t.x, t.y, t.z);
    const toPos = new Vector3();
    if (useApp.getState().cameraMode === 'top') {
      // zoom in on the spot (never zoom out), keeping the straight-down view
      const h = Math.min(camera.position.y - c.target.y, Math.max(150, focus.distance * 6));
      toPos.set(target.x, target.y + h, target.z + h * 0.002);
    }
    else {
      const dir = camera.position.clone().sub(c.target).normalize();
      if (dir.y < 0.28) dir.y = 0.28;
      dir.normalize();
      toPos.copy(target).addScaledVector(dir, focus.distance);
    }
    startTransition(toPos, target, 0.8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.token]);

  /* ---- drag / wheel for third-person style modes ---- */
  useEffect(() => {
    const el = gl.domElement;
    let dragging = false;
    let lx = 0, ly = 0;
    const active = () => useApp.getState().cameraMode === 'third' || useApp.getState().cameraMode === 'spectator';
    const down = (e: PointerEvent) => { if (active()) { dragging = true; lx = e.clientX; ly = e.clientY; } };
    const up = () => { dragging = false; };
    const move = (e: PointerEvent) => {
      if (!dragging || !active()) return;
      const tp = r.current.tp;
      tp.yaw -= (e.clientX - lx) * 0.005;
      tp.pitch = MathUtils.clamp(tp.pitch + (e.clientY - ly) * 0.004, 0.04, 1.35);
      lx = e.clientX; ly = e.clientY;
    };
    const wheel = (e: WheelEvent) => {
      if (!active()) return;
      e.preventDefault();
      r.current.tp.dist = MathUtils.clamp(r.current.tp.dist * Math.exp(e.deltaY * 0.001), 2.5, 45);
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointermove', move);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointermove', move);
      el.removeEventListener('wheel', wheel);
    };
  }, [gl]);

  useFrame((_, dtRaw) => {
    const c = controls.current;
    if (!c) return;
    const dt = Math.min(dtRaw, 0.1);
    const st = r.current;
    const { cameraMode } = useApp.getState();
    const t = engine.time;

    if (st.trans) {
      const tr = st.trans;
      const progress = Math.min(1, (performance.now() - tr.startedAt) / 1000 / tr.dur);
      const a = smooth(progress);
      camera.position.lerpVectors(tr.fromPos, tr.toPos, a);
      c.target.lerpVectors(tr.fromTarget, tr.toTarget, a);
      camera.lookAt(c.target);
      if (progress >= 1) {
        st.trans = null;
        if (isOrbit(cameraMode)) { c.enabled = true; c.update(); }
      }
    } else if (cameraMode === 'follow') {
      const h = headOf(pickTarget());
      if (h) {
        st.v.copy(h.pos).sub(c.target).multiplyScalar(damp(10, dt));
        c.target.add(st.v);
        camera.position.add(st.v);
      }
    } else if (cameraMode === 'third' || cameraMode === 'spectator') {
      let id = useApp.getState().selectedId;
      if (cameraMode === 'spectator') {
        // Auto-switch: when the followed player is gone, jump to their killer, else the nearest player.
        if (st.specTarget < 0 || !headOf(st.specTarget)) {
          if (st.specGoneAt < 0) st.specGoneAt = t;
          if (t - st.specGoneAt > 1.2 || st.specTarget < 0) {
            let next = -1;
            const ev = replay.data.events.find((e) => e.targetId === st.specTarget && Math.abs(e.t - t) < 8 && e.actorId !== null && headOf(e.actorId));
            if (ev) next = ev.actorId!;
            if (next < 0) next = pickTarget() ?? -1;
            if (next >= 0) { st.specTarget = next; st.specGoneAt = -1; useApp.getState().select(next); }
          }
        } else st.specGoneAt = -1;
        id = st.specTarget >= 0 ? st.specTarget : id;
      } else if (id === null || !headOf(id)) id = pickTarget();
      const h = headOf(id);
      if (h) {
        const rotY = -(h.yawDeg * Math.PI) / 180;
        // Player forward is (-sin rotY, 0, -cos rotY), so "behind" is (sin rotY, cos rotY): azimuth = rotY.
        const az = rotY + st.tp.yaw;
        const sky = h.flags & (FLAG.SKYDIVING | FLAG.PARACHUTE) ? 2.4 : 1;
        st.tp.zoom += (sky - st.tp.zoom) * damp(2, dt);
        const dist = st.tp.dist * st.tp.zoom;
        const horiz = dist * Math.cos(st.tp.pitch);
        st.v.set(h.pos.x + Math.sin(az) * horiz, h.pos.y + dist * Math.sin(st.tp.pitch) + 0.3, h.pos.z + Math.cos(az) * horiz);
        camera.position.lerp(st.v, damp(7, dt));
        st.lookAt.lerp(h.pos, damp(12, dt));
        camera.lookAt(st.lookAt);
      }
    } else if (cameraMode === 'cinematic') {
      const cin = st.cin;
      // 1) what is interesting right now? a nearby event, else the selection, else a rotating pick
      let focusPos: Vector3 | null = null;
      let close = false;
      let best = Infinity;
      for (const e of replay.data.events) {
        if (!e.position || e.type === 'storm') continue;
        const d = Math.abs(e.t - t + 0.5);
        if (e.t > t + 5) break;
        if (e.t >= t - 2.5 && d < best) {
          best = d;
          const p = ueToThree(e.position.x, e.position.y, e.position.z - FEET + 100);
          focusPos = st.w.set(p.x, p.y, p.z);
          close = true;
        }
      }
      let flags = 0;
      if (!focusPos) {
        let id = useApp.getState().selectedId;
        if (id === null || !headOf(id)) {
          if (frame.count > 0) id = frame.ids[Math.floor(t / 12) % frame.count]!;
        }
        const h = headOf(id);
        if (h) { focusPos = st.w.copy(h.pos); flags = h.flags; }
      }
      if (focusPos) {
        if (!cin.init) { cin.focus.copy(focusPos); cin.init = true; }
        cin.focus.lerp(focusPos, damp(close ? 3.5 : 2.2, dt));
        cin.angle += dt * (close ? 0.12 : 0.2);
        const air = flags & (FLAG.SKYDIVING | FLAG.PARACHUTE);
        const dist = air ? 42 : close ? 12 : 17;
        const height = air ? 14 : close ? 4.5 : 6.5;
        st.v.set(cin.focus.x + Math.cos(cin.angle) * dist, cin.focus.y + height, cin.focus.z + Math.sin(cin.angle) * dist);
        camera.position.lerp(st.v, damp(2.2, dt));
        st.lookAt.lerp(cin.focus, damp(4, dt));
        camera.lookAt(st.lookAt);
      }
    }

    if (isOrbit(cameraMode) || st.trans) look.copy(c.target);
    else look.copy(st.lookAt);
  });

  return <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.09} minDistance={2} maxDistance={20000} zoomSpeed={1.1} screenSpacePanning />;
}
