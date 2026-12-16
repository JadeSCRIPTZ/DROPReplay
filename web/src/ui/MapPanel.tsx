import { Box, Image as ImageIcon, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { cx } from '../lib/format';
import { groundHeightAt } from '../viewer/terrainGeometry';
import { useApp, type LabelMode, type TrailMode } from '../state/store';

const Toggle = ({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) => (
  <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
    <span className="text-ink-200">{label}</span>
    <button role="switch" aria-checked={on} onClick={() => set(!on)} className={cx('relative h-5 w-9 rounded-full border transition', on ? 'border-flame-500/60 bg-flame-500/30' : 'border-white/10 bg-ink-700')}>
      <span className={cx('absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white transition-all', on ? 'left-[18px]' : 'left-0.5')} />
    </button>
  </label>
);

const Segmented = <T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) => (
  <div className="flex items-center justify-between gap-3 text-sm">
    <span className="text-ink-200">{label}</span>
    <div className="seg">{options.map((o) => <button key={o.id} className={cx(value === o.id && 'is-on')} onClick={() => onChange(o.id)}>{o.label}</button>)}</div>
  </div>
);

const Num = ({ label, value, onChange, step = 100 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) => (
  <label className="block text-[11px] text-ink-400">{label}
    <input type="number" className="field mt-0.5 !py-1 font-mono text-xs" value={Math.round(value * 100) / 100} step={step} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && onChange(e.target.valueAsNumber)} />
  </label>
);

export function MapPanel() {
  const s = useApp();
  const replay = s.replay!;
  const { ground, bounds } = replay.data;
  const tex = useRef<HTMLInputElement>(null);
  const glb = useRef<HTMLInputElement>(null);
  const b = bounds ?? { minX: -100000, maxX: 100000, minY: -100000, maxY: 100000, minZ: 0, maxZ: 0 };

  const terrainNote =
    ground?.source === 'replay-footprints' ? 'Inferred from where grounded players actually stood (real data). Dark areas were never walked on and are interpolated.'
    : ground?.source === 'procedural' ? 'Procedural placeholder terrain from the demo generator. Not a real map.'
    : 'No ground data in this replay: a flat plane is shown.';

  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3" data-testid="map-panel">
      <section className="space-y-2.5">
        <h3 className="eyebrow">Display</h3>
        <Toggle label="Storm circle" on={s.showStorm} set={(v) => s.set('showStorm', v)} />
        <Toggle label="Event markers" on={s.showEvents} set={(v) => s.set('showEvents', v)} />
        <Toggle label="Coordinate grid (250 m)" on={s.showGrid} set={(v) => s.set('showGrid', v)} />
        <Toggle label="Full path of selected player" on={s.showFullPath} set={(v) => s.set('showFullPath', v)} />
        <Segmented<TrailMode> label="Movement trails" value={s.trailMode} onChange={(v) => s.set('trailMode', v)} options={[{ id: 'off', label: 'Off' }, { id: 'selected', label: 'Selected' }, { id: 'all', label: 'All' }]} />
        <Segmented<LabelMode> label="Name tags" value={s.labelMode} onChange={(v) => s.set('labelMode', v)} options={[{ id: 'auto', label: 'Auto' }, { id: 'all', label: 'All' }, { id: 'off', label: 'Off' }]} />
      </section>

      <section>
        <h3 className="eyebrow mb-1.5">Terrain</h3>
        <p className="text-xs leading-relaxed text-ink-300" data-testid="terrain-note">{terrainNote}</p>
        <p className="mt-1.5 text-[11px] leading-relaxed text-ink-500">DROPReplay does not ship Fortnite map art or models. Add your own below to dress the scene.</p>
      </section>

      <section className="space-y-2">
        <h3 className="eyebrow">Map texture</h3>
        <p className="text-[11px] text-ink-400">A top-down image of the island (north = top). Enter the Unreal-unit extent it covers.</p>
        <input ref={tex} type="file" accept="image/png,image/jpeg,image/webp" hidden data-testid="texture-input" onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) s.setMapTexture({ url: URL.createObjectURL(f), name: f.name, bounds: { minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY } });
          e.target.value = '';
        }} />
        {s.mapTexture ? (
          <div className="space-y-2 rounded-lg border border-white/[0.07] bg-ink-850 p-2.5">
            <div className="flex items-center justify-between gap-2 text-xs"><span className="flex min-w-0 items-center gap-1.5"><ImageIcon size={13} className="flex-none text-volt-300" /><span className="truncate">{s.mapTexture.name}</span></span>
              <button className="btn-icon h-6 w-6" onClick={() => s.setMapTexture(null)} aria-label="Remove texture"><Trash2 size={13} /></button></div>
            <Toggle label="Apply to terrain" on={s.useMapTexture} set={(v) => s.set('useMapTexture', v)} />
            <div className="grid grid-cols-2 gap-2">
              {(['minX', 'maxX', 'minY', 'maxY'] as const).map((k) => <Num key={k} label={`${k} (UE)`} value={s.mapTexture!.bounds[k]} onChange={(v) => s.setMapTexture({ ...s.mapTexture!, bounds: { ...s.mapTexture!.bounds, [k]: v } })} />)}
            </div>
            {!ground && <div className="text-[11px] text-flame-300">The texture needs a terrain mesh to be drawn on; this replay has none.</div>}
          </div>
        ) : <button className="btn w-full" onClick={() => tex.current?.click()}><ImageIcon size={14} /> Add map texture</button>}
      </section>

      <section className="space-y-2">
        <h3 className="eyebrow">3D assets</h3>
        <p className="text-[11px] text-ink-400">Load your own .glb / .gltf (buildings, props). Positions are in Unreal units (cm).</p>
        <input ref={glb} type="file" accept=".glb,.gltf,model/gltf-binary" hidden data-testid="model-input" onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            // Start on the (inferred) ground at the map centre, not at sea level.
            const x = (b.minX + b.maxX) / 2, y = (b.minY + b.maxY) / 2;
            s.addModel({ url: URL.createObjectURL(f), name: f.name, x, y, z: (ground ? groundHeightAt(ground, x, y) : null) ?? b.minZ, scale: 1 });
          }
          e.target.value = '';
        }} />
        <button className="btn w-full" onClick={() => glb.current?.click()}><Box size={14} /> Add 3D model</button>
        {s.models.map((m) => (
          <div key={m.id} className="space-y-2 rounded-lg border border-white/[0.07] bg-ink-850 p-2.5">
            <div className="flex items-center justify-between gap-2 text-xs"><span className="truncate">{m.name}</span><button className="btn-icon h-6 w-6" onClick={() => s.removeModel(m.id)} aria-label={`Remove ${m.name}`}><Trash2 size={13} /></button></div>
            <div className="grid grid-cols-2 gap-2">
              <Num label="X (UE)" value={m.x} onChange={(v) => s.updateModel(m.id, { x: v })} />
              <Num label="Y (UE)" value={m.y} onChange={(v) => s.updateModel(m.id, { y: v })} />
              <Num label="Z (UE)" value={m.z} onChange={(v) => s.updateModel(m.id, { z: v })} />
              <Num label="Scale" value={m.scale} step={0.1} onChange={(v) => s.updateModel(m.id, { scale: Math.max(0.001, v) })} />
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
