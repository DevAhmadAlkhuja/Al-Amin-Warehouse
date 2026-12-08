import { useLocalUser } from '../accounts/AccountsScreen';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Box, Camera, ChevronRight, Edit3, FileDown, MapPin, QrCode, Scissors, ZoomIn } from 'lucide-react';
import type { ConnectorSearchHit } from '../../../shared/ipc';
import type { ItemDetails as Details, LabelFormat, StockSplitRequest } from '../../../shared/item-workflows';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';
import { messageOf, useMedia } from '../../components/itemMedia';
import { locationLabel, numberFormat, typeLabels } from '../../inventoryLabels';
import { useInventoryUi } from '../../inventoryUi';
import { ConnectorIcon } from '../inventory/CableBuilder';
import { useConnectorsById } from '../inventory/useConnectorsById';

function EndDetail({ end, connector, onZoom }: {
  end: Details['ends'][number]; connector?: ConnectorSearchHit; onZoom: (title: string, url: string) => void;
}) {
  const libraryPhoto = end.gender === 'male' ? connector?.maleImagePath : connector?.femaleImagePath;
  const actual = useMedia(end.imagePath);
  const library = useMedia(!actual ? libraryPhoto : null);
  const photo = actual ?? library;
  const side = end.side === 'A' ? 'الطرف الأول' : 'الطرف الثاني';
  const label = `${side} — ${end.name} ${end.gender === 'male' ? 'ذكر' : 'أنثى'}`;
  return <article className="macro-card">
    {photo ? <button type="button" className="macro-image" aria-label={'تكبير ' + label} onClick={() => onZoom(label, photo)}>
      <img src={photo} alt={label} /><ZoomIn size={18} aria-hidden />
    </button> : <div className="macro-image macro-generic"><ConnectorIcon connector={connector} /></div>}
    <div><strong>{label}</strong><small>{numberFormat.format(end.quantity)} رأس{!actual && library && ' · صورة من مكتبة الموصلات'}</small></div>
  </article>;
}

function LabelDialog({ item, onClose }: { item: Details; onClose: () => void }) {
  const [format, setFormat] = useState<LabelFormat>('a4');
  const [copies, setCopies] = useState(1);
  const preview = useQuery({ queryKey: ['qr-preview', item.id], staleTime: Infinity,
    queryFn: () => window.api.labels.preview(item.id) });
  const save = useMutation({ mutationFn: () => window.api.labels.save({ id: item.id, format, copies }) });

  return <Modal title="ملصق QR للمادة" onClose={onClose}>
    <section className="label-dialog-body">
      <div className="sheet-preview">
        {preview.data ? <img src={preview.data} width={142} height={142} alt="رمز QR للمادة" /> :
          <p>{preview.isError ? 'تعذّر توليد رمز QR.' : 'جارٍ توليد الرمز…'}</p>}
        <strong>{item.name}</strong><bdi>{item.inventoryCode}</bdi>
      </div>
      <div className="form-row">
        <label>حجم الورق<select aria-label="حجم ورق الملصق" value={format} onChange={event => {
          save.reset();
          setFormat(event.currentTarget.value as LabelFormat);
        }}>
          <option value="a4">ورقة A4</option><option value="thermal">حراري ٥٢ × ٣١ مم</option>
        </select></label>
        <label>عدد النسخ<input type="number" step={1} min={1} max={24} value={copies}
          onChange={event => { save.reset(); setCopies(event.currentTarget.valueAsNumber || 0); }} /></label>
      </div>
      {save.isError && <p className="form-error" role="alert">{messageOf(save.error, 'تعذّر حفظ الملصقات.')}</p>}
      {save.data && <p className="form-success" role="status">تم حفظ ملف الملصقات.</p>}
      <div className="form-actions"><button type="button" className="button primary-button"
        disabled={save.isPending || !preview.data || copies < 1 || copies > 24 || !Number.isInteger(copies)}
        onClick={() => save.mutate()}><FileDown size={16} aria-hidden /> {save.isPending ? 'جارٍ تجهيز الملف…' : 'حفظ PDF للطباعة'}</button></div>
    </section>
  </Modal>;
}

function SplitStockDialog({ item, onClose, onSplit }: {
  item: Details; onClose: () => void; onSplit: (unit: Details) => void;
}) {
  const [condition, setCondition] = useState<StockSplitRequest['condition']>('faulty');
  const [faultDescription, setFaultDescription] = useState('');
  const [revision] = useState(item.revision);
  const split = useMutation({
    mutationFn: () => window.api.items.splitStockUnit({ id: item.id, revision, condition, faultDescription }),
    onSuccess: onSplit,
  });
  const close = () => { if (!split.isPending) onClose(); };
  return <Modal title="فصل قطعة من المخزون" onClose={close}>
    <form className="label-dialog-body stock-split" onSubmit={(event) => {
      event.preventDefault();
      if (!split.isPending && faultDescription.trim()) split.mutate();
    }}>
      <p>تصير الكمية في السجل الحالي <strong>{numberFormat.format(item.quantity - 1)}</strong> بدل{' '}
        <strong>{numberFormat.format(item.quantity)}</strong>. تُسجّل القطعة بنفس الموقع وبرمز جرد جديد.</p>
      <p>لا تتغيّر الإعارات ولا يُنسخ الرقم التسلسلي أو الصور إلى القطعة الجديدة.</p>
      <div className="form-row">
        <label>حالة القطعة<select value={condition} disabled={split.isPending} onChange={(event) =>
          setCondition(event.currentTarget.value === 'needs_check' ? 'needs_check' : 'faulty')}>
          <option value="faulty">متعطّلة</option><option value="needs_check">بحاجة لفحص</option>
        </select></label>
      </div>
      <div className="form-row">
        <label>وصف العطل أو سبب الفحص<textarea maxLength={1200} required rows={3}
          value={faultDescription} disabled={split.isPending} onChange={(event) => setFaultDescription(event.currentTarget.value)} />
        </label>
      </div>
      {split.isError && <p className="form-error" role="alert">{messageOf(split.error, 'تعذّر فصل القطعة.')}</p>}
      <div className="form-actions">
        <button type="button" className="button secondary-button" disabled={split.isPending} onClick={close}>إلغاء</button>
        <button type="submit" className="button primary-button" disabled={split.isPending || !faultDescription.trim()}>
          {split.isPending ? 'جارٍ فصل القطعة…' : 'فصل وحفظ القطعة'}
        </button>
      </div>
    </form>
  </Modal>;
}

function ItemRecord({ item }: { item: Details }) {
  const openInventory = useInventoryUi(state => state.openInventory);
  const canWrite = useLocalUser()?.role !== 'viewer';
  const cache = useQueryClient();
  const archive = useMutation({
    mutationFn: () => window.api.accounts.archive(item.id, 'archive'),
    onSuccess: changed => {
      if (changed) {
        openInventory();
        void cache.invalidateQueries();
      }
    },
  });
  const openEdit = useInventoryUi(state => state.openEdit);
  const photo = useMedia(item.imagePath);
  const [zoom, setZoom] = useState<{ title: string; url: string } | null>(null);
  const [showLabel, setShowLabel] = useState(false);
  const [showSplit, setShowSplit] = useState(false);
  const openItem = useInventoryUi(state => state.openItem);
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => window.api.locations.list() });
  const byLocation = useMemo(() => new Map(locations.data?.map(location => [location.id, location])), [locations.data]);
  const byConnector = useConnectorsById(item.ends.map(end => end.connectorId));
  const properties = [
    ['الفئة', typeLabels[item.itemType]],
    ['الطول', item.lengthMeters === null ? '' : numberFormat.format(item.lengthMeters) + ' م'],
    ['المعيار', item.standard], ['أقصى مواصفة', item.maxSpec],
    ['التحويل', item.conversionType === 'active' ? 'نشط' : item.conversionType === 'passive' ? 'سلبي' : ''],
    ['الشركة', item.brand], ['الموديل', item.model], ['الإصدار', item.version],
    ['المقاس', item.formFactor], ['الرقم التسلسلي', item.serialNumber], ['رقم الأصل', item.assetNumber],
    ['آخر فحص', item.lastCheckedAt ?? ''],
  ].filter(([, value]) => value);

  return <>
    <header className="page-heading item-heading">
      <div><button type="button" className="text-button" onClick={() => openInventory()}><ChevronRight size={16} aria-hidden /> الجرد والبحث</button>
        <h1>{item.name}</h1><p><bdi>{item.inventoryCode}</bdi></p></div>
      <div className="form-actions">
        <button type="button" className="button secondary-button" onClick={() => setShowLabel(true)}><QrCode size={18} aria-hidden /> ملصق QR</button>
         {canWrite && <><button type="button" className="button primary-button" onClick={() => openEdit(item.id)}><Edit3 size={17} aria-hidden /> تعديل المادة</button>
        <button type="button" className="button secondary-button" disabled={archive.isPending}
          onClick={() => archive.mutate()}>أرشفة المادة</button></>}
        {archive.isError && <p role="alert">{archive.error.message.replace(/^Error invoking remote method '[^']+': Error: /, '')}</p>}
      </div>
    </header>
    <div className="item-details-grid">
      <section>
        <div className="panel item-main-photo">
          {photo ? <button type="button" className="main-photo-button" aria-label="تكبير صورة المادة"
            onClick={() => setZoom({ title: item.name, url: photo })}><img src={photo} alt={item.name} /><ZoomIn size={21} aria-hidden /></button>
            : <div className="main-photo-placeholder"><Box size={50} strokeWidth={1.35} aria-hidden /><span>صورة المادة غير مرفقة</span></div>}
          {(item.signalDirection || item.signalNote) && <div className="item-direction">
            <ArrowLeftRight size={18} aria-hidden />
            <strong>{item.signalDirection === 'unidirectional' ? 'اتجاه الإشارة: أحادي الاتجاه'
              : item.signalDirection === 'bidirectional' ? 'اتجاه الإشارة: ثنائي الاتجاه' : 'اتجاه الإشارة'}</strong>
            {item.signalNote && <bdi>{item.signalNote}</bdi>}
          </div>}
        </div>
        {item.ends.length > 0 && <section className="macro-section" aria-label="صور أطراف المادة">
          <h2><Camera size={19} aria-hidden /> معاينة أطراف المادة</h2>
          <div className="macro-grid">{item.ends.map(end =>
            <EndDetail key={end.id} end={end} connector={byConnector.get(end.connectorId)}
              onZoom={(title, url) => setZoom({ title, url })} />)}</div>
        </section>}
      </section>
      <div className="detail-sidebar">
        <section className="panel">
          <div className="panel-heading"><h2>بيانات المادة</h2><StatusBadge status={item.status} /></div>
          <dl className="property-list">
            <div><dt>رمز الجرد</dt><dd><bdi>{item.inventoryCode}</bdi></dd></div>
            <div><dt>الكمية</dt><dd>{numberFormat.format(item.quantity)} قطعة</dd></div>
            {properties.map(([label, value]) => <div key={label}><dt>{label}</dt><dd><bdi>{value}</bdi></dd></div>)}
          </dl>
          {canWrite && item.status === 'working' && item.quantity > 1 &&
            <button type="button" className="button secondary-button stock-split-trigger" onClick={() => setShowSplit(true)}>
              <Scissors size={16} aria-hidden /> فصل قطعة معطّلة أو للفحص
            </button>}
        </section>
        <section className="panel">
          <div className="panel-heading"><h2><MapPin size={18} aria-hidden /> الموقع والتخزين</h2></div>
          <p className="detail-note">{item.locationId && byLocation.has(item.locationId)
            ? locationLabel(item.locationId, byLocation) : item.locationName ?? 'بلا موقع'}</p>
        </section>
        {item.faultDescription && <section className="panel">
          <div className="panel-heading"><h2>{item.status === 'working' ? 'وصف العطل السابق' : 'وصف العطل أو سبب الفحص'}</h2></div>
          <p className="detail-note">{item.faultDescription}</p>
        </section>}
        {item.notes && <section className="panel">
          <div className="panel-heading"><h2>الملاحظات</h2></div><p className="detail-note">{item.notes}</p>
        </section>}
      </div>
    </div>
    {zoom && <Modal title={zoom.title} className="macro-dialog" onClose={() => setZoom(null)}>
      <img className="enlarged-photo" src={zoom.url} alt={zoom.title} />
    </Modal>}
    {showSplit && <SplitStockDialog item={item} onClose={() => setShowSplit(false)} onSplit={unit => {
      setShowSplit(false);
      cache.setQueryData(['item', unit.id], unit);
      void cache.invalidateQueries();
      openItem(unit.id);
    }} />}
    {showLabel && <LabelDialog item={item} onClose={() => setShowLabel(false)} />}
  </>;
}

export function ItemDetailsRoute({ id }: { id: string }) {
  const openInventory = useInventoryUi(state => state.openInventory);
  const query = useQuery({ queryKey: ['item', id], queryFn: () => window.api.items.details(id) });
  if (query.isPending) return <p className="panel inline-error">جارٍ تحميل المادة…</p>;
  if (!query.data || query.isError) return <div className="panel inline-error" role="alert">
    تعذّر العثور على المادة. <button className="text-button" type="button" onClick={() => openInventory()}>العودة إلى الجرد</button>
  </div>;
  return <ItemRecord key={id} item={query.data} />;
}
