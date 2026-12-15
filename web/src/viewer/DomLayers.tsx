import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Vector3 } from 'three';
import { teamColor } from '../core/palette';
import { newSample } from '../core/trackData';
import { engine } from '../state/engine';
import { useApp } from '../state/store';
import { frame } from './frameState';

const POOL = 48;
const AUTO_RANGE_M = 260;

interface Slot {
  el: HTMLDivElement;
  dot: HTMLElement;
  text: HTMLElement;
  id: number;
}

/**
 * Player name tags as a pooled DOM overlay, positioned imperatively every
 * frame (no React re-render, crisp text, no font download).
 */
export function NameTags() {
  const gl = useThree((s) => s.gl);
  const slots = useRef<Slot[]>([]);
  const root = useRef<HTMLDivElement | null>(null);
  const v = useRef(new Vector3());
  const order = useRef<{ slot: number; d: number }[]>([]);

  useEffect(() => {
    const host = gl.domElement.parentElement;
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'pointer-events-none absolute inset-0 overflow-hidden';
    el.dataset.testid = 'name-tags';
    host.appendChild(el);
    root.current = el;
    slots.current = Array.from({ length: POOL }, () => {
      const d = document.createElement('div');
      d.className = 'name-tag';
      d.style.display = 'none';
      const dot = document.createElement('i');
      const text = document.createElement('span');
      d.append(dot, text);
      el.appendChild(d);
      return { el: d, dot, text, id: -1 };
    });
    return () => { el.remove(); slots.current = []; };
  }, [gl]);

  useFrame((state) => {
    const { replay, labelMode, selectedId, hoveredId, hidden } = useApp.getState();
    const pool = slots.current;
    if (!replay || pool.length === 0) return;
    const cam = state.camera;
    cam.updateMatrixWorld();
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    const { width, height } = state.size;
    const players = replay.data.players;
    const selTeam = selectedId !== null ? players[selectedId]?.team ?? null : null;

    // choose who gets a tag
    const list = order.current;
    list.length = 0;
    for (let i = 0; i < frame.count; i++) {
      const id = frame.ids[i]!;
      if (hidden.has(id)) continue;
      const d = Math.hypot(cam.position.x - frame.pos[i * 3]!, cam.position.y - frame.pos[i * 3 + 1]!, cam.position.z - frame.pos[i * 3 + 2]!);
      const priority = id === selectedId || id === hoveredId;
      const mate = selTeam !== null && players[id]!.team === selTeam && labelMode !== 'off';
      if (priority) list.push({ slot: i, d: -1 });
      else if (mate) list.push({ slot: i, d: 0.5 });
      else if (labelMode === 'all' || (labelMode === 'auto' && d < AUTO_RANGE_M)) list.push({ slot: i, d });
    }
    list.sort((a, b) => a.d - b.d);

    let used = 0;
    for (const item of list) {
      if (used >= pool.length) break;
      const i = item.slot;
      const id = frame.ids[i]!;
      const vec = v.current.set(frame.pos[i * 3]!, frame.pos[i * 3 + 1]! + 2.2, frame.pos[i * 3 + 2]!).project(cam);
      if (vec.z > 1 || vec.z < -1 || Math.abs(vec.x) > 1.1 || Math.abs(vec.y) > 1.1) continue;
      const s = pool[used++]!;
      if (s.id !== id) {
        const p = players[id]!;
        s.id = id;
        s.text.textContent = p.name;
        s.dot.style.background = teamColor(p.team, p.id, p.isBot).css;
      }
      s.el.classList.toggle('is-selected', id === selectedId);
      s.el.style.display = 'flex';
      s.el.style.transform = `translate3d(${((vec.x * 0.5 + 0.5) * width).toFixed(1)}px, ${((-vec.y * 0.5 + 0.5) * height).toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
    for (let k = used; k < pool.length; k++) if (pool[k]!.el.style.display !== 'none') pool[k]!.el.style.display = 'none';
  });
  return null;
}

/**
 * Screen-space picking: the nearest visible player within a few pixels of the
 * pointer wins. Works identically for 1.8 m models and far-away map dots, and
 * never fights the orbit controls (a click is a press and release < 5 px apart).
 */
export function Picker() {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const sizeRef = useRef(size);
  sizeRef.current = size;

  useEffect(() => {
    const el = gl.domElement;
    const v = new Vector3();
    const sample = newSample();

    const nearest = (cx: number, cy: number, maxPx: number): number | null => {
      const rect = el.getBoundingClientRect();
      const mx = cx - rect.left;
      const my = cy - rect.top;
      camera.updateMatrixWorld();
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      const { hidden } = useApp.getState();
      let best: number | null = null;
      let bestD = maxPx;
      for (let i = 0; i < frame.count; i++) {
        const id = frame.ids[i]!;
        if (hidden.has(id)) continue;
        v.set(frame.pos[i * 3]!, frame.pos[i * 3 + 1]! + 1, frame.pos[i * 3 + 2]!).project(camera);
        if (v.z > 1 || v.z < -1) continue;
        const sx = (v.x * 0.5 + 0.5) * sizeRef.current.width;
        const sy = (-v.y * 0.5 + 0.5) * sizeRef.current.height;
        const d = Math.hypot(sx - mx, sy - my);
        if (d < bestD) { bestD = d; best = id; }
      }
      return best;
    };

    let raf = 0;
    let pending: PointerEvent | null = null;
    const move = (e: PointerEvent) => {
      if (e.buttons) return; // dragging: do not hover-pick
      pending = e;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!pending) return;
        const id = nearest(pending.clientX, pending.clientY, 16);
        useApp.getState().setHovered(id);
        el.style.cursor = id !== null ? 'pointer' : '';
      });
    };
    let down: { x: number; y: number; t: number } | null = null;
    const pd = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; };
    const pu = (e: PointerEvent) => {
      if (!down || e.button !== 0) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (moved < 5 && performance.now() - down.t < 450) {
        const id = nearest(e.clientX, e.clientY, 22);
        if (id !== null) useApp.getState().select(id);
      }
      down = null;
    };
    const dbl = () => {
      const { selectedId, replay, requestFocus } = useApp.getState();
      if (selectedId === null || !replay) return;
      if (replay.tracks.sample(selectedId, engine.time, sample)) requestFocus({ x: sample.x, y: sample.y, z: sample.z }, 35);
    };
    const leave = () => { useApp.getState().setHovered(null); el.style.cursor = ''; };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerdown', pd);
    el.addEventListener('pointerup', pu);
    el.addEventListener('dblclick', dbl);
    el.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerdown', pd);
      el.removeEventListener('pointerup', pu);
      el.removeEventListener('dblclick', dbl);
      el.removeEventListener('pointerleave', leave);
    };
  }, [gl, camera]);
  return null;
}

