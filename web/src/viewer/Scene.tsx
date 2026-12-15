import { Canvas, useFrame } from '@react-three/fiber';
import { Suspense } from 'react';
import { engine } from '../state/engine';
import { useApp } from '../state/store';
import { CameraRig } from './CameraRig';
import { look } from './cameraState';
import { NameTags, Picker } from './DomLayers';
import { EventMarkers, StormLayer, Trails } from './Overlays3D';
import { PlayersLayer } from './PlayersLayer';
import { GridLayer, Lights, Terrain } from './Terrain';
import { UserModels } from './UserModels';

/** Advances the single match clock once per rendered frame. Must be first. */
function ClockDriver() {
  useFrame((_, dt) => engine.tick(dt));
  return null;
}

export function ViewerScene() {
  const replay = useApp((s) => s.replay);
  if (!replay) return null;
  return (
    <Canvas
      shadows
      dpr={[1, 1.75]}
      camera={{ fov: 55, near: 1, far: 90_000, position: [0, 1500, 2000] }}
      gl={{ antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: true }}
      onPointerMissed={undefined}
    >
      <color attach="background" args={['#0a0b0e']} />
      <fogExp2 attach="fog" args={['#0a0b0e', 0.00011]} />
      <ClockDriver />
      <Lights focus={look} />
      <Suspense fallback={null}>
        <Terrain />
        <UserModels />
      </Suspense>
      <GridLayer />
      <PlayersLayer />
      <Trails />
      <StormLayer />
      <EventMarkers />
      <CameraRig />
      <NameTags />
      <Picker />
    </Canvas>
  );
}
