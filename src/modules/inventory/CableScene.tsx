import { useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, RoundedBox } from '@react-three/drei';
import { CatmullRomCurve3, Shape, Vector3 } from 'three';
import type { ConnectorGender } from '../../../shared/inventory';
import type { ConnectorShape } from './connectorVisual';

export interface PreviewEnd {
  shape: ConnectorShape;
  gender: ConnectorGender;
  selected: boolean;
}

const dimensions: Record<ConnectorShape, [number, number]> = {
  hdmi: [.36, .12], 'usb-c': [.23, .075], rectangular: [.31, .12],
  round: [.20, .20], network: [.28, .22], dsub: [.38, .155], power: [.40, .245],
};

const cable = new CatmullRomCurve3([
  new Vector3(-2.01, 0, -.10), new Vector3(-1.28, 0, -.15),
  new Vector3(-.50, .04, .06), new Vector3(.10, 0, .11),
  new Vector3(.84, -.13, -.15), new Vector3(1.48, -.10, -.21),
  new Vector3(2.01, 0, -.10),
]);

function portShape(shape: ConnectorShape, width: number, height: number) {
  const x = width / 2;
  const y = height / 2;
  const path = new Shape();
  if (shape === 'round') {
    path.absellipse(0, 0, x, y, 0, Math.PI * 2, false, 0);
  } else if (shape === 'hdmi' || shape === 'dsub') {
    path.moveTo(-x, y);
    path.lineTo(x, y);
    path.lineTo(x * .75, -y);
    path.lineTo(-x * .75, -y);
    path.closePath();
  } else {
    const radius = Math.min(x, y) * (shape === 'usb-c' ? .92 : .20);
    path.moveTo(-x + radius, -y);
    path.lineTo(x - radius, -y);
    path.quadraticCurveTo(x, -y, x, -y + radius);
    path.lineTo(x, y - radius);
    path.quadraticCurveTo(x, y, x - radius, y);
    path.lineTo(-x + radius, y);
    path.quadraticCurveTo(-x, y, -x, y - radius);
    path.lineTo(-x, -y + radius);
    path.quadraticCurveTo(-x, -y, -x + radius, -y);
    path.closePath();
  }
  return path;
}

function PlugModel({ end, at, onChoose }: { end: PreviewEnd; at: -1 | 1; onChoose?: () => void }) {
  const [width, height] = dimensions[end.shape];
  const port = useMemo(() => portShape(end.shape, width, height), [end.shape, width, height]);
  const interior = useMemo(() => portShape(end.shape, width * .8, height * .74), [end.shape, width, height]);
  const inset = end.gender === 'female';
  const finish = end.selected ? '#647678' : '#59696d';
  const trim = end.shape === 'hdmi' || end.shape === 'power' ? '#d2ad63' : '#bac9ca';

  return (
    <group position={[at * 2.26, 0, -.10]} rotation={[0, at === 1 ? -.34 : Math.PI + .34, 0]}
      onClick={onChoose ? (event) => { event.stopPropagation(); onChoose(); } : undefined}>
      <RoundedBox args={[.45, Math.max(height + .12, .23), width + .13]} radius={.05} smoothness={3}>
        <meshStandardMaterial color={finish} roughness={.5} />
      </RoundedBox>
      {[0, 1, 2, 3].map((rib) => <mesh key={rib} position={[-.24 - rib * .052, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[.094 - rib * .006, .094 - rib * .006, .034, 12]} />
        <meshStandardMaterial color="#1e3d3a" roughness={.68} />
      </mesh>)}
      <mesh position={[.217, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
        <extrudeGeometry args={[port, { depth: inset ? .018 : .17, bevelEnabled: false, curveSegments: 10 }]} />
        <meshStandardMaterial color={trim} metalness={.55} roughness={.27} />
      </mesh>
      <mesh position={[inset ? .239 : .389, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
        <shapeGeometry args={[interior, 10]} />
        <meshStandardMaterial color="#142320" roughness={.85} />
      </mesh>
      <mesh position={[inset ? .241 : .391, 0, 0]}>
        <boxGeometry args={[.003, .014, width * .56]} />
        <meshStandardMaterial color={end.shape === 'network' ? '#c1a05a' : '#9daaad'} metalness={.5} />
      </mesh>
    </group>
  );
}

export function CableScene({ first, second, onFirst, onSecond, onReady, fallback }: {
  first: PreviewEnd; second: PreviewEnd; onFirst: () => void; onSecond?: () => void; onReady: () => void; fallback: React.ReactNode;
}) {
  return (
    <Canvas fallback={fallback} onCreated={onReady} frameloop="demand" dpr={[1, 1.5]}
      gl={{ antialias: true, alpha: true }} orthographic camera={{ position: [1.05, 2.25, 7], zoom: 68 }}>
      <ambientLight intensity={1.5} />
      <directionalLight position={[2, 4, 5]} intensity={3} />
      <directionalLight position={[-4, 1, -3]} intensity={1} color="#f0d4a0" />
      <mesh>
        <tubeGeometry args={[cable, 52, .059, 12, false]} />
        <meshStandardMaterial color="#214b45" roughness={.58} metalness={.13} />
      </mesh>
      <PlugModel at={1} end={first} onChoose={onFirst} />
      <PlugModel at={-1} end={second} onChoose={onSecond} />
      <OrbitControls enableZoom={false} enablePan={false} enableDamping={false}
        minAzimuthAngle={-.52} maxAzimuthAngle={.58} minPolarAngle={.87} maxPolarAngle={1.50} />
    </Canvas>
  );
}
