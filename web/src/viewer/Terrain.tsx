import { useFrame, useLoader } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { DirectionalLight, DoubleSide, GridHelper, MeshStandardMaterial, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import { PAWN_CAPSULE_HALF_HEIGHT_CM } from '@shared/constants';
import { ueToThree } from '../core/coords';
import { useApp } from '../state/store';
import { buildTerrainGeometry } from './terrainGeometry';

/** Where the ground sits when there is no heightmap, in Three metres. */
function flatY(minZ: number | undefined): number {
  return ((minZ ?? 0) - PAWN_CAPSULE_HALF_HEIGHT_CM) * 0.01;
}

/** The terrain surface. `tex` is optional; hooks here run unconditionally. */
function TerrainSurface({ tex }: { tex: Texture | null }) {
  const replay = useApp((s) => s.replay)!;
  const mapTexture = useApp((s) => s.mapTexture);
  const { ground, bounds } = replay.data;

  const geometry = useMemo(
    () => (ground ? buildTerrainGeometry(ground, tex && mapTexture ? mapTexture.bounds : null) : null),
    [ground, tex, mapTexture],
  );
  useEffect(() => () => geometry?.dispose(), [geometry]);

  const material = useMemo(() => {
    const m = new MeshStandardMaterial({ vertexColors: !tex, map: tex ?? null, roughness: 0.97, metalness: 0, side: DoubleSide });
    // World-space 10 m / 100 m grid drawn in the shader: gives scale and motion cues without
    // any texture, and fades out when lines would be thinner than a pixel.
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWPos;
          float gridLine(vec2 p, float s) {
            vec2 q = p / s; vec2 w = fwidth(q);
            vec2 g = abs(fract(q - 0.5) - 0.5) / max(w, vec2(1e-4));
            float l = 1.0 - min(min(g.x, g.y), 1.0);
            return l * (1.0 - smoothstep(0.25, 0.8, max(w.x, w.y)));
          }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float gMinor = gridLine(vWPos.xz, 10.0);
          float gMajor = gridLine(vWPos.xz, 100.0);
          diffuseColor.rgb *= 1.0 - 0.14 * gMinor - 0.2 * gMajor;
          diffuseColor.rgb += vec3(0.04, 0.06, 0.09) * gMajor;`);
    };
    m.customProgramCacheKey = () => 'dropreplay-terrain-grid';
    return m;
  }, [tex]);
  useEffect(() => () => material.dispose(), [material]);

  const y = flatY(bounds?.minZ);
  const lowest = ground ? ground.heights.reduce((a, b) => Math.min(a, b), Infinity) : 0;
  return (
    <group>
      {geometry ? (
        // Terrain is never a pick target: players are picked by screen distance.
        <mesh geometry={geometry} material={material} receiveShadow raycast={() => null} />
      ) : (
        <mesh rotation-x={-Math.PI / 2} position={[0, y, 0]} receiveShadow raycast={() => null}>
          <planeGeometry args={[20_000, 20_000]} />
          <meshStandardMaterial color="#141a1d" roughness={1} />
        </mesh>
      )}
      {/* Dark skirt so the map does not float in the void. */}
      <mesh rotation-x={-Math.PI / 2} position={[0, (geometry ? (lowest - 1) * 0.01 : y) - 0.5, 0]} raycast={() => null}>
        <planeGeometry args={[200_000, 200_000]} />
        <meshBasicMaterial color="#0b0d10" />
      </mesh>
    </group>
  );
}

/** Loads the user's map image (suspends while loading) and hands it to the surface. */
function TexturedTerrain({ url }: { url: string }) {
  const tex = useLoader(TextureLoader, url);
  useMemo(() => {
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 8;
  }, [tex]);
  useEffect(() => () => { useLoader.clear(TextureLoader, url); tex.dispose(); }, [tex, url]);
  return <TerrainSurface tex={tex} />;
}

export function Terrain() {
  const mapTexture = useApp((s) => s.mapTexture);
  const useTexture = useApp((s) => s.useMapTexture);
  return mapTexture && useTexture ? <TexturedTerrain url={mapTexture.url} /> : <TerrainSurface tex={null} />;
}

export function GridLayer() {
  const show = useApp((s) => s.showGrid);
  const replay = useApp((s) => s.replay)!;
  const { bounds, ground } = replay.data;
  const grid = useMemo(() => {
    const b = bounds ?? { minX: -100_000, maxX: 100_000, minY: -100_000, maxY: 100_000, minZ: 0, maxZ: 0 };
    const ext = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.01;
    const cell = 250;
    const divisions = Math.max(4, Math.min(160, Math.ceil(ext / cell)));
    const g = new GridHelper(divisions * cell, divisions, '#ff8a1f', '#39414f');
    const m = g.material as unknown as { transparent: boolean; opacity: number; depthWrite: boolean };
    m.transparent = true; m.opacity = 0.5; m.depthWrite = false;
    const c = ueToThree((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, 0);
    const lowest = ground ? Math.min(...ground.heights) : b.minZ;
    g.position.set(c.x, lowest * 0.01 + 0.15, c.z);
    return g;
  }, [bounds, ground]);
  useEffect(() => () => { grid.geometry.dispose(); (grid.material as unknown as { dispose(): void }).dispose(); }, [grid]);
  return show ? <primitive object={grid} /> : null;
}

/** Sun + sky light; the sun and its shadow box follow what the camera looks at. */
export function Lights({ focus }: { focus: { x: number; y: number; z: number } }) {
  const sun = useRef<DirectionalLight>(null);
  useFrame(() => {
    const l = sun.current;
    if (!l) return;
    l.position.set(focus.x + 90, focus.y + 140, focus.z + 60);
    l.target.position.set(focus.x, focus.y, focus.z);
    l.target.updateMatrixWorld();
  });
  return (
    <>
      <hemisphereLight args={['#b9c9ff', '#1a1f14', 0.55]} />
      <ambientLight intensity={0.12} />
      <directionalLight ref={sun} intensity={1.5} color="#fff2dc" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-camera-left={-90} shadow-camera-right={90} shadow-camera-top={90} shadow-camera-bottom={-90} shadow-camera-near={1} shadow-camera-far={500} />
    </>
  );
}
