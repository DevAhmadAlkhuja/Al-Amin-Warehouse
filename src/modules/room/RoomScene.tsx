import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { RoomLocation, RoomSize } from '../../../shared/room';

export const unitColors: Partial<Record<RoomLocation['type'], string>> = {
  cabinet_glass: '#427a83', cabinet_closed: '#9e712e', server_rack: '#45575a',
  drawers: '#825b36', devices_zone: '#485882', cables_zone: '#21746a', wall_feature: '#7d695b',
};
const heights: Partial<Record<RoomLocation['type'], number>> = {
  cabinet_glass: 1.94, cabinet_closed: 1.65, server_rack: 2, drawers: 1.06, devices_zone: .86,
  cables_zone: .6, wall_feature: 2.12,
};

export function RoomScene({ size, units, locations, selected, select, fallback }: {
  size: RoomSize; units: RoomLocation[]; locations: RoomLocation[];
  selected: string | null; select: (id: string) => void; fallback: React.ReactNode;
}) {
  const x = size.widthMeters;
  const z = size.depthMeters;
  const span = Math.max(x, z, 2);
  return <Canvas aria-label="معاينة ثلاثية الأبعاد قابلة للتدوير" fallback={fallback}
    camera={{ position: [span * .94, span * .9, span * .99], fov: 48, near: .02, far: span * 9 }}
    frameloop="demand" dpr={[1, 1.5]} gl={{ antialias: true, alpha: false }}>
    <color attach="background" args={['#e7e4dc']} />
    <ambientLight intensity={1.8} />
    <directionalLight position={[span, span * 1.65, 2]} intensity={3.1} />
    <directionalLight position={[-span, 2, -2]} intensity={1.0} color="#f0ddae" />
    <mesh position={[0, -.07, 0]}>
      <boxGeometry args={[x + .035, .14, z + .035]} />
      <meshStandardMaterial color="#d0c3a9" roughness={.95} />
    </mesh>
    <gridHelper args={[span, Math.min(42, Math.max(4, Math.ceil(span * 2))), '#ae9a77', '#c4b598']}
      position={[0, .003, 0]} scale={[x / span, 1, z / span]} />
    {([
      [0, -z / 2, x, .065, .7], [-x / 2, 0, .065, z, .7],
      [0, z / 2, x, .065, .14], [x / 2, 0, .065, z, .14],
    ] as const).map(([a, b, w, d, h], i) => <mesh key={i} position={[a, h / 2, b]}>
      <boxGeometry args={[w, h, d]} />
      <meshStandardMaterial color={i < 2 ? '#f5eee2' : '#9a8d75'} />
    </mesh>)}
    {units.map(unit => {
      if (!unit.footprint) return null;
      const { x: left, y: top, w: wide, h: deep, height, elevation = 0 } = unit.footprint;
      const w = wide / 100, d = deep / 100, h = height ?? heights[unit.type] ?? .75;
      const parts = locations.filter(location => location.parentId === unit.id);
      const active = selected === unit.id || parts.some(part => part.id === selected);
      const tint = unitColors[unit.type] ?? '#556d63';
      return <group key={unit.id} position={[(left + wide / 2) / 100 - x / 2, elevation, (top + deep / 2) / 100 - z / 2]}>
        <mesh position={[0, h / 2, 0]} onClick={event => {
          event.stopPropagation();
          if (event.delta < 6) select(unit.id);
        }}>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial color={tint} emissive={active ? tint : '#000000'} emissiveIntensity={active ? .24 : 0}
            roughness={unit.type === 'cabinet_glass' ? .35 : .82} metalness={unit.type === 'server_rack' ? .35 : .06} />
        </mesh>
        {(unit.type === 'cabinet_glass' || unit.type === 'cabinet_closed' || unit.type === 'server_rack') &&
          [-1, 1].map(side => <mesh key={side} position={[side * w * .46, h * .49, d / 2 + .03]}>
            <boxGeometry args={[Math.min(.032, w * .055), h * .96, .025]} />
            <meshStandardMaterial color={unit.type === 'cabinet_glass' ? '#b1c2b9' : '#383d39'} metalness={.3} />
          </mesh>)}
        {unit.type === 'cabinet_closed' && [-1, 1].map(side =>
          <mesh key={side} position={[side * w * .06, h * .43, d / 2 + .04]}>
            <boxGeometry args={[Math.min(.02, w * .04), Math.min(.13, h * .2), .028]} />
            <meshStandardMaterial color="#c0ae84" metalness={.45} />
          </mesh>)}
        {unit.type === 'server_rack' && [.24, .45, .68, .87].map(level =>
          <mesh key={level} position={[w * .33, h * level, d / 2 + .031]}>
            <boxGeometry args={[.023, .017, .014]} />
            <meshStandardMaterial color="#9bd1a2" emissive="#99cf98" emissiveIntensity={.18} />
          </mesh>)}
        {parts.slice(0, 25).map((part, i, shown) => {
          const interval = h * .90 / shown.length;
          return <mesh key={part.id} position={[0, h * .05 + interval * (shown.length - i - .5), d / 2 + .012]}
            onClick={event => { event.stopPropagation(); if (event.delta < 6) select(part.id); }}>
            <boxGeometry args={[w * .9, interval * .83, .035]} />
            <meshStandardMaterial color={selected === part.id ? '#efbb53' : part.type === 'drawer' ? '#6d665c' : '#a9aaa0'} />
          </mesh>;
        })}
      </group>;
    })}
    <OrbitControls target={[0, .35, 0]} enableDamping={false} minPolarAngle={.45}
      maxPolarAngle={1.48} minDistance={.6} maxDistance={span * 4} makeDefault />
  </Canvas>;
}
