import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Points, RingGeometry, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { FLAG, PAWN_CAPSULE_HALF_HEIGHT_CM } from '@shared/constants';
import { ueToThree, ueYawToThreeRotY } from '../core/coords';
import { teamColor } from '../core/palette';
import { newSample } from '../core/trackData';
import { engine } from '../state/engine';
import { useApp } from '../state/store';
import { ensureFrameCapacity, frame } from './frameState';

/** Body parts, each drawn as ONE InstancedMesh for all players (a handful of draw calls total). */
type Tint = 'body' | 'legs' | 'skin' | 'visor' | 'pack';
interface PartDef {
  key: string;
  geo: BufferGeometry;
  /** Pivot in model space (metres, feet at y=0, facing -Z). */
  pivot: [number, number, number];
  tint: Tint;
}

const box = (w: number, h: number, d: number, ty = 0) => new BoxGeometry(w, h, d).translate(0, ty, 0);

function makeParts(): PartDef[] {
  return [
    { key: 'torso', geo: box(0.46, 0.62, 0.26), pivot: [0, 1.12, 0], tint: 'body' },
    { key: 'head', geo: box(0.26, 0.26, 0.26), pivot: [0, 1.58, 0], tint: 'skin' },
    { key: 'visor', geo: box(0.2, 0.08, 0.06), pivot: [0, 1.6, -0.14], tint: 'visor' },
    { key: 'pack', geo: box(0.32, 0.42, 0.14), pivot: [0, 1.14, 0.2], tint: 'pack' },
    { key: 'legL', geo: box(0.18, 0.8, 0.2, -0.4), pivot: [-0.12, 0.8, 0], tint: 'legs' },
    { key: 'legR', geo: box(0.18, 0.8, 0.2, -0.4), pivot: [0.12, 0.8, 0], tint: 'legs' },
    { key: 'armL', geo: box(0.12, 0.58, 0.14, -0.29), pivot: [-0.3, 1.4, 0], tint: 'body' },
    { key: 'armR', geo: box(0.12, 0.58, 0.14, -0.29), pivot: [0.3, 1.4, 0], tint: 'body' },
  ];
}

// Both shaders include three's logarithmic-depth chunks: the canvas uses a log depth
// buffer, so custom shaders must write compatible depth or they are mis-occluded.
const DOT_VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute float aSize; attribute vec3 aColor; uniform float uPx; varying vec3 vColor; varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPx;
    vAlpha = smoothstep(35.0, 110.0, -mv.z);
    vColor = aColor;
    #include <logdepthbuf_vertex>
  }`;
const DOT_FRAG = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  varying vec3 vColor; varying float vAlpha;
  void main() {
    #include <logdepthbuf_fragment>
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float ring = smoothstep(0.62, 0.78, r);
    vec3 c = mix(vColor, vec3(0.04, 0.05, 0.07), ring);
    gl_FragColor = vec4(c, vAlpha * smoothstep(1.0, 0.9, r));
  }`;

const SKIN: [number, number, number] = [0.95, 0.66, 0.46];
const VISOR: [number, number, number] = [0.04, 0.06, 0.1];
const GRAVE_VISIBLE_SEC = 40;

export function PlayersLayer() {
  const replay = useApp((s) => s.replay)!;
  const gl = useThree((s) => s.gl);
  const max = Math.max(1, replay.data.players.length);

  const rig = useMemo(() => {
    ensureFrameCapacity(max);
    const group = new Group();
    const parts = makeParts();
    const material = new MeshStandardMaterial({ roughness: 0.62, metalness: 0.05, flatShading: true });
    const meshes = parts.map((p) => {
      const m = new InstancedMesh(p.geo, material, max);
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.instanceColor = new InstancedBufferAttribute(new Float32Array(max * 3), 3);
      m.instanceColor.setUsage(DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = true;
      m.count = 0;
      group.add(m);
      return m;
    });

    const canopyGeo = new SphereGeometry(1.2, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 1);
    const canopyMat = new MeshStandardMaterial({ roughness: 0.7, side: DoubleSide, flatShading: true });
    const canopy = new InstancedMesh(canopyGeo, canopyMat, max);
    canopy.instanceColor = new InstancedBufferAttribute(new Float32Array(max * 3), 3);
    canopy.instanceMatrix.setUsage(DynamicDrawUsage);
    canopy.frustumCulled = false; canopy.count = 0;
    group.add(canopy);

    const graveGeo = box(0.5, 0.9, 0.14, 0.45);
    const graveMat = new MeshStandardMaterial({ roughness: 0.9, flatShading: true });
    const grave = new InstancedMesh(graveGeo, graveMat, max);
    grave.instanceColor = new InstancedBufferAttribute(new Float32Array(max * 3), 3);
    grave.instanceMatrix.setUsage(DynamicDrawUsage);
    grave.frustumCulled = false; grave.count = 0; grave.castShadow = true;
    group.add(grave);

    // Fixed-pixel map dots: players stay findable when zoomed far out.
    const dotGeo = new BufferGeometry();
    const dotPos = new Float32Array(max * 3);
    const dotCol = new Float32Array(max * 3);
    const dotSize = new Float32Array(max);
    dotGeo.setAttribute('position', new BufferAttribute(dotPos, 3).setUsage(DynamicDrawUsage));
    dotGeo.setAttribute('aColor', new BufferAttribute(dotCol, 3).setUsage(DynamicDrawUsage));
    dotGeo.setAttribute('aSize', new BufferAttribute(dotSize, 1).setUsage(DynamicDrawUsage));
    dotGeo.setDrawRange(0, 0);
    const dotMat = new ShaderMaterial({ vertexShader: DOT_VERT, fragmentShader: DOT_FRAG, transparent: true, depthWrite: false, uniforms: { uPx: { value: 1 } } });
    const dots = new Points(dotGeo, dotMat);
    dots.frustumCulled = false; dots.renderOrder = 5;
    group.add(dots);

    // Selection / hover rings.
    const ringGeo = new RingGeometry(0.85, 1.05, 48).rotateX(-Math.PI / 2);
    const mkRing = (color: string) => {
      const m = new Mesh(ringGeo, new MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthTest: false, blending: AdditiveBlending, side: DoubleSide }));
      m.renderOrder = 10; m.visible = false; m.frustumCulled = false;
      group.add(m);
      return m;
    };
    const selRing = mkRing('#ff8a1f');
    const hovRing = mkRing('#45a8ff');
    const beamGeo = new BoxGeometry(0.08, 1, 0.08).translate(0, 0.5, 0);
    const beam = new Mesh(beamGeo, new MeshBasicMaterial({ color: '#ff8a1f', transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false }));
    beam.visible = false; beam.frustumCulled = false; beam.renderOrder = 9;
    group.add(beam);

    return { group, parts, meshes, material, canopy, canopyGeo, canopyMat, grave, graveGeo, graveMat, dots, dotGeo, dotMat, dotPos, dotCol, dotSize, selRing, hovRing, ringGeo, beam, beamGeo };
  }, [max]);

  useEffect(() => {
    rig.dotMat.uniforms.uPx!.value = gl.getPixelRatio();
    return () => {
      for (const p of rig.parts) p.geo.dispose();
      for (const m of rig.meshes) m.dispose();
      rig.material.dispose(); rig.canopy.dispose(); rig.canopyGeo.dispose(); rig.canopyMat.dispose();
      rig.grave.dispose(); rig.graveGeo.dispose(); rig.graveMat.dispose();
      rig.dotGeo.dispose(); rig.dotMat.dispose(); rig.ringGeo.dispose();
      (rig.selRing.material as MeshBasicMaterial).dispose(); (rig.hovRing.material as MeshBasicMaterial).dispose();
      rig.beamGeo.dispose(); (rig.beam.material as MeshBasicMaterial).dispose();
    };
  }, [rig, gl]);

  // Last known position of every player, for grave markers.
  const lastKnown = useMemo(() => {
    const s = newSample();
    return replay.data.players.map((p) => {
      const lt = replay.tracks.lastTime(p.id);
      if (lt === null || !replay.tracks.sample(p.id, lt, s)) return null;
      return { x: s.x, y: s.y, z: s.z, yaw: s.yaw };
    });
  }, [replay]);

  const scratch = useMemo(() => ({
    s: newSample(), p: new Vector3(), tmp: ueToThree(0, 0, 0), body: new Matrix4(), local: new Matrix4(), part: new Matrix4(), lean: new Matrix4(),
    base: new Matrix4(), color: new Color(), phase: new Float32Array(max),
    pivotBack: new Matrix4(), pivotFwd: new Matrix4(),
  }), [max]);

  useFrame((state, dtRaw) => {
    const perf = (window as unknown as { __drop?: Record<string, number> }).__drop; // diagnostics, only with ?e2e
    const perfStart = perf ? performance.now() : 0;
    const dt = Math.min(dtRaw, 0.1);
    const { players } = replay.data;
    const t = engine.time;
    const app = useApp.getState();
    const { hidden, selectedId, hoveredId } = app;
    const { s, body, local, part, lean, base, color, phase } = scratch;
    frame.time = t;
    frame.slotOf.fill(-1);

    let n = 0;
    let canopies = 0;
    let graves = 0;
    const cam = state.camera.position;
    const px = gl.getPixelRatio();
    rig.dotMat.uniforms.uPx!.value = px;

    for (let i = 0; i < players.length; i++) {
      const p = players[i]!;
      if (hidden.has(p.id)) continue;
      const tc = teamColor(p.team, p.id, p.isBot);

      // Grave marker at the last known position after elimination.
      if (p.eliminatedAt !== null && t >= p.eliminatedAt && t - p.eliminatedAt < GRAVE_VISIBLE_SEC) {
        const lk = lastKnown[i];
        if (lk) {
          ueToThree(lk.x, lk.y, lk.z - PAWN_CAPSULE_HALF_HEIGHT_CM, scratch.tmp);
          part.makeRotationY(ueYawToThreeRotY(lk.yaw)).setPosition(scratch.tmp.x, scratch.tmp.y, scratch.tmp.z);
          rig.grave.setMatrixAt(graves, part);
          rig.grave.setColorAt(graves, color.setRGB(tc.r * 0.45 + 0.1, tc.g * 0.45 + 0.1, tc.b * 0.45 + 0.1));
          graves++;
        }
      }

      if (!replay.tracks.sample(p.id, t, s)) continue;
      const feet = ueToThree(s.x, s.y, s.z - PAWN_CAPSULE_HALF_HEIGHT_CM, scratch.tmp);
      const speedMs = s.speed * 0.01;
      const f = s.flags;
      const selected = p.id === selectedId;

      frame.slotOf[p.id] = n;
      frame.ids[n] = p.id;
      frame.pos[n * 3] = feet.x; frame.pos[n * 3 + 1] = feet.y; frame.pos[n * 3 + 2] = feet.z;
      frame.flags[n] = f;

      // Pose from real pawn state flags.
      const skydiving = !!(f & FLAG.SKYDIVING) && !(f & FLAG.PARACHUTE);
      const gliding = !!(f & FLAG.PARACHUTE);
      const knocked = !!(f & FLAG.DBNO);
      const seated = !!(f & FLAG.VEHICLE);
      const crouched = !!(f & FLAG.CROUCHED);
      let leanAngle = 0;
      let leanPivotY = 0.85;
      if (skydiving) leanAngle = 1.3;
      else if (knocked) { leanAngle = 1.5; leanPivotY = 0; }
      let legSwing = 0, armSwing = 0, armSpread = 0, armUp = 0, legSit = 0;
      if (skydiving) { armSpread = 1.15; legSwing = 0.25; }
      else if (gliding) { armUp = 2.6; legSwing = 0.1; }
      else if (seated) { legSit = 1.45; armUp = 0.9; }
      else if (!knocked) {
        phase[i] = ((phase[i] ?? 0) + dt * (3 + speedMs * 1.6)) % (Math.PI * 200);
        const amp = Math.min(0.85, speedMs * 0.2);
        legSwing = Math.sin(phase[i]!) * amp;
        armSwing = -legSwing * 0.8;
      } else { phase[i] = ((phase[i] ?? 0) + dt * 2) % (Math.PI * 200); legSwing = Math.sin(phase[i]!) * 0.15; }

      base.makeRotationY(ueYawToThreeRotY(s.yaw)).setPosition(feet.x, feet.y, feet.z);
      const sy = crouched ? 0.82 : 1;
      if (sy !== 1) base.multiply(local.makeScale(1, sy, 1));
      if (leanAngle) {
        scratch.pivotFwd.makeTranslation(0, leanPivotY, 0);
        scratch.pivotBack.makeTranslation(0, -leanPivotY, 0);
        lean.makeRotationX(-leanAngle);
        body.copy(base).multiply(scratch.pivotFwd).multiply(lean).multiply(scratch.pivotBack);
      } else body.copy(base);

      const sel = selected ? 1.5 : 1;
      const dim = knocked ? 0.6 : 1;
      for (let k = 0; k < rig.parts.length; k++) {
        const def = rig.parts[k]!;
        let rx = 0, rz = 0;
        switch (def.key) {
          case 'legL': rx = legSwing + legSit; break;
          case 'legR': rx = -legSwing + legSit; break;
          case 'armL': rx = armSwing + armUp; rz = -armSpread; break;
          case 'armR': rx = -armSwing + armUp; rz = armSpread; break;
          default: break;
        }
        local.makeRotationX(rx);
        if (rz) { part.makeRotationZ(rz); local.premultiply(part); }
        local.setPosition(def.pivot[0], def.pivot[1], def.pivot[2]);
        part.multiplyMatrices(body, local);
        const mesh = rig.meshes[k]!;
        mesh.setMatrixAt(n, part);
        let r: number, g: number, b: number;
        switch (def.tint) {
          case 'skin': [r, g, b] = SKIN; break;
          case 'visor': [r, g, b] = VISOR; break;
          case 'legs': r = tc.r * 0.55; g = tc.g * 0.55; b = tc.b * 0.55; break;
          case 'pack': r = tc.r * 0.4; g = tc.g * 0.4; b = tc.b * 0.4; break;
          default: r = tc.r; g = tc.g; b = tc.b;
        }
        if (def.tint !== 'visor') {
          if (knocked && def.tint === 'body') { r = r * 0.7 + 0.3; g *= 0.55; b *= 0.55; }
          r *= sel * dim; g *= sel * dim; b *= sel * dim;
        }
        mesh.setColorAt(n, color.setRGB(r, g, b));
      }

      if (gliding) {
        part.makeScale(1.3, 1, 1.3).setPosition(feet.x, feet.y + 3.4, feet.z);
        rig.canopy.setMatrixAt(canopies, part);
        rig.canopy.setColorAt(canopies, color.setRGB(tc.r, tc.g, tc.b));
        canopies++;
      }

      // map dot
      rig.dotPos[n * 3] = feet.x; rig.dotPos[n * 3 + 1] = feet.y + 2.2; rig.dotPos[n * 3 + 2] = feet.z;
      rig.dotCol[n * 3] = tc.r; rig.dotCol[n * 3 + 1] = tc.g; rig.dotCol[n * 3 + 2] = tc.b;
      rig.dotSize[n] = selected ? 15 : p.id === hoveredId ? 12 : 8;
      n++;
    }
    frame.count = n;

    for (const m of rig.meshes) { m.count = n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    rig.canopy.count = canopies; rig.canopy.instanceMatrix.needsUpdate = true; if (rig.canopy.instanceColor) rig.canopy.instanceColor.needsUpdate = true;
    rig.grave.count = graves; rig.grave.instanceMatrix.needsUpdate = true; if (rig.grave.instanceColor) rig.grave.instanceColor.needsUpdate = true;
    rig.dotGeo.setDrawRange(0, n);
    (rig.dotGeo.getAttribute('position') as BufferAttribute).needsUpdate = true;
    (rig.dotGeo.getAttribute('aColor') as BufferAttribute).needsUpdate = true;
    (rig.dotGeo.getAttribute('aSize') as BufferAttribute).needsUpdate = true;

    // rings follow selected / hovered players and keep a readable on-screen size
    const place = (mesh: Mesh, id: number | null) => {
      const slot = id === null ? -1 : frame.slotOf[id]!;
      mesh.visible = slot >= 0;
      if (slot < 0) return;
      const x = frame.pos[slot * 3]!, y = frame.pos[slot * 3 + 1]!, z = frame.pos[slot * 3 + 2]!;
      const d = Math.hypot(cam.x - x, cam.y - y, cam.z - z);
      const sc = Math.max(1, d * 0.018);
      mesh.position.set(x, y + 0.08, z);
      mesh.scale.set(sc, 1, sc);
    };
    place(rig.selRing, selectedId);
    place(rig.hovRing, hoveredId !== selectedId ? hoveredId : null);
    const bslot = selectedId === null ? -1 : frame.slotOf[selectedId]!;
    const bd = bslot >= 0 ? Math.hypot(cam.x - frame.pos[bslot * 3]!, cam.y - frame.pos[bslot * 3 + 1]!, cam.z - frame.pos[bslot * 3 + 2]!) : 0;
    // The beam helps finding a player from afar; up close or from straight above it is only clutter.
    rig.beam.visible = bslot >= 0 && bd > 30 && app.cameraMode !== 'top';
    if (rig.beam.visible) {
      const d = bd;
      rig.beam.position.set(frame.pos[bslot * 3]!, frame.pos[bslot * 3 + 1]!, frame.pos[bslot * 3 + 2]!);
      rig.beam.scale.set(Math.max(1, d * 0.012), 30 + d * 0.05, Math.max(1, d * 0.012));
    }
    if (perf) perf.playersMs = (perf.playersMs ?? 0) * 0.9 + (performance.now() - perfStart) * 0.1;
  });

  return <primitive object={rig.group} />;
}
