import { useGLTF } from '@react-three/drei';
import { Component, Suspense, useEffect, useMemo, type ReactNode } from 'react';
import { ueToThree } from '../core/coords';
import { useApp, type UserModel } from '../state/store';

class ModelBoundary extends Component<{ children: ReactNode; name: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.warn(`[DROPReplay] Could not load 3D asset "${this.props.name}":`, err instanceof Error ? err.message : err);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Model({ m }: { m: UserModel }) {
  // Draco decoding is disabled: its decoder would be fetched from a third-party CDN.
  const gltf = useGLTF(m.url, false);
  const scene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);
  useEffect(() => () => useGLTF.clear(m.url), [m.url]);
  const p = ueToThree(m.x, m.y, m.z);
  return <primitive object={scene} position={[p.x, p.y, p.z]} scale={m.scale} />;
}

/** User-provided GLB/GLTF assets (buildings, props). Nothing is bundled or redistributed. */
export function UserModels() {
  const models = useApp((s) => s.models);
  return (
    <>
      {models.map((m) => (
        <ModelBoundary key={m.id} name={m.name}>
          <Suspense fallback={null}>
            <Model m={m} />
          </Suspense>
        </ModelBoundary>
      ))}
    </>
  );
}
