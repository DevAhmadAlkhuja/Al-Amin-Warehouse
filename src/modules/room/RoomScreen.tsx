import { useLocalUser } from '../accounts/AccountsScreen';
import { Box, Map as MapIcon, Pencil, Plus, RotateCcw, Upload } from 'lucide-react';
import { Component, lazy, Suspense, useState, type FormEvent, type PointerEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { floorTypes, roomWalls, subTypes, withinRoom, type RoomWall, type FloorType, type Footprint, type RoomDraft,
  type RoomLocation, type RoomSize, type SubType } from '../../../shared/room';
import { defaultInventory } from '../../../shared/inventory';
import { useInventoryUi } from '../../inventoryUi';
import { readRoomChoice, resolveRoom, rootRoomOf, storeRoomChoice } from './roomSelection';
import '../../styles/room.css';

const RoomScene = lazy(async () => ({ default: (await import('./RoomScene')).RoomScene }));
const typeLabels: Record<RoomLocation['type'], string> = {
  room: 'غرفة', cabinet_glass: 'خزانة زجاجية', cabinet_closed: 'خزانة مغلقة', server_rack: 'راك خوادم',
  drawers: 'وحدة أدراج', devices_zone: 'منطقة أجهزة', cables_zone: 'منطقة كابلات', wall_feature: 'عنصر جداري',
  shelf: 'رف', drawer: 'درج', box: 'صندوق', top_surface: 'سطح علوي',
};
const wallLabels: Record<RoomWall, string> = { north: 'الخلفي', east: 'الأيمن', south: 'الأمامي', west: 'الأيسر' };
const defaultSize: RoomSize = { widthMeters: 5, depthMeters: 4 };
const defaultFootprint: Footprint = { x: 10, y: 10, w: 70, h: 45 };
const errorText = (error: Error) => error.message.replace(/^Error invoking remote method '[^']+': Error: /u, '');

class SceneBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div className="room-scene-fallback">
      <p role="status">تعذّر عرض المشهد ثلاثي الأبعاد. المسقط متاح.</p>{this.props.fallback}
    </div> : this.props.children;
  }
}

function webglReady(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch { return false; }
}

function PlanView({ units, size, selected, select, drag }: {
  units: RoomLocation[]; size: RoomSize; selected: string | null; select: (id: string) => void;
  drag?: (position: { x: number; y: number }) => void;
}) {
  const width = size.widthMeters * 100, depth = size.depthMeters * 100;
  const move = (event: PointerEvent<HTMLButtonElement>, footprint: Footprint) => {
    if (!drag || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const target = event.currentTarget;
    const rect = target.closest('.room-plan')?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    const originX = event.clientX, originY = event.clientY;
    const pointer = event.pointerId;
    function onMove(native: globalThis.PointerEvent) {
      if (native.pointerId !== pointer) return;
      const dx = (native.clientX - originX) * width / rect!.width;
      const dy = (native.clientY - originY) * depth / rect!.height;
      drag?.({ x: Math.round(Math.max(0, Math.min(footprint.x + dx, width - footprint.w))),
        y: Math.round(Math.max(0, Math.min(footprint.y + dy, depth - footprint.h))) });
    }
    function onEnd() {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('lostpointercapture', onEnd);
    }
    target.addEventListener('pointermove', onMove);
    target.addEventListener('lostpointercapture', onEnd, { once: true });
  };
  return <div dir="ltr" className="room-plan" style={{ aspectRatio: Math.max(.85, Math.min(width / depth, 2.4)) }}>
    {units.map(unit => {
      const area = unit.footprint;
      if (!area || !withinRoom(area, size)) return null;
      return <button key={unit.id} type="button" className="room-plan-unit" data-kind={unit.type}
        style={{ left: area.x / width * 100 + '%', top: area.y / depth * 100 + '%',
          width: area.w / width * 100 + '%', height: area.h / depth * 100 + '%' }}
        dir="rtl" title={unit.name} aria-label={unit.name} aria-pressed={unit.id === selected}
        onPointerDown={unit.id === selected ? event => move(event, area) : undefined}
        onClick={() => select(unit.id)}>{unit.name}</button>;
    })}
  </div>;
}

function Editor({ draft, set, submit, cancel, busy, error }: {
  draft: RoomDraft; set: (value: RoomDraft) => void; submit: (event: FormEvent) => void;
  cancel: () => void; busy: boolean; error: Error | null;
}) {
  function dimensions() {
    if (draft.kind === 'room') return <div className="room-form-grid">
      {(['widthMeters', 'depthMeters'] as const).map((key, index) => <label key={key}>
        {index ? 'العمق (م)' : 'العرض (م)'}<input type="number" step="any" min={1} max={100} required
          value={Number.isNaN(draft.size[key]) ? '' : draft.size[key]} onChange={event => {
            set({ ...draft, size: { ...draft.size, [key]: event.currentTarget.valueAsNumber } });
          }} /></label>)}
    </div>;
    if (draft.kind !== 'floor') return null;
    return <><div className="room-form-grid">
      {([['x', 'من الحافة اليسرى (سم)'], ['y', 'من الحافة الخلفية (سم)'],
        ['w', 'العرض (سم)'], ['h', 'العمق (سم)'], ['height', 'ارتفاع العنصر (م)'], ['elevation', 'ارتفاعه عن الأرض (م)']] as const)
        .map(([key, label]) => <label key={key}>{label}<input type="number" step="any"
          min={key === 'w' || key === 'h' ? 1 : key === 'height' ? .05 : 0}
          max={key === 'height' || key === 'elevation' ? 3 : 10000}
          required={key !== 'height' && key !== 'elevation'}
          value={Number.isFinite(draft.footprint[key]) ? draft.footprint[key] ?? '' : ''}
          onChange={event => {
            const value = event.currentTarget.valueAsNumber;
            set({ ...draft, footprint: { ...draft.footprint, [key]:
              Number.isNaN(value) && (key === 'height' || key === 'elevation') ? undefined : value } });
          }} /></label>)}
    </div>
      <label>اتجاه العنصر قرب الحائط
        <select value={draft.footprint.wall ?? ''} onChange={event => {
          const wall = roomWalls.find(value => value === event.currentTarget.value);
          set({ ...draft, footprint: { ...draft.footprint, wall } });
        }}>
          <option value="">تلقائي حسب المخطط</option>
          {roomWalls.map(wall => <option value={wall} key={wall}>{wallLabels[wall]}</option>)}
        </select>
      </label>
      <small>الاتجاه بيتطبّق إذا كان العنصر قريب من الحائط المختار. استخدم المسقط لتحريكه إذا لزم.</small></>;
  }
  return <form className="room-editor" onSubmit={submit}>
    <h3>{draft.id ? 'تعديل الموقع' : 'موقع جديد'}</h3>
    <label>اسم الموقع<input required maxLength={96} value={draft.name} onChange={event =>
      set({ ...draft, name: event.currentTarget.value })} /></label>
    {draft.kind !== 'room' && <label>نوع الموقع
      <select value={draft.type} onChange={event => draft.kind === 'floor'
        ? set({ ...draft, type: event.currentTarget.value as FloorType })
        : set({ ...draft, type: event.currentTarget.value as SubType })}>
        {(draft.kind === 'floor' ? floorTypes : subTypes).map(type => <option key={type} value={type}>{typeLabels[type]}</option>)}
      </select>
    </label>}
    {dimensions()}
    {error && <p role="alert">{errorText(error)}</p>}
    <div className="form-actions">
      <button className="button primary-button" type="submit" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ المخطط'}</button>
      <button className="button secondary-button" type="button" onClick={cancel} disabled={busy}>إلغاء</button>
    </div>
  </form>;
}

export function RoomScreen({ initialLocationId = null }: { initialLocationId?: string | null }) {
  const user = useLocalUser();
  const canWrite = Boolean(user && user.role !== 'viewer');
  const openInventory = useInventoryUi(state => state.openInventory);
  const openItem = useInventoryUi(state => state.openItem);
  const cache = useQueryClient();
  const map = useQuery({ queryKey: ['room'], queryFn: () => window.api.room.read() });
  const [roomId, setRoomId] = useState<string | null>(null);
  const [remembered] = useState(() => readRoomChoice(user?.id));
  const [selectedId, setSelectedId] = useState<string | null>(initialLocationId);
  const [mode, setMode] = useState<'3d' | '2d'>(() => webglReady() ? '3d' : '2d');
  const [camera, setCamera] = useState(0);
  const [viewpoint, setViewpoint] = useState<'overview' | 'window'>('overview');
  const [draft, setDraft] = useState<RoomDraft | null>(null);
  const rows = map.data?.locations ?? [];
  const rooms = rows.filter(row => row.type === 'room' && !row.parentId);
  const scannedRoom = rootRoomOf(rows, initialLocationId);
  const room = resolveRoom(rooms, roomId, scannedRoom?.id ?? null, remembered);
  function openRoom(id: string) {
    setRoomId(id);
    setSelectedId(null);
    setViewpoint('overview');
    storeRoomChoice(user?.id, id);
  }
  const label = useMutation({ mutationFn: (id: string) => window.api.room.saveLabel(id) });
  const size = room?.size;
  const units = rows.filter(row => row.parentId === room?.id);
  const selected = rows.find(row => row.id === selectedId && !!room && (
    row.id === room.id || row.parentId === room.id || units.some(unit => unit.id === row.parentId)
  ));
  const selectedUnit = units.find(unit => unit.id === selected?.id || unit.id === selected?.parentId);
  const parts = rows.filter(row => row.parentId === selectedUnit?.id);
  const items = useQuery({ queryKey: ['room-items', selected?.id], enabled: Boolean(selected),
    queryFn: () => window.api.items.list({ ...defaultInventory, locationId: selected?.id ?? null }) });
  async function afterWrite(result: NonNullable<Awaited<ReturnType<typeof window.api.room.importLayout>>>) {
    cache.setQueryData(['room'], result.plan);
    await Promise.all(['locations', 'overview', 'inventory', 'app'].map(key => cache.invalidateQueries({ queryKey: [key] })));
  }
  const save = useMutation({ mutationFn: (data: RoomDraft) => window.api.room.save(data),
    onSuccess: async result => {
      const value = result.plan.locations.find(row => row.id === result.id);
      if (value?.type === 'room') openRoom(result.id);
      else setSelectedId(result.id);
      setDraft(null);
      await afterWrite(result);
    } });
  const imported = useMutation({ mutationFn: () => window.api.room.importLayout(), onSuccess: async result => {
    if (result) { openRoom(result.id); setDraft(null); await afterWrite(result); }
  } });
  function begin(value: RoomDraft) { if (!canWrite) return; save.reset(); setDraft(value); }
  function edit(location: RoomLocation) {
    if (location.type === 'room') begin({ id: location.id, kind: 'room', name: location.name, size: location.size ?? defaultSize });
    else if (location.parentId && floorTypes.includes(location.type as FloorType)) {
      begin({ id: location.id, parentId: location.parentId, kind: 'floor', name: location.name,
        type: location.type as FloorType, footprint: location.footprint ?? defaultFootprint });
      setMode('2d');
    } else if (location.parentId && subTypes.includes(location.type as SubType)) {
      begin({ id: location.id, parentId: location.parentId, kind: 'child', name: location.name, type: location.type as SubType });
    }
  }
  function choose(id: string) { if (!draft) setSelectedId(id); }
  const previewSize = draft?.kind === 'room' && draft.id === room?.id &&
    Number.isFinite(draft.size.widthMeters) && Number.isFinite(draft.size.depthMeters) &&
    draft.size.widthMeters >= 1 && draft.size.depthMeters >= 1 ? draft.size : size;
  const previewUnits = draft?.kind === 'floor' && previewSize && Object.values(draft.footprint).every(
    value => value === undefined || typeof value === 'string' || Number.isFinite(value),
  ) && withinRoom(draft.footprint, previewSize) ? [
    ...units.filter(unit => unit.id !== draft.id),
    { id: draft.id ?? 'new-room-unit', name: draft.name || 'وحدة جديدة', type: draft.type,
      footprint: draft.footprint, size: null, quantity: 0, parentId: draft.parentId, note: null },
  ] : units;
  const plan = previewSize && <PlanView units={previewUnits} size={previewSize}
    selected={draft?.kind === 'floor' ? draft.id ?? 'new-room-unit' : selectedUnit?.id ?? null} select={choose}
    drag={draft?.kind === 'floor' ? position => setDraft({ ...draft, footprint: { ...draft.footprint, ...position } }) : undefined} />;

  return <div className="room-screen">
    <header className="page-heading"><div><p className="eyebrow">أماكن التخزين</p><h1>خريطة الغرفة</h1>
      <p>استكشف مواقع الجرد، أو حدّث أبعاد الغرفة والوحدات من المحرّر المحلي.</p></div>
      <div className="form-actions">
        <button type="button" className="button secondary-button" disabled={!canWrite || !!draft || imported.isPending || !map.isSuccess}
          onClick={() => imported.mutate()}><Upload size={17} aria-hidden /> استيراد مخطط محلي</button>
        <button type="button" className="button primary-button" disabled={!canWrite || !!draft || !map.isSuccess}
          onClick={() => begin({ id: null, kind: 'room', name: '', size: defaultSize })}><Plus size={17} aria-hidden /> إضافة غرفة</button>
      </div>
    </header>
    {map.isError && <p role="alert">تعذّر فتح مخطط الغرفة. <button onClick={() => void map.refetch()}>إعادة المحاولة</button></p>}
    {map.isPending && <p role="status">جارٍ قراءة الغرف…</p>}
    {imported.isError && <p role="alert">{errorText(imported.error)}</p>}
    <div className="room-layout">
      <section className="panel room-viewport" aria-label="معاينة المخطط">
        <div className="room-toolbar">
          <label>الغرفة<select aria-label="الغرفة" value={room?.id ?? ''} disabled={!!draft} onChange={event => {
            openRoom(event.currentTarget.value);
          }}><option value="" disabled>لا توجد غرفة</option>
            {rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}</select></label>
          <div className="segments" role="group" aria-label="طريقة عرض المخطط">
            <button type="button" aria-pressed={mode === '3d'} onClick={() => setMode(webglReady() ? '3d' : '2d')}><Box size={15} aria-hidden /> ثلاثي الأبعاد</button>
            <button type="button" aria-pressed={mode === '2d'} onClick={() => setMode('2d')}><MapIcon size={15} aria-hidden /> المسقط</button>
          </div>
          {mode === '3d' && <>
            <button type="button" className="button secondary-button" disabled={!size}
              onClick={() => setViewpoint(value => value === 'overview' ? 'window' : 'overview')}>
              {viewpoint === 'overview' ? 'زاوية النافذة' : 'المنظور العام'}
            </button>
            <button type="button" className="icon-button" disabled={!size} aria-label="إعادة المنظور"
              onClick={() => { setViewpoint('overview'); setCamera(value => value + 1); }}><RotateCcw size={17} aria-hidden /></button>
          </>}
        </div>
        {previewSize ? <div className={mode === '3d' ? 'room-stage' : 'room-plan-stage'}>
          {mode === '3d' ? <SceneBoundary key={`${room?.id}:${camera}:${viewpoint}`} fallback={plan}>
            <Suspense fallback={plan}><RoomScene size={previewSize}
              units={previewUnits.filter(unit => unit.footprint && withinRoom(unit.footprint, previewSize))}
              locations={rows} selected={selected?.id ?? null} select={choose} fallback={plan} viewpoint={viewpoint} /></Suspense>
          </SceneBoundary> : plan}
        </div> : <p className="room-empty">{room ? 'أضف أبعاد الغرفة لتفعيل المعاينة.' : 'أضف غرفة أو استورد مخططاً محلياً للبدء.'}</p>}
        {room && mode === '3d' && <p className="room-model-note">الخامات والأشكال مستوحاة من الصور، والأبعاد حسب المخطط المحفوظ. دوّر المشهد أو اختر زاوية النافذة.</p>}
        {room && <div className="room-caption">
          <span>{previewSize ? previewSize.widthMeters + ' × ' + previewSize.depthMeters + ' م' : 'أبعاد غير متاحة'} · {units.length} مواقع</span>
          <button type="button" className="button secondary-button" disabled={!canWrite || !!draft} onClick={() => edit(room)}>
            <Pencil size={14} aria-hidden /> تعديل الغرفة</button>
          <button type="button" className="button secondary-button" disabled={!canWrite || !!draft || !size} onClick={() => {
            setMode('2d'); begin({ kind: 'floor', id: null, parentId: room.id, name: '', type: 'cabinet_closed', footprint: defaultFootprint });
          }}><Plus size={15} aria-hidden /> إضافة وحدة</button>
        </div>}
      </section>
      <aside className="panel room-sidebar" aria-label="محرّر وبيانات الموقع">
        {draft ? <Editor draft={draft} set={setDraft} busy={save.isPending} error={save.error}
          cancel={() => setDraft(null)} submit={event => { event.preventDefault(); save.mutate(draft); }} /> : <>
          <h2>المواقع والأقسام</h2>
          {units.length ? <ul className="room-location-list">{units.map(unit => <li key={unit.id}>
            <button type="button" onClick={() => choose(unit.id)} aria-pressed={selectedId === unit.id}>
              <span>{unit.name}<small>{typeLabels[unit.type]}</small></span><b>{unit.quantity}</b>
            </button>
            {unit.id === selectedUnit?.id && parts.length > 0 && <ul>{parts.map(part => <li key={part.id}>
              <button type="button" onClick={() => choose(part.id)} aria-pressed={selectedId === part.id}>
                <span>{part.name}</span><b>{part.quantity}</b></button>
            </li>)}</ul>}
          </li>)}</ul> : <p>ما في وحدات تخزين بهذه الغرفة بعد.</p>}
          {selected && <section className="room-inspector" aria-label="مواد الموقع">
            <h3>{selected.name}</h3>
            {selected.note && <p>{selected.note}</p>}
            <div className="form-actions"><button type="button" className="button secondary-button"
              disabled={!canWrite} onClick={() => edit(selected)}><Pencil size={14} aria-hidden /> تعديل</button>
              {selected.id === selectedUnit?.id && <button type="button" className="button secondary-button"
                disabled={!canWrite} onClick={() => begin({ kind: 'child', id: null, parentId: selected.id, name: '', type: 'shelf' })}>
                <Plus size={15} aria-hidden /> إضافة قسم</button>}</div>
            <button type="button" className="button secondary-button" disabled={label.isPending} onClick={() => label.mutate(selected.id)}>
              طباعة ملصق QR للموقع
            </button>
            {label.isError && <p role="alert">{errorText(label.error)}</p>}
            {items.isError ? <p role="alert">تعذّر تحميل مواد الموقع.</p>
              : items.isPending ? <p role="status">جارٍ تحميل المواد…</p>
                : !items.data?.total ? <p>لا توجد مواد مسجّلة هنا.</p>
                  : <ul className="room-location-list">{items.data.rows.slice(0, 5).map(item => <li key={item.id}>
                    <button type="button" onClick={() => openItem(item.id)}>{item.name}<b>{item.quantity}</b></button>
                  </li>)}</ul>}
            <button type="button" className="button secondary-button" onClick={() => openInventory({ locationId: selected.id })}>
              عرض الجرد في هذا الموقع</button>
          </section>}
        </>}
      </aside>
    </div>
  </div>;
}
