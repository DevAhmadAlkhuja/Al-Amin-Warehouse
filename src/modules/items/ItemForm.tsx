import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Box, Cable, Check, ChevronDown, MapPin, Monitor, Plug, Plus, Trash2 } from 'lucide-react';
import { PhotoEditor } from '../../components/PhotoEditor';
import { messageOf } from '../../components/itemMedia';
import { StatusBadge } from '../../components/StatusBadge';
import { locationLabel, typeLabels } from '../../inventoryLabels';
import { useInventoryUi } from '../../inventoryUi';
import { itemStatuses, type EndpointFilter, type ItemType } from '../../../shared/inventory';
import { emptyItem, keepMedia, type ItemDetails, type ItemDraft } from '../../../shared/item-workflows';
import { CableBuilder, ConnectorIcon } from '../inventory/CableBuilder';
import { ConnectorPicker } from '../inventory/ConnectorPicker';
import { useConnectorsById } from '../inventory/useConnectorsById';

const typeOptions = [
  { type: 'cable', label: 'كابل', icon: Cable },
  { type: 'adapter', label: 'محوّل', icon: Plug },
  { type: 'device', label: 'جهاز', icon: Monitor },
  { type: 'consumable', label: 'مستهلكات', icon: Box },
] as const;
const cablePresets = [
  { title: 'HDMI إلى HDMI', from: 'conn_hdmi', to: 'conn_hdmi' },
  { title: 'شبكة RJ45', from: 'conn_rj45', to: 'conn_rj45' },
  { title: 'USB-C إلى USB-C', from: 'conn_usbc', to: 'conn_usbc' },
  { title: 'USB-A إلى USB-C', from: 'conn_usba', to: 'conn_usbc' },
  { title: 'USB للطابعة', from: 'conn_usba', to: 'conn_usbb' },
  { title: 'تمديد HDMI', from: 'conn_hdmi', to: 'conn_hdmi', socket: true },
] as const;

const deviceFields = [
  ['brand','الشركة'], ['model','الموديل'], ['version','الإصدار أو الجيل'],
  ['formFactor','المقاس'], ['serialNumber','الرقم التسلسلي'], ['assetNumber','رقم الأصل'],
] as const;

export function ItemFormRoute({ id }: { id: string | null }) {
  const query = useQuery({
    queryKey: ['item', id], enabled: Boolean(id),
    queryFn: () => id ? window.api.items.details(id) : Promise.resolve(null),
  });
  if (id && query.isPending) return <p className="panel inline-error">جارٍ تحميل المادة…</p>;
  if (id && (query.isError || !query.data)) return <p className="panel inline-error" role="alert">تعذّر العثور على المادة لتعديلها.</p>;
  return <ItemForm key={id ?? 'new'} existing={query.data ?? undefined} />;
}

function ItemForm({ existing }: { existing?: ItemDetails }) {
  const cache = useQueryClient();
  const openItem = useInventoryUi(state => state.openItem);
  const openInventory = useInventoryUi(state => state.openInventory);

  const [draft, setDraft] = useState<ItemDraft>(() => existing ? {
    ...existing, photo: keepMedia, ends: existing.ends.map(end => ({ ...end, photo: keepMedia })),
  } : emptyItem);
  const [picker, setPicker] = useState<{ side: 'A' | 'B'; index: number | null } | null>(null);
  const [macro, setMacro] = useState<number | null>(null);
  const [photoProcessing, setPhotoProcessing] = useState(false);
  const [macroProcessing, setMacroProcessing] = useState(false);
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => window.api.locations.list() });
  const byLocation = useMemo(() => new Map(locations.data?.map(item => [item.id, item])), [locations.data]);
  const byConnector = useConnectorsById(draft.ends.map(end => end.connectorId));
  const cableLike = draft.itemType === 'cable' || draft.itemType === 'adapter';
  const first = draft.ends.find(end => end.side === 'A');
  const last = draft.ends.find(end => end.side === 'B');

  const mutation = useMutation({
    mutationFn: () => window.api.items.save(draft),
    onSuccess: (item) => {
      cache.setQueryData(['item', item.id], item);
      void cache.invalidateQueries({ queryKey: ['inventory'] });
      void cache.invalidateQueries({ queryKey: ['overview'] });
      void cache.invalidateQueries({ queryKey: ['app','status'] });
      if (['add','edit'].includes(useInventoryUi.getState().view)) openItem(item.id);
    },
  });

  function patch(value: Partial<ItemDraft>) { setDraft(current => ({ ...current, ...value })); }

  function cancel() {
    if (existing) openItem(existing.id);
    else openInventory();
  }

  function replaceEnd(index: number, patch: Partial<ItemDraft['ends'][number]>) {
    setDraft(current => ({ ...current, ends: current.ends.map((end, i) => i === index ? { ...end, ...patch } : end) }));
  }

  function pickEnd(value: EndpointFilter | null) {
    if (!picker) return;
    if (value && value.gender !== 'any') {
      const match = { connectorId: value.id, gender: value.gender };
      if (picker.index === null) {
        setDraft(current => ({ ...current, ends: [...current.ends, {
          ...match, id: null, side: picker.side, quantity: 1, photo: keepMedia,
        }] }));
      } else {
        const previous = draft.ends[picker.index];
        replaceEnd(picker.index, { ...match,
          photo: previous.connectorId === match.connectorId && previous.gender === match.gender
            ? previous.photo : { kind: 'remove' },
        });
      }
    } else if (picker.index !== null) {
      removeEnd(picker.index);
    }
    setPicker(null);
  }

  function removeEnd(index: number) {
    setMacro(null);
    setDraft(current => ({ ...current, ends: current.ends.filter((_end, i) => i !== index) }));
  }

  function chooseFirst(side: 'A' | 'B') {
    const index = draft.ends.findIndex(end => end.side === side);
    if (index >= 0 || draft.ends.length < 12) setPicker({ side, index: index < 0 ? null : index });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!photoProcessing && !macroProcessing && !mutation.isPending) mutation.mutate();
  }

  return <>
    <form className="item-form" onSubmit={save}>
      <header className="page-heading">
        <div><h1>{existing ? 'تعديل المادة' : 'إضافة مادة جديدة'}</h1>
          {existing && <p><bdi>{existing.inventoryCode}</bdi></p>}</div>
        <div className="form-actions">
          <button type="button" className="button secondary-button" disabled={mutation.isPending} onClick={cancel}><ArrowRight size={16} aria-hidden /> إلغاء</button>
          <button type="submit" className="button primary-button" disabled={mutation.isPending || photoProcessing || macroProcessing}><Check size={17} aria-hidden /> {mutation.isPending ? 'جارٍ الحفظ…' : 'حفظ المادة'}</button>
        </div>
      </header>
      {mutation.isError && <p className="panel form-error form-alert" role="alert">{messageOf(mutation.error, 'تعذّر حفظ المادة.')}</p>}
      <fieldset className="item-fieldset" disabled={mutation.isPending}>
        <legend className="section-title">نوع المادة</legend>
        <div className="item-type-grid">
          {typeOptions.map(({ type, label, icon: Icon }) => <button key={type} type="button" aria-pressed={draft.itemType === type}
            className="item-type-card" onClick={() => patch({ itemType: type as ItemType })}>
            <Icon size={28} strokeWidth={1.6} aria-hidden /><strong>{label}</strong>
            {draft.itemType === type && <Check size={16} className="type-check" aria-hidden />}
          </button>)}
        </div>
        <div className="item-form-grid">
          <section className="panel">
            <div className="panel-heading"><h2>المواصفات والبيانات الأساسية</h2></div>
            <div className="form-fields">
              <label>اسم المادة<input autoFocus required value={draft.name} maxLength={160} onChange={event => patch({ name: event.currentTarget.value })} /></label>
              <div className="form-row">
                <label>رمز الجرد<input dir="ltr" value={draft.inventoryCode} maxLength={64}
                  placeholder="يُولّد تلقائياً عند تركه فارغاً" onChange={event => patch({ inventoryCode: event.currentTarget.value })} /></label>
                <label>الكمية<input required type="number" step={1} min={0} max={1_000_000} value={draft.quantity}
                  onChange={event => patch({ quantity: event.currentTarget.valueAsNumber || 0 })} /></label>
              </div>
              <div className="item-status-options" role="group" aria-label="حالة المادة">
                {itemStatuses.map(status => <button type="button" aria-pressed={status === draft.status} key={status} onClick={() => patch({ status })}>
                  <StatusBadge status={status} />
                </button>)}
              </div>
              {(draft.status === 'faulty' || draft.status === 'needs_check' || draft.faultDescription) && <label>
                {draft.status === 'working' ? 'وصف العطل السابق' : 'وصف العطل أو سبب الفحص'}
                <textarea value={draft.faultDescription} rows={3} maxLength={1200}
                  placeholder="مثال: رأس HDMI مرتخٍ والصورة تنقطع عند تحريك الكابل"
                  onChange={event => patch({ faultDescription: event.currentTarget.value })} />
                <small>لتوثيق عطل قطعة واحدة من مجموعة، سجّلها بمادة منفصلة وكمية ١.</small>
              </label>}
              {cableLike ? <>
                <div className="form-row">
                  <label>الطول (م)<input type="number" step="any" min={0} max={1_000_000} value={draft.lengthMeters ?? ''}
                    onChange={event => patch({ lengthMeters: Number.isFinite(event.currentTarget.valueAsNumber) ? event.currentTarget.valueAsNumber : null })} /></label>
                  <label>المعيار<input value={draft.standard} maxLength={120} onChange={event => patch({ standard: event.currentTarget.value })} /></label>
                </div>
                <div className="form-row">
                  <label>اتجاه الإشارة<select aria-label="اتجاه الإشارة" value={draft.signalDirection ?? ''}
                    onChange={event => patch({ signalDirection: (event.currentTarget.value || null) as ItemDraft['signalDirection'] })}>
                    <option value="">غير محدد</option><option value="bidirectional">ثنائي الاتجاه</option><option value="unidirectional">أحادي الاتجاه</option>
                  </select></label>
                  <label>وصف الاتجاه<input value={draft.signalNote} maxLength={240} placeholder="مثال USB-C → HDMI"
                    onChange={event => patch({ signalNote: event.currentTarget.value })} /></label>
                </div>
                {draft.itemType === 'adapter' && <div className="form-row">
                  <label>طريقة التحويل<select value={draft.conversionType ?? ''}
                    onChange={event => patch({ conversionType: (event.currentTarget.value || null) as ItemDraft['conversionType'] })}>
                    <option value="">غير محدد</option><option value="active">نشط</option><option value="passive">سلبي</option>
                  </select></label>
                  <label>أقصى مواصفة<input value={draft.maxSpec} maxLength={120} onChange={event => patch({ maxSpec: event.currentTarget.value })} /></label>
                </div>}
              </> : <div className="form-row">
                {deviceFields.map(([key, title]) => <label key={key}>{title}<input value={draft[key]} maxLength={120}
                  onChange={event => patch({ [key]: event.currentTarget.value })} /></label>)}
              </div>}
            </div>
          </section>
          <section className="panel">
            <div className="panel-heading"><h2><MapPin size={18} aria-hidden /> الموقع والمرفقات</h2></div>
            <div className="form-fields">
              <label>الموقع<select aria-label="موقع المادة" value={draft.locationId ?? ''} disabled={locations.isPending}
                onChange={event => patch({ locationId: event.currentTarget.value || null })}>
                <option value="">بلا موقع</option>
                {locations.data?.map(location => <option key={location.id} value={location.id}>{locationLabel(location.id, byLocation)}</option>)}
              </select></label>
              {draft.locationId && <div className="location-preview"><MapPin size={15} aria-hidden />{locationLabel(draft.locationId, byLocation)}</div>}
              <PhotoEditor label="صورة المادة" onProcessingChange={setPhotoProcessing} value={draft.photo} path={existing?.imagePath} onChange={photo => patch({ photo })} />
              <label>الملاحظات<textarea value={draft.notes} rows={3} maxLength={4000} onChange={event => patch({ notes: event.currentTarget.value })} /></label>
            </div>
          </section>
        </div>
        {(cableLike || draft.ends.length > 0) && <section className="panel item-ends">
          <div className="panel-heading"><h2><Cable size={18} aria-hidden /> أطراف المادة</h2></div>
          {draft.itemType === 'cable' && draft.ends.length === 0 && <div className="cable-quick-picks">
            <strong>كابلات شائعة</strong>
            <p>اختيار سريع للطرفين. فيك تعدّل القابس أو المأخذ بعد الاختيار.</p>
            <div className="cable-quick-buttons">
              {cablePresets.map(preset => <button key={preset.title} type="button" className="button secondary-button"
                onClick={() => setDraft(current => current.ends.length ? current : {
                  ...current, name: current.name || preset.title,
                  ends: [
                    { id: null, side: 'A', gender: 'male', connectorId: preset.from, quantity: 1, photo: keepMedia },
                    { id: null, side: 'B', gender: 'socket' in preset ? 'female' : 'male', connectorId: preset.to, quantity: 1, photo: keepMedia },
                  ],
                })}>{preset.title}</button>)}
            </div>
          </div>}
          {cableLike && <CableBuilder mode="both" first={first ? { id: first.connectorId, gender: first.gender } : null}
            second={last ? { id: last.connectorId, gender: last.gender } : null} byId={byConnector}
            onChoose={side => chooseFirst(side === 'a' ? 'A' : 'B')} />}
          <div className="end-editor-grid">
            {(['A', 'B'] as const).map(side => <div key={side} className="end-editor">
              <div className="end-editor-heading">
                <h3>{side === 'A' ? 'الطرف الأول' : 'الطرف الثاني'}</h3>
                <button type="button" className="text-button" disabled={draft.ends.length >= 12}
                  onClick={() => setPicker({ side, index: null })}><Plus size={15} aria-hidden /> إضافة رأس</button>
              </div>
              {draft.ends.map((end, i) => end.side === side && <div className="end-editor-card" key={end.id ?? i}>
                <div className="end-editor-fields">
                  <button type="button" className="text-button" onClick={() => setPicker({ side, index: i })}>
                    <ConnectorIcon connector={byConnector.get(end.connectorId)} />
                    {byConnector.get(end.connectorId)?.nameAr ?? existing?.ends.find(row => row.id === end.id)?.name ?? 'الموصل'}
                    {' '}{end.gender === 'male' ? 'ذكر' : 'أنثى'} <ChevronDown size={14} aria-hidden />
                  </button>
                  <label>عدد الرؤوس<input aria-label="عدد الرؤوس" type="number" min={1} max={999} required value={end.quantity}
                    onChange={event => replaceEnd(i, { quantity: event.currentTarget.valueAsNumber || 1 })} /></label>
                  <button type="button" className="icon-button" aria-label="إزالة الرأس" onClick={() => removeEnd(i)}><Trash2 size={16} aria-hidden /></button>
                </div>
                <button type="button" className="text-button" aria-expanded={macro === i} onClick={() => setMacro(macro === i ? null : i)}>
                  {macro === i ? 'طي صورة الطرف' : 'صورة مقرّبة للطرف'}
                </button>
                {macro === i && <PhotoEditor label="صورة مقرّبة للطرف" onProcessingChange={setMacroProcessing} value={end.photo}
                  path={existing?.ends.find(row => row.id === end.id)?.imagePath}
                  onChange={photo => replaceEnd(i, { photo })} />}
              </div>)}
              {!draft.ends.some(end => end.side === side) && <small className="location-preview">لم يُحدد موصل لهذا الطرف.</small>}
            </div>)}
          </div>
        </section>}
      </fieldset>
    </form>
    {picker && <ConnectorPicker title={picker.side === 'A' ? 'اختيار موصل الطرف الأول' : 'اختيار موصل الطرف الثاني'}
      exactGender value={picker.index === null ? null : { id: draft.ends[picker.index].connectorId, gender: draft.ends[picker.index].gender }}
      onSelect={pickEnd} onClose={() => setPicker(null)} />}
  </>;
}
