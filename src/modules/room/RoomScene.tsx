import { Canvas, useFrame, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useMemo, useRef } from 'react';
import { FrontSide, type Group } from 'three';
import type { RoomLocation, RoomSize } from '../../../shared/room';
import { unitGeometry, wallPanels, wallSides, type WallSide } from './roomGeometry';

type PieceProps = {
  at: [number, number, number]; size: [number, number, number]; color: string;
  metal?: number; opacity?: number; selected?: boolean;
  onClick?: (event: ThreeEvent<MouseEvent>) => void;
};

function Piece({ at, size, color, metal = 0, opacity = 1, selected = false, onClick }: PieceProps) {
  return <mesh position={at} onClick={onClick}>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} metalness={metal} roughness={metal ? .46 : .68}
      emissive={selected ? '#ae7823' : '#000000'} emissiveIntensity={selected ? .3 : 0}
      side={FrontSide} transparent={opacity < 1} opacity={opacity} depthWrite={opacity === 1} />
  </mesh>;
}
type ModelProps = { w: number; h: number; d: number; sections: RoomLocation[]; selected: string | null;
  pick: (id: string) => (event: ThreeEvent<MouseEvent>) => void };

function Drawer({ y, w, h, z, onClick, selected }: {
  y: number; w: number; h: number; z: number; onClick?: PieceProps['onClick']; selected: boolean;
}) {
  return <>
    <Piece at={[0, y, z]} size={[w * .9, h * .88, .024]} color={selected ? '#c79246' : '#7b5946'}
      onClick={onClick} selected={selected} />
    <Piece at={[0, y + h * .16, z + .018]} size={[w * .21, .018, .024]} color="#c0aaa0" metal={.5} />
  </>;
}

function WoodCabinet({ w, h, d, sections, selected, pick }: ModelProps) {
  return <>
    <Piece at={[0, h / 2, 0]} size={[w, h, d]} color="#523627" />
    {[-1, 1].flatMap(side => [0, 1].map(row => {
      const id = sections[row]?.id;
      const panelColor = id && id === selected ? '#aa7449' : row ? '#866046' : '#906448';
      return <group key={`${side}:${row}`} position={[side * w * .245, h * (.747 - row * .49), d / 2]}>
        <Piece at={[0, 0, .018]} size={[w * .465, h * .458, .042]} color={panelColor}
          onClick={id ? pick(id) : undefined} selected={Boolean(id && id === selected)} />
        <Piece at={[0, 0, .043]} size={[w * .38, h * .385, .014]} color="#7c553d" />
        <Piece at={[-side * w * .166, -.05, .061]} size={[.016, .11, .027]} color="#b4a094" metal={.6} />
      </group>;
    }))}
    <Piece at={[0, h - .025, 0]} size={[w * 1.02, .05, d * 1.03]} color="#a17153" />
  </>;
}

function GlassCabinet({ w, h, d, sections, selected, pick }: ModelProps) {
  const drawers = sections.filter(child => child.type === 'drawer').slice(0, 10);
  const shelves = sections.filter(child => child.type !== 'drawer' && child.type !== 'top_surface').slice(0, 10);
  const top = sections.find(child => child.type === 'top_surface');
  const drawerTop = drawers.length ? h * .38 : h * .045;
  const frame = Math.min(w * .047, .035);
  return <>
    <Piece at={[0, h / 2, -d / 2 + frame / 2]} size={[w, h, frame]} color="#696c63" />
    {[-1, 1].map(side => <Piece key={side} at={[side * (w - frame) / 2, h / 2, 0]}
      size={[frame, h, d]} color="#53615a" />)}
    <Piece at={[0, h - frame / 2, 0]} size={[w, frame, d]} color="#7f8e81"
      onClick={top ? pick(top.id) : undefined} selected={!!top && top.id === selected} />
    <Piece at={[0, frame / 2, 0]} size={[w, frame, d]} color="#57645a" />
    {shelves.map((part, i) => {
      const topEdge = h * .96 - i * (h * .96 - drawerTop) / shelves.length;
      const bottom = h * .96 - (i + 1) * (h * .96 - drawerTop) / shelves.length;
      return <group key={part.id} onClick={pick(part.id)}>
        <Piece at={[0, bottom, -.014]} size={[w - frame * 2, .024, d * .9]} color="#b4cac0" opacity={.88} />
        <Piece at={[0, (topEdge + bottom) / 2, d / 2]} size={[w - frame * 2, topEdge - bottom - .007, .01]}
          color={selected === part.id ? '#e5be6b' : '#badbda'} opacity={selected === part.id ? .55 : .22} />
      </group>;
    })}
    {drawers.map((part, i) => <Drawer key={part.id} w={w} h={drawerTop / drawers.length}
      y={drawerTop * (drawers.length - i - .5) / drawers.length} z={d / 2}
      selected={selected === part.id} onClick={pick(part.id)} />)}
    <Piece at={[w * .02, (h + drawerTop) / 2, d / 2 + .012]}
      size={[Math.min(w * .021, .02), h - drawerTop, .026]} color="#697e74" metal={.35} />
  </>;
}

function RackAndTable({ w, h, d, sections, selected, pick }: ModelProps) {
  const rackParts = sections.filter(part => part.type !== 'drawer').slice(0, 10);
  const drawer = sections.find(part => part.type === 'drawer');
  const table = h * .36;
  const rackHeight = h - table - .045;
  const levels = Math.max(2, rackParts.length);
  const cell = rackHeight / levels;
  const leg = Math.min(.055, w * .12, d * .12);
  return <>
    {[-1, 1].flatMap(a => [-1, 1].map(b =>
      <Piece key={`${a}:${b}`} at={[a * w * .43, table / 2, b * d * .35]}
        size={[leg, table, leg]} color="#303637" />))}
    <Piece at={[0, table, 0]} size={[w, .05, d]} color="#8b644e" />
    {drawer && <Drawer w={w * .83} y={table * .78} h={table * .29} z={d * .41}
      onClick={pick(drawer.id)} selected={drawer.id === selected} />}
    {Array.from({ length: levels }, (_, i) => {
      const rack = rackParts[i];
      const y = table + .035 + cell * (levels - i - .5);
      const active = rack?.id === selected;
      return <group key={rack?.id ?? i} onClick={rack ? pick(rack.id) : undefined}>
        <Piece at={[0, y, -d * .07]} size={[w * .83, cell * .95, d * .68]} color="#313c40" metal={.26} selected={active} />
        <Piece at={[0, y, d * .275]} size={[w * .77, cell * .81, .02]} color="#47565a" />
        {Array.from({ length: 4 }, (_, line) => <Piece key={line} at={[-w * .055, y + (line - 1.5) * cell / 7, d * .29]}
          size={[w * .44, Math.min(.013, cell * .08), .013]} color="#17282a" />)}
        {Array.from({ length: 3 }, (_, light) => <Piece key={light} at={[w * (.23 + light * .046), y - cell * .25, d * .295]}
          size={[Math.min(.014, w * .038), Math.min(.014, cell * .16), .012]} color={light ? '#4c9860' : '#91c379'} />)}
      </group>;
    })}
  </>;
}

function Door({ w, h, d }: ModelProps) {
  const frame = Math.min(.05, w * .09);
  return <>
    <Piece at={[0, h / 2, 0]} size={[w - frame, h, d * .66]} color="#503629" />
    {[-1, 1].map(side => <Piece key={side} at={[side * (w - frame) / 2, h / 2, 0]}
      size={[frame, h, d]} color="#382b25" />)}
    <Piece at={[0, h - frame / 2, 0]} size={[w, frame, d]} color="#382b25" />
    {[-1.5, -.5, .5, 1.5].map(part => <Piece key={part} at={[part * w * .171, h * .68, d * .365]}
      size={[w * .119, h * .34, .018]} color="#71918b" opacity={.85} />)}
    <Piece at={[w * .28, h * .48, d * .44]} size={[w * .125, .025, .04]} color="#b9a082" metal={.65} />
  </>;
}

function WindowUnit({ w, h, d }: ModelProps) {
  const frame = Math.min(.045, w * .08);
  return <>
    <Piece at={[0, h / 2, 0]} size={[w - frame, h - frame, Math.min(.024, d)]} color="#97bcbf" opacity={.62} />
    {[-1, 0, 1].map(side => <Piece key={side} at={[side * (w - frame) / 2, h / 2, 0]}
      size={[frame, h, d]} color="#e2e4d8" />)}
    {[frame / 2, h / 2, h - frame / 2].map((y, i) => <Piece key={i} at={[0, y, 0]}
      size={[w, frame, d]} color="#e2e4d8" />)}
    <Piece at={[0, -.02, .02]} size={[w * 1.045, .045, d + .09]} color="#a9a398" />
  </>;
}

function AirConditioner({ w, h, d }: ModelProps) {
  return <>
    <Piece at={[0, h / 2, d / 2]} size={[w, h, d]} color="#e7e4dc" />
    <Piece at={[0, h * .21, d + .008]} size={[w * .84, h * .17, .014]} color="#505b56" />
    <Piece at={[0, h * .23, d + .018]} size={[w * .79, h * .023, .01]} color="#a6aca0" />
    <Piece at={[w * .32, h * .54, d + .008]} size={[w * .064, h * .045, .01]} color="#567966" />
  </>;
}

function Towers({ w, h, d, sections, selected, pick }: ModelProps) {
  const section = sections[0];
  const count = w >= .72 ? 3 : w >= .43 ? 2 : 1;
  const spacing = w / count;
  const caseWidth = Math.min(.22, spacing * .78);
  return <>
    {Array.from({ length: count }, (_, i) => {
      const x = (i - (count - 1) / 2) * spacing;
      return <group key={i} position={[x, 0, 0]} onClick={section ? pick(section.id) : undefined}>
        <Piece at={[0, h / 2, 0]} size={[caseWidth, h, d * .79]} color="#2a3335" selected={section?.id === selected} />
        <Piece at={[0, h * .68, d * .41]} size={[caseWidth * .78, h * .44, .015]} color="#424f51" />
        <Piece at={[caseWidth * .27, h * .89, d * .425]} size={[.016, .016, .012]} color="#85af92" />
        {[.22, .29, .36].map(p => <Piece key={p} at={[0, h * p, d * .4]}
          size={[caseWidth * .65, .015, .015]} color="#152123" />)}
      </group>;
    })}
  </>;
}

function Wall({ side, size, units }: {
  side: WallSide; size: RoomSize; units: NonNullable<ReturnType<typeof unitGeometry>>[];
}) {
  const upper = useRef<Group>(null);
  const x = size.widthMeters / 2, z = size.depthMeters / 2;
  const horizontal = side === 'north' || side === 'south';
  const position: [number, number, number] = horizontal ? [0, 0, side === 'north' ? -z : z]
    : [side === 'west' ? -x : x, 0, 0];
  const length = horizontal ? x * 2 : z * 2;
  const height = 2.62; // approximate wall height unless measured; stored room footprint is not changed
  const panels = useMemo(() => wallPanels(length, height, side, units), [length, side, units]);
  useFrame(({ camera }) => {
    const value = horizontal ? camera.position.z : camera.position.x;
    const edge = horizontal ? z : x;
    const negative = side === 'north' || side === 'west';
    if (upper.current) upper.current.visible = negative ? value > -edge : value < edge;
  });
  return <group position={position} rotation={[0, horizontal ? 0 : -Math.PI / 2, 0]}>
    <group ref={upper}>{panels.map(panel => <Piece key={`${panel.from}:${panel.bottom}`}
      at={[(panel.from + panel.to) / 2, (panel.bottom + panel.top) / 2, 0]}
      size={[panel.to - panel.from, panel.top - panel.bottom, .055]} color="#eee8d8" />)}</group>
    <Piece at={[0, -.015, 0]} size={[length, .05, .09]} color="#aca392" />
  </group>;
}

export function RoomScene({ size, units, locations, selected, select, fallback }: {
  size: RoomSize; units: RoomLocation[]; locations: RoomLocation[];
  selected: string | null; select: (id: string) => void; fallback: React.ReactNode;
}) {
  const x = size.widthMeters;
  const z = size.depthMeters;
  const span = Math.max(x, z, 2);
  const modeled = useMemo(() => units.flatMap(unit => {
    const geometry = unitGeometry(unit, size);
    return geometry ? [{ unit, geometry }] : [];
  }), [size, units]);
  const geometryList = useMemo(() => modeled.map(({ geometry }) => geometry), [modeled]);
  const byParent = useMemo(() => {
    const result = new Map<string, RoomLocation[]>();
    for (const location of locations) if (location.parentId) {
      const children = result.get(location.parentId) ?? [];
      children.push(location);
      result.set(location.parentId, children);
    }
    return result;
  }, [locations]);
  const pick = (id: string) => (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    if (event.delta < 6) select(id);
  };
  return <Canvas aria-label="معاينة ثلاثية الأبعاد قابلة للتدوير" fallback={fallback}
    camera={{ position: [span * 1.12, span * 1.18, span * 1.06], fov: 40, near: .025, far: span * 10 }}
    frameloop="demand" dpr={[1, 1.5]} gl={{ antialias: true, alpha: false }}>
    <color attach="background" args={['#e1e3dc']} />
    <hemisphereLight color="#fffbec" groundColor="#a1a794" intensity={2.2} />
    <directionalLight position={[span, span * 1.65, 2]} intensity={1.7} />
    <directionalLight position={[-span, 2.6, -2]} intensity={.82} color="#fff4e0" />
    <Piece at={[0, -.08, 0]} size={[x + .1, .16, z + .1]} color="#beb3a0" />
    <gridHelper args={[span, Math.min(42, Math.max(4, Math.ceil(span * 2))), '#9e967f', '#b0a590']}
      position={[0, .002, 0]} scale={[x / span, 1, z / span]} />
    {wallSides.map(side => <Wall key={side} side={side} size={size} units={geometryList} />)}
    {modeled.map(({ unit, geometry: m }) => {
      const sections = byParent.get(unit.id) ?? [];
      const props: ModelProps = { w: m.width, h: m.height, d: m.depth, sections, selected, pick };
      return <group key={unit.id} position={[m.x, m.elevation, m.z]} rotation={[0, m.angle, 0]}
        onClick={pick(unit.id)}>
        {(selected === unit.id || sections.some(part => part.id === selected)) &&
          <Piece at={[0, .012 - m.elevation, 0]} size={[m.width + .075, .018, m.depth + .075]} color="#d1a950" opacity={.86} />}
        {m.model === 'wood' ? <WoodCabinet {...props} /> :
          m.model === 'glass' ? <GlassCabinet {...props} /> :
          m.model === 'rack' ? <RackAndTable {...props} /> :
          m.model === 'door' ? <Door {...props} /> :
          m.model === 'window' ? <WindowUnit {...props} /> :
          m.model === 'ac' ? <AirConditioner {...props} /> :
          m.model === 'towers' ? <Towers {...props} /> : m.model === 'drawers' ? <>
            <Piece at={[0, m.height / 2, 0]} size={[m.width, m.height, m.depth]} color="#68503e" />
            {(sections.length ? sections.slice(0, 20) : [null, null, null]).map((part, i, shown) =>
              <Drawer key={part?.id ?? i} y={m.height * (shown.length - i - .5) / shown.length}
                w={m.width} h={m.height / shown.length} z={m.depth / 2}
                selected={part?.id === selected} onClick={part ? pick(part.id) : undefined} />)}
          </> : <Piece at={[0, m.height / 2, 0]} size={[m.width, m.height, m.depth]} color="#5f7970" />}
      </group>;
    })}
    <OrbitControls target={[0, .48, 0]} enableDamping={false} minPolarAngle={.14}
      maxPolarAngle={1.46} minDistance={.6} maxDistance={span * 4} makeDefault />
  </Canvas>;
}
