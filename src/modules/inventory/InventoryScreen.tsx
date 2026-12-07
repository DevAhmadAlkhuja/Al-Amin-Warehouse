import { useLocalUser } from '../accounts/AccountsScreen';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cable, ListFilter, MapPin, Plus, RotateCcw, Ruler } from 'lucide-react';
import { itemStatuses, itemTypes, type EndpointFilter, type ItemSort } from '../../../shared/inventory';
import { locationLabel, statusLabels, typeLabels } from '../../inventoryLabels';
import { useInventoryUi } from '../../inventoryUi';
import { CableBuilder } from './CableBuilder';
import { ConnectorPicker } from './ConnectorPicker';
import { InventoryTable } from './InventoryTable';
import { useConnectorsById } from './useConnectorsById';

export function InventoryScreen() {
  const filters = useInventoryUi((state) => state.filters);
  const setFilters = useInventoryUi((state) => state.setFilters);
  const setPage = useInventoryUi((state) => state.setPage);
  const canWrite = useLocalUser()?.role !== 'viewer';
  const openAdd = useInventoryUi((state) => state.openAdd);
  const reset = useInventoryUi((state) => state.resetFilters);
  const search = useDeferredValue(filters.text);
  const [picker, setPicker] = useState<'a' | 'b' | null>(null);
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => window.api.locations.list() });
  const locationsById = useMemo(() => new Map(locations.data?.map(item => [item.id, item])), [locations.data]);
  const connectorsById = useConnectorsById([filters.a?.id, filters.b?.id]);
  const request = { ...filters, text: search };
  const query = useQuery({ queryKey: ['inventory', request], queryFn: () => window.api.items.list(request) });
  const busy = query.isPending || search !== filters.text;

  useEffect(() => {
    if (!query.data || busy) return;
    const finalPage = Math.max(0, Math.ceil(query.data.total / filters.pageSize) - 1);
    if (filters.page > finalPage) setPage(finalPage);
  }, [query.data, busy, filters.page, filters.pageSize, setPage]);

  const hasFilters = Boolean(filters.text || filters.a || filters.b || filters.status ||
    filters.type || filters.locationId || filters.minimumLength !== null);

  function choose(value: EndpointFilter | null) {
    if (!picker) return;
    setFilters({ [picker]: value });
    setPicker(null);
  }

  function sort(column: ItemSort) {
    setFilters({ sort: column, descending: filters.sort === column ? !filters.descending : false });
  }

  return (
    <>
      <header className="page-heading">
        <div>
          <h1>الجرد والبحث بالكابلات</h1>
          <p>ابحث عن المواد باستخدام شكل الموصل والطول والحالة.</p>
        </div>
        <div className="form-actions">
          {hasFilters && <button type="button" className="button secondary-button" onClick={reset}>
            <RotateCcw size={16} aria-hidden /> مسح الفلاتر
          </button>}
          {canWrite && <button type="button" className="button primary-button" onClick={openAdd}><Plus size={17} aria-hidden /> إضافة مادة</button>}
        </div>
      </header>

      <section className="panel cable-panel" aria-label="البحث بأطراف الكابل">
        <div className="panel-heading cable-heading">
          <h2><Cable size={21} aria-hidden /> أطراف الكابل</h2>
          <div className="segments" role="group" aria-label="طريقة مطابقة الأطراف">
            <button type="button" aria-pressed={filters.mode === 'both'} onClick={() => setFilters({ mode: 'both' })}>الطرفان</button>
            <button type="button" aria-pressed={filters.mode === 'any'} onClick={() => setFilters({ mode: 'any', a: filters.a ?? filters.b, b: null })}>أي طرف</button>
          </div>
        </div>
        <CableBuilder mode={filters.mode} first={filters.a} second={filters.b} byId={connectorsById} onChoose={setPicker} />
        <div className="inventory-filters">
          <label><span><Ruler size={15} aria-hidden /> الحد الأدنى للطول (م)</span>
            <input type="number" min={0} max={1_000_000} step="any" placeholder="كل الأطوال"
              value={filters.minimumLength ?? ''} onChange={(event) => {
                const value = event.currentTarget.valueAsNumber;
                setFilters({ minimumLength: Number.isFinite(value) && value >= 0 && value <= 1_000_000 ? value : null });
              }} />
          </label>
          <label><span><ListFilter size={15} aria-hidden /> الحالة</span>
            <select aria-label="الحالة" value={filters.status ?? ''} onChange={(event) =>
              setFilters({ status: (event.currentTarget.value || null) as typeof filters.status })}>
              <option value="">كل الحالات</option>
              {itemStatuses.map(status => <option key={status} value={status}>{statusLabels[status]}</option>)}
            </select>
          </label>
          <label><span>الفئة</span>
            <select aria-label="الفئة" value={filters.type ?? ''} onChange={(event) =>
              setFilters({ type: (event.currentTarget.value || null) as typeof filters.type })}>
              <option value="">كل الفئات</option>
              {itemTypes.map(type => <option key={type} value={type}>{typeLabels[type]}</option>)}
            </select>
          </label>
          <label><span><MapPin size={15} aria-hidden /> الموقع</span>
            <select aria-label="الموقع" value={filters.locationId ?? ''} disabled={locations.isPending || locations.isError}
              onChange={(event) => setFilters({ locationId: event.currentTarget.value || null })}>
              <option value="">كل المواقع</option>
              {locations.data?.map(location => <option key={location.id} value={location.id}>{locationLabel(location.id, locationsById)}</option>)}
            </select>
          </label>
        </div>
      </section>

      <InventoryTable result={busy ? undefined : query.data} filters={filters} locations={locationsById} busy={busy}
        error={query.isError} onRetry={() => void query.refetch()} onSort={sort} onPage={setPage} onReset={reset} hasFilters={hasFilters} />
      {picker && <ConnectorPicker key={picker}
        title={filters.mode === 'any' ? 'اختيار الموصل المطلوب' : picker === 'a' ? 'اختيار الطرف الأول' : 'اختيار الطرف الثاني'}
        value={filters[picker]} onSelect={choose} onClose={() => setPicker(null)} />}
    </>
  );
}
