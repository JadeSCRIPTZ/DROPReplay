import { create } from 'zustand';
import type { LoadedReplay } from '../core/replay';
import type { V3 } from '../core/coords';
import { engine } from './engine';

export type CameraMode = 'free' | 'follow' | 'third' | 'top' | 'cinematic' | 'spectator';
export type TrailMode = 'off' | 'selected' | 'all';
export type LabelMode = 'auto' | 'all' | 'off';
export type RightTab = 'events' | 'stats' | 'map';

export const CAMERA_MODES: { id: CameraMode; label: string; key: string; hint: string }[] = [
  { id: 'free', label: 'Free', key: '1', hint: 'Orbit, pan and zoom freely' },
  { id: 'follow', label: 'Follow', key: '2', hint: 'Orbit around the selected player' },
  { id: 'third', label: 'Third person', key: '3', hint: 'Behind the selected player' },
  { id: 'top', label: 'Top down', key: '4', hint: 'Bird\u2019s-eye map view' },
  { id: 'cinematic', label: 'Cinematic', key: '5', hint: 'Automatic framing of the action' },
  { id: 'spectator', label: 'Spectator', key: '6', hint: 'Third person with auto-switching' },
];

export interface FocusRequest {
  token: number;
  /** Unreal coordinates. */
  pos: V3;
  /** Metres from the target. */
  distance: number;
}

export interface MapTexture {
  url: string;
  name: string;
  /** Extent the image covers, in Unreal units (north = top of the image). */
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

export interface UserModel {
  id: number;
  url: string;
  name: string;
  /** Unreal units. */
  x: number;
  y: number;
  z: number;
  scale: number;
}

interface AppState {
  view: 'dashboard' | 'viewer';
  replay: LoadedReplay | null;
  selectedId: number | null;
  hoveredId: number | null;
  hidden: ReadonlySet<number>;
  cameraMode: CameraMode;
  trailMode: TrailMode;
  labelMode: LabelMode;
  showGrid: boolean;
  showStorm: boolean;
  showEvents: boolean;
  showFullPath: boolean;
  leftOpen: boolean;
  rightOpen: boolean;
  rightTab: RightTab;
  focus: FocusRequest | null;
  resetToken: number;
  mapTexture: MapTexture | null;
  useMapTexture: boolean;
  models: UserModel[];

  openReplay(r: LoadedReplay): void;
  closeReplay(): void;
  select(id: number | null): void;
  setHovered(id: number | null): void;
  toggleHidden(id: number): void;
  setHiddenMany(ids: number[], hidden: boolean): void;
  showAllPlayers(): void;
  setCameraMode(m: CameraMode): void;
  set<K extends keyof AppState>(key: K, value: AppState[K]): void;
  requestFocus(pos: V3, distance?: number): void;
  resetCamera(): void;
  setMapTexture(t: MapTexture | null): void;
  addModel(m: Omit<UserModel, 'id'>): void;
  updateModel(id: number, patch: Partial<UserModel>): void;
  removeModel(id: number): void;
}

let focusToken = 0;
let modelId = 0;

export const useApp = create<AppState>()((set, get) => ({
  view: 'dashboard',
  replay: null,
  selectedId: null,
  hoveredId: null,
  hidden: new Set(),
  cameraMode: 'free',
  trailMode: 'selected',
  labelMode: 'auto',
  showGrid: false,
  showStorm: true,
  showEvents: true,
  showFullPath: false,
  leftOpen: true,
  rightOpen: true,
  rightTab: 'events',
  focus: null,
  resetToken: 0,
  mapTexture: null,
  useMapTexture: true,
  models: [],

  openReplay(r) {
    engine.pause();
    engine.setDuration(r.data.meta.durationSec);
    engine.seek(0);
    const prev = get();
    if (prev.mapTexture) URL.revokeObjectURL(prev.mapTexture.url);
    for (const m of prev.models) URL.revokeObjectURL(m.url);
    set({ replay: r, view: 'viewer', selectedId: null, hoveredId: null, hidden: new Set(), cameraMode: 'free', mapTexture: null, models: [], resetToken: get().resetToken + 1 });
  },
  closeReplay() {
    engine.pause();
    const prev = get();
    if (prev.mapTexture) URL.revokeObjectURL(prev.mapTexture.url);
    for (const m of prev.models) URL.revokeObjectURL(m.url);
    set({ view: 'dashboard', replay: null, selectedId: null, hoveredId: null, mapTexture: null, models: [] });
  },
  select: (id) => set({ selectedId: id }),
  setHovered: (id) => (get().hoveredId === id ? undefined : set({ hoveredId: id })),
  toggleHidden(id) {
    const next = new Set(get().hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    set({ hidden: next });
  },
  setHiddenMany(ids, hidden) {
    const next = new Set(get().hidden);
    for (const id of ids) {
      if (hidden) next.add(id);
      else next.delete(id);
    }
    set({ hidden: next });
  },
  showAllPlayers: () => set({ hidden: new Set() }),
  setCameraMode: (m) => set({ cameraMode: m }),
  set: (key, value) => set({ [key]: value } as Partial<AppState>),
  requestFocus: (pos, distance = 60) => set({ focus: { token: ++focusToken, pos, distance } }),
  resetCamera: () => set({ resetToken: get().resetToken + 1, cameraMode: 'free' }),
  setMapTexture(t) {
    const prev = get().mapTexture;
    if (prev) URL.revokeObjectURL(prev.url);
    set({ mapTexture: t });
  },
  addModel: (m) => set({ models: [...get().models, { ...m, id: ++modelId }] }),
  updateModel: (id, patch) => set({ models: get().models.map((m) => (m.id === id ? { ...m, ...patch } : m)) }),
  removeModel(id) {
    const m = get().models.find((x) => x.id === id);
    if (m) URL.revokeObjectURL(m.url);
    set({ models: get().models.filter((x) => x.id !== id) });
  },
}));
