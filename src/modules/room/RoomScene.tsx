import { Canvas, useFrame, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { Color, FrontSide, Matrix4, type Group, type InstancedMesh } from 'three';
import type { RoomLocation, RoomSize } from '../../../shared/room';
import { unitGeometry, wallPanels, wallSides, type WallSide } from './roomGeometry';

type PieceProps = {
  at: [number, number, number]; size: [number, number, number]; color: string;
  metal?: number; opacity?: number; selected?: boolean;
  light?: number; shadow?: boolean;
  onClick?: (event: ThreeEvent<MouseEvent>) => void;
};

function Piece({ at, size, color, metal = 0, opacity = 1, selected = false, light = 0, shadow = false, onClick }: PieceProps) {
  return <mesh position={at} onClick={onClick} castShadow={shadow} receiveShadow={opacity === 1}>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} metalness={metal} roughness={metal ? .46 : .68}
      emissive={selected ? '#ae7823' : color} emissiveIntensity={selected ? .3 : light}
      side={FrontSide} transparent={opacity < 1} opacity={opacity} depthWrite={opacity === 1} />
  </mesh>;
}
type ModelProps = { w: number; h: number; d: number; sections: RoomLocation[]; selected: string | null;
  pick: (id: string) => (event: ThreeEvent<MouseEvent>) => void; mountDistance?: number };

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
    <Piece at={[0, h / 2, 0]} size={[w, h, d]} color="#49413c" shadow />
    {[-1, 1].flatMap(side => [0, 1].map(row => {
      const id = sections[row]?.id;
      const panelColor = id && id === selected ? '#83684e' : row ? '#524744' : '#5d504a';
      const center = h * (.745 - row * .486);
      return <group key={`${side}:${row}`} position={[side * w * .248, center, d / 2]} onClick={id ? pick(id) : undefined}>
        <Piece at={[0, 0, .016]} size={[w * .478, h * .461, .034]} color={panelColor}
          selected={Boolean(id && id === selected)} shadow />
        {[-.183, -.096, .024, .142, .197].map((line, i) => <Piece key={line} at={[w * line, 0, .034]}
          size={[Math.min(.004, w * .025), h * .447, .002]}
          color={i % 2 ? '#8b7666' : '#332d29'} opacity={.32} />)}
        <Piece at={[-side * w * .177, row ? h * .164 : -h * .16, .055]} size={[.016, Math.min(.09, h * .1), .027]}
          color="#d3cbc3" metal={.5} />
      </group>;
    }))}
    <Piece at={[0, h - .022, 0]} size={[w * 1.012, .044, d * 1.02]} color="#5b5047" />
  </>;
}

function GlassCabinet({ w, h, d, sections, selected, pick }: ModelProps) {
  const drawers = sections.filter(child => child.type === 'drawer').slice(0, 10);
  const shelves = sections.filter(child => child.type !== 'drawer' && child.type !== 'top_surface').slice(0, 10);
  const top = sections.find(child => child.type === 'top_surface');
  const drawerTop = drawers.length ? h * .36 : h * .055;
  const frame = Math.min(w * .035, .031);
  const silver = '#b7bdbe';
  const innerW = w - frame * 2;
  const glassHeight = h - drawerTop - frame * 1.5;
  const rows = Math.max(1, Math.ceil(drawers.length / 2));
  return <>
    <Piece at={[0, h / 2, -d / 2 + frame / 2]} size={[w, h, frame]} color="#655c55" shadow />
    {[-1, 1].map(side => <Piece key={side} at={[side * (w - frame) / 2, h / 2, 0]}
      size={[frame, h, d]} color="#8f8980" shadow />)}
    <Piece at={[0, h - frame / 2, 0]} size={[w, frame, d]} color="#8b8880"
      onClick={top ? pick(top.id) : undefined} selected={!!top && top.id === selected} shadow />
    <Piece at={[0, frame / 2, 0]} size={[w, frame, d]} color="#514742" />
    {shelves.map((part, i) => {
      const topEdge = h * .96 - i * (h * .96 - drawerTop) / shelves.length;
      const bottom = h * .96 - (i + 1) * (h * .96 - drawerTop) / shelves.length;
      return <group key={part.id} onClick={pick(part.id)}>
        <Piece at={[0, bottom, -.014]} size={[innerW, Math.min(.024, h * .038), d * .88]}
          color="#939b9a" opacity={.93} />
        <Piece at={[0, (topEdge + bottom) / 2, d / 2 - .006]} size={[innerW, Math.max(.005, topEdge - bottom - .007), .01]}
          color={selected === part.id ? '#ddb565' : '#cdd9dc'} opacity={selected === part.id ? .47 : .12} />
      </group>;
    })}
    {[-1, 1].map((side, i) => <group key={side} position={[side * innerW / 4, drawerTop + glassHeight / 2, d / 2 + i * .013]}>
      {[-1, 1].map(edge => <Piece key={edge} at={[edge * (innerW / 4 - frame * .56), 0, .012]}
        size={[frame * .85, glassHeight, .016]} color={silver} metal={.4} />)}
      {[-1, 1].map(edge => <Piece key={edge + 4} at={[0, edge * (glassHeight - frame) / 2, .012]}
        size={[innerW / 2, frame, .017]} color={silver} metal={.4} />)}
      <Piece at={[side * innerW * .08, glassHeight * .11, -.001]}
        size={[innerW * .14, glassHeight * .75, .002]} color="#f0f3f5" opacity={.11} />
      <Piece at={[-side * innerW * .151, -.03, .028]} size={[Math.min(.02, w * .037), Math.min(.075, h * .12), .012]}
        color="#929899" metal={.35} />
    </group>)}
    {drawers.map((part, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const y = drawerTop * (rows - row - .5) / rows;
      const cellW = innerW / 2, cellH = drawerTop / rows;
      return <group key={part.id} position={[(col - .5) * cellW, y, d / 2]} onClick={pick(part.id)}>
        <Piece at={[0, 0, .015]} size={[cellW * .955, cellH * .935, .024]}
          color={selected === part.id ? '#956a40' : '#504642'} selected={selected === part.id} />
        <Piece at={[0, cellH * .22, .038]} size={[cellW * .30, .015, .024]} color="#b4a9a0" metal={.5} />
      </group>;
    })}
  </>;
}

function RackAndTable({ w, h, d, sections, selected, pick, mountDistance }: ModelProps) {
  const rackParts = sections.filter(part => part.type !== 'drawer').slice(0, 10);
  const drawer = sections.find(part => part.type === 'drawer');
  const table = h * .36;
  // Wall-backed racks use brackets; freestanding rack units rest on their assigned table.
  const airGap = mountDistance === undefined ? 0 : h * .075;
  const rackHeight = h - table - airGap - .035;
  const levels = Math.max(2, rackParts.length);
  const cell = rackHeight / levels;
  const leg = Math.min(.055, w * .12, d * .12);
  const reach = mountDistance === undefined ? 0 : Math.max(0, mountDistance - d * .38);
  return <>
    {reach > .01 && [-1, 1].map(side => <group key={side} position={[side * w * .29, table + airGap + rackHeight * .42, -(mountDistance ?? 0)]}>
      <Piece at={[0, 0, .014]} size={[Math.min(.055, w * .10), rackHeight * .82, .026]} color="#575451" />
      {[-1, 1].map(level => <Piece key={level} at={[0, level * rackHeight * .25, reach / 2]}
        size={[Math.min(.04, w * .09), Math.min(.05, rackHeight * .10), reach + .019]} color="#444547" metal={.25} />)}
    </group>)}
    {[-1, 1].flatMap(a => [-1, 1].map(b =>
      <Piece key={`${a}:${b}`} at={[a * w * .43, table / 2, b * d * .35]}
        size={[leg, table, leg]} color="#47413e" shadow />))}
    <Piece at={[0, table, 0]} size={[w, .05, d]} color="#b69a7f" shadow />
    {drawer && <Drawer w={w * .83} y={table * .78} h={table * .29} z={d * .41}
      onClick={pick(drawer.id)} selected={drawer.id === selected} />}
    {Array.from({ length: levels }, (_, i) => {
      const rack = rackParts[i];
      const y = table + airGap + .035 + cell * (levels - i - .5);
      const active = rack?.id === selected;
      return <group key={rack?.id ?? i} onClick={rack ? pick(rack.id) : undefined}>
        <Piece at={[0, y, -d * .07]} size={[w * .83, cell * .9, d * .68]} color="#292d31" metal={.26} selected={active} shadow />
        <Piece at={[0, y, d * .275]} size={[w * .77, cell * .74, .02]} color="#3e4449" />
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
    <Piece at={[0, h / 2, 0]} size={[w - frame, h, d * .66]} color="#332d29" />
    {[-1, 1].map(side => <Piece key={side} at={[side * (w - frame) / 2, h / 2, 0]}
      size={[frame, h, d]} color="#292825" />)}
    <Piece at={[0, h - frame / 2, 0]} size={[w, frame, d]} color="#292825" />
    {[.76, .64, .52, .4].map(y => <group key={y} position={[0, h * y, d * .366]}>
      <Piece at={[0, 0, 0]} size={[w * .64, h * .043, .020]} color="#9b9d92" />
      <Piece at={[0, 0, .012]} size={[w * .60, h * .028, .009]} color="#d0d5ce" light={.15} />
    </group>)}
    <Piece at={[w * .363, h * .48, d * .44]} size={[.027, h * .075, .016]} color="#aeb0a9" metal={.65} />
    <Piece at={[w * .303, h * .48, d * .53]} size={[w * .13, .021, .04]} color="#b6b9b1" metal={.65} />
  </>;
}

function WindowUnit({ w, h, d }: ModelProps) {
  const frame = Math.min(.039, w * .065);
  const silver = '#c9cccb';
  const panelW = w / 2 - frame;
  return <>
    {[-1, 1].map((side, i) => <group key={side} position={[side * w / 4, h / 2, i * .016]}>
      <Piece at={[0, 0, 0]} size={[panelW, h - frame * 2, .012]} color="#c7dce4" opacity={.48} light={.24} />
      {[-1, 1].map(edge => <Piece key={edge} at={[edge * panelW / 2, 0, .014]}
        size={[frame * .81, h - frame, d * .75]} color={silver} metal={.24} />)}
      <Piece at={[-side * panelW * .38, 0, .059]} size={[.018, h * .095, .022]} color="#687274" />
    </group>)}
    {[frame / 2, h - frame / 2].map((y, i) => <Piece key={i} at={[0, y, 0]}
      size={[w, frame, d + .025]} color={silver} metal={.32} />)}
    <Piece at={[0, -.02, .02]} size={[w * 1.032, .043, d + .076]} color="#c3b9ab" />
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
      size={[panel.to - panel.from, panel.top - panel.bottom, .055]} color="#ede5d8" />)}</group>
    <Piece at={[0, .024, 0]} size={[length, .048, .075]} color="#c7bbad" />
  </group>;
}

function TiledFloor({ width, depth }: { width: number; depth: number }) {
  const tiles = useRef<InstancedMesh>(null);
  const columns = Math.max(2, Math.min(28, Math.round(width / .53)));
  const rows = Math.max(2, Math.min(28, Math.round(depth / .53)));
  const stepX = width / columns, stepZ = depth / rows;
  const colors = ['#dcd0bf', '#dbcfbe', '#ded2c0', '#e1d4c3', '#dcd1c1', '#dbcfbf'];
  useLayoutEffect(() => {
    const mesh = tiles.current;
    if (!mesh) return;
    const transform = new Matrix4();
    for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
      const index = row * columns + col;
      transform.makeTranslation((col + .5) * stepX - width / 2, -.014, (row + .5) * stepZ - depth / 2);
      mesh.setMatrixAt(index, transform);
      mesh.setColorAt(index, new Color(colors[(col * 5 + row * 7 + (col * row % 3)) % colors.length]));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [columns, depth, rows, stepX, stepZ, width]);
  return <>
    <Piece at={[0, -.089, 0]} size={[width + .1, .155, depth + .1]} color="#aca294" />
    <instancedMesh key={rows * columns} ref={tiles} args={[undefined, undefined, rows * columns]}
      receiveShadow raycast={() => undefined}>
      <boxGeometry args={[stepX - .008, .041, stepZ - .008]} />
      <meshStandardMaterial color="#ffffff" roughness={.73} />
    </instancedMesh>
  </>;
}

function perspective(side: WallSide | null | undefined, span: number): [number, number, number] {
  switch (side) {
    case 'north': return [span * .94, span * .83, span * 1.33];
    case 'south': return [-span * 1.33, span * .82, -span * .85];
    case 'east': return [-span * 1.35, span * .82, span * .95];
    case 'west': return [span * 1.38, span * .82, -span * .9];
    default: return [span * 1.17, span * 1.12, span * 1.18];
  }
}

export function RoomScene({ size, units, locations, selected, select, fallback, viewpoint = 'overview' }: {
  size: RoomSize; units: RoomLocation[]; locations: RoomLocation[];
  selected: string | null; select: (id: string) => void; fallback: React.ReactNode;
  viewpoint?: 'overview' | 'window';
}) {
  const x = size.widthMeters;
  const z = size.depthMeters;
  const span = Math.max(x, z, 2);
  const modeled = useMemo(() => units.flatMap(unit => {
    const geometry = unitGeometry(unit, size);
    return geometry ? [{ unit, geometry }] : [];
  }), [size, units]);
  const geometryList = useMemo(() => modeled.map(({ geometry }) => geometry), [modeled]);
  const window = geometryList.find(unit => unit.model === 'window');
  const windowLight: [number, number, number] = window ?
    [window.x + Math.sin(window.angle) * .28, window.elevation + window.height * .84, window.z + Math.cos(window.angle) * .28]
    : [-span, span * 1.25, span];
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
  return <Canvas aria-label="معاينة ثلاثية الأبعاد قابلة للتدوير" fallback={fallback} shadows="soft"
    camera={{ position: perspective(viewpoint === 'window' ? window?.wall : null, span), fov: 40, near: .025, far: span * 10 }}
    frameloop="demand" dpr={[1, 1.5]} gl={{ antialias: true, alpha: false }}>
    <color attach="background" args={['#e9e9e4']} />
    <hemisphereLight color="#fbfbff" groundColor="#a79b8a" intensity={2.2} />
    <directionalLight position={[span * .4, span * 1.65, -span * .25]} color="#fff4e3" intensity={.88} />
    <directionalLight position={windowLight} color="#f0f5ff" intensity={1.42} castShadow
      shadow-mapSize={[1024, 1024]} shadow-radius={3} shadow-normalBias={.027}
      shadow-camera-left={-span} shadow-camera-bottom={-span} shadow-camera-right={span} shadow-camera-top={span}
      shadow-camera-near={.01} shadow-camera-far={span * 3 + 4} />
    <TiledFloor width={x} depth={z} />
    {wallSides.map(side => <Wall key={side} side={side} size={size} units={geometryList} />)}
    {modeled.map(({ unit, geometry: m }) => {
      const sections = byParent.get(unit.id) ?? [];
      const mountDistance = m.wall === 'north' ? m.z + z / 2 : m.wall === 'south' ? z / 2 - m.z
        : m.wall === 'east' ? x / 2 - m.x : m.wall === 'west' ? m.x + x / 2 : undefined;
      const props: ModelProps = { w: m.width, h: m.height, d: m.depth, sections, selected, pick, mountDistance };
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
