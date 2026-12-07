import { useLocalUser } from '../accounts/AccountsScreen';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Cable, ChevronLeft, MapPin, Monitor, Plug, Plus, Search, TriangleAlert, Wrench } from 'lucide-react';
import { StatusBadge } from '../../components/StatusBadge';
import { numberFormat } from '../../inventoryLabels';
import { useInventoryUi } from '../../inventoryUi';

function HeroArtwork() {
  return (
    <div className="hero-art" aria-hidden="true">
      <div className="hero-art-grid" />
      <div className="circuit circuit-a" /><div className="circuit circuit-b" /><div className="circuit circuit-c" />
      <div className="hero-art-backdrop" />
      <div className="art-rack">
        <i /><i /><i /><i />
      </div>
      <div className="art-box art-box-top" /><div className="art-box art-box-bottom" />
      <div className="art-node"><Plug size={21} strokeWidth={1.6} /></div>
    </div>
  );
}

export function OverviewDashboard() {
  const canWrite = useLocalUser()?.role !== 'viewer';
  const openAdd = useInventoryUi((state) => state.openAdd);
  const openItem = useInventoryUi((state) => state.openItem);
  const openInventory = useInventoryUi((state) => state.openInventory);
  const query = useQuery({ queryKey: ['overview'], queryFn: () => window.api.overview.read() });
  const data = query.data;
  const cards = [
    { label: 'الكابلات', value: data?.byType.cable, icon: Cable, tone: 'teal', filter: { type: 'cable' } },
    { label: 'المحوّلات', value: data?.byType.adapter, icon: Plug, tone: 'gold', filter: { type: 'adapter' } },
    { label: 'الأجهزة', value: data?.byType.device, icon: Monitor, tone: 'slate', filter: { type: 'device' } },
    { label: 'بحاجة فحص', value: data?.byStatus.needs_check, icon: Wrench, tone: 'amber', filter: { status: 'needs_check' } },
  ] as const;

  return (
    <>
      <section className="overview-hero" aria-labelledby="overview-title">
        <HeroArtwork />
        <div className="hero-content">
          <h1 id="overview-title">النظرة العامة <span>لجرد تقنية المعلومات</span></h1>
          <p>مديرية الأنشطة الرياضية والثقافية</p>
          <div className="hero-actions">
            {canWrite && <button type="button" className="button hero-button" onClick={openAdd}><Plus size={19} aria-hidden /> إضافة مادة</button>}
            <button type="button" className="button hero-ghost" onClick={() => openInventory({})}>
              <Search size={17} aria-hidden /> عرض الجرد <ArrowLeft size={17} aria-hidden />
            </button>
          </div>
        </div>
      </section>

      {query.isError && <section className="panel inline-error" role="alert">
        تعذّر تحميل ملخص الجرد.
        <button type="button" className="button secondary-button" onClick={() => void query.refetch()}>إعادة المحاولة</button>
      </section>}

      <div className="overview-metrics">
        {cards.map(({ label, value, icon: Icon, tone, filter }) => (
          <button key={label} type="button" className={`metric-card metric-${tone}`} onClick={() => openInventory(filter)}>
            <span className="metric-icon"><Icon size={24} strokeWidth={1.7} aria-hidden /></span>
            <span className="metric-copy"><span>{label}</span>
              <strong>{value === undefined ? '—' : numberFormat.format(value)} <small>قطعة</small></strong></span>
            <ChevronLeft size={17} className="metric-arrow" aria-hidden />
          </button>
        ))}
      </div>

      <div className="overview-panels">
        <section className="panel overview-panel" aria-labelledby="inspection-title">
          <div className="panel-heading">
            <h2 id="inspection-title"><TriangleAlert size={20} aria-hidden /> الفحص والصيانة</h2>
            <button type="button" className="text-button" onClick={() => openInventory({ status: 'faulty' })}>عرض المتعطّل <ArrowLeft size={15} aria-hidden /></button>
          </div>
          {data?.inspection.length ? <ul className="inspection-list">
            {data.inspection.map((item) => <li key={item.id}>
              <div><button className="text-button" type="button" onClick={() => openItem(item.id)}>{item.name}</button><small>{item.locationName ?? 'بلا موقع'} · {numberFormat.format(item.quantity)} قطعة</small></div>
              <StatusBadge status={item.status} />
            </li>)}
          </ul> : <div className="panel-empty"><div className="empty-icon"><Wrench size={22} aria-hidden /></div>
            {query.isPending ? 'جارٍ تحميل القائمة…' : 'لا توجد مواد مدرجة للفحص أو الصيانة.'}</div>}
        </section>

        <section className="panel overview-panel" aria-labelledby="locations-title">
          <div className="panel-heading">
            <h2 id="locations-title"><MapPin size={20} aria-hidden /> توزيع المخزون حسب المواقع</h2>
            {data && <small>{numberFormat.format(data.totalQuantity)} قطعة</small>}
          </div>
          {data?.locations.length ? <ul className="location-bars">
            {data.locations.map((location) => <li key={location.id}>
              <button type="button" onClick={() => openInventory({ locationId: location.id })}>
                <span>{location.name}</span><strong>{numberFormat.format(location.quantity)}</strong>
              </button>
              <progress max={data.totalQuantity} value={location.quantity} aria-label={location.name} />
            </li>)}
          </ul> : <div className="panel-empty"><div className="empty-icon"><MapPin size={22} aria-hidden /></div>
            {query.isPending ? 'جارٍ تحميل المواقع…' : data ? 'يظهر التوزيع عند تسجيل مواد في المواقع.' : 'تعذّر تحميل توزيع المخزون.'}</div>}
        </section>
      </div>
      {data && <div className="overview-summary">
        <span>{numberFormat.format(data.itemCount)} سجل جرد</span>
        <span>{numberFormat.format(data.connectorCount)} نوع موصل</span>
        <span>{numberFormat.format(data.locationCount)} موقع تخزين</span>
      </div>}
    </>
  );
}
