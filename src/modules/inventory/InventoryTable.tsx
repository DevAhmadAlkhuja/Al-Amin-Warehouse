import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, PackageSearch, Repeat2, MoveRight } from 'lucide-react';
import type { InventoryLocation, InventoryPage, InventoryRequest, InventoryRow, ItemSort } from '../../../shared/inventory';
import { useInventoryUi } from '../../inventoryUi';
import { StatusBadge } from '../../components/StatusBadge';
import { locationLabel, numberFormat, typeLabels } from '../../inventoryLabels';

const sortable = new Set<ItemSort>(['code', 'name', 'length', 'quantity']);
const count = numberFormat.format;

function ItemTitle({ item }: { item: InventoryRow }) {
  const openItem = useInventoryUi(state => state.openItem);
  return <button type="button" className="table-item-link" onClick={() => openItem(item.id)}>{item.name}</button>;
}

const columns: ColumnDef<InventoryRow>[] = [
  { id: 'code', header: 'رمز الجرد', cell: ({ row }) => <bdi className="inventory-code">{row.original.inventoryCode}</bdi> },
  { id: 'name', header: 'المادة والموصلات', cell: ({ row }) => {
    const item = row.original;
    return <div className="item-cell"><ItemTitle item={item} />
      <small>{typeLabels[item.itemType]}{item.standard && <> · <bdi>{item.standard}</bdi></>}</small>
      {item.ends.length > 0 && <div className="table-connectors">
        {(['A', 'B'] as const).map((side) => {
          const ends = item.ends.filter((end) => end.side === side);
          if (!ends.length) return null;
          return <span key={side} title={side === 'A' ? 'الطرف الأول' : 'الطرف الثاني'}>
            <bdi className="table-side">{side}</bdi>
            {ends.map((end, index) => <span key={end.connectorId + end.gender + index}>
              <bdi>{end.name}</bdi> {end.gender === 'male' ? 'ذكر' : 'أنثى'}
              {end.quantity > 1 && <> ×{count(end.quantity)}</>}{index < ends.length - 1 && '، '}
            </span>)}
          </span>;
        })}
      </div>}
    </div>;
  }},
  { id: 'direction', header: 'اتجاه الإشارة', cell: ({ row }) => {
    const { signalDirection, signalNote } = row.original;
    if (!signalDirection && !signalNote) return '—';
    return <div className="direction-cell">
      {signalDirection && <span className={`direction-pill ${signalDirection === 'unidirectional' ? 'direction-one' : ''}`}>
        {signalDirection === 'unidirectional' ? <MoveRight size={13} aria-hidden /> : <Repeat2 size={13} aria-hidden />}
        {signalDirection === 'unidirectional' ? 'أحادي الاتجاه' : 'ثنائي الاتجاه'}
      </span>}
      {signalNote && <bdi className="direction-note">{signalNote}</bdi>}
    </div>;
  }},
  { id: 'length', header: 'الطول', cell: ({ row }) => row.original.lengthMeters === null ? '—' : count(row.original.lengthMeters) + ' م' },
  { id: 'quantity', header: 'الكمية', cell: ({ row }) => count(row.original.quantity) },
  { id: 'location', header: 'الموقع', cell: ({ row, table }) => {
    const locations = table.options.meta as { locations: ReadonlyMap<string, InventoryLocation> };
    const item = row.original;
    return <span title={locationLabel(item.locationId, locations.locations)}>{item.locationName ?? '—'}</span>;
  }},
  { id: 'status', header: 'الحالة', cell: ({ row }) => <StatusBadge status={row.original.status} /> },
];

const emptyRows: InventoryRow[] = [];

export function InventoryTable({ result, filters, locations, busy, error, onRetry, onSort, onPage, onReset, hasFilters }: {
  result?: InventoryPage; filters: InventoryRequest; locations: ReadonlyMap<string, InventoryLocation>;
  busy: boolean; error: boolean; onRetry: () => void; onSort: (sort: ItemSort) => void; onPage: (page: number) => void;
  onReset: () => void; hasFilters: boolean;
}) {
  const total = result?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / filters.pageSize));
  const table = useReactTable({
    data: result?.rows ?? emptyRows,
    columns, meta: { locations },
    state: { pagination: { pageIndex: filters.page, pageSize: filters.pageSize } },
    manualPagination: true, manualSorting: true, rowCount: total,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
  });
  return (
    <section className="panel inventory-results" aria-labelledby="inventory-results-title" aria-busy={busy}>
      <div className="panel-heading">
        <h2 id="inventory-results-title">نتائج الجرد</h2>
        <span className="result-count" aria-live="polite">{result ? count(total) + ' مادة' : '—'}</span>
      </div>
      <div className="table-scroll">
        <table className="inventory-table">
          <thead>{table.getHeaderGroups().map(group => <tr key={group.id}>
            {group.headers.map(header => {
              const sort = header.column.id as ItemSort;
              const active = sort === filters.sort;
              const sortIcon = active ? filters.descending ? <ArrowDown size={13} aria-hidden /> : <ArrowUp size={13} aria-hidden /> : <ArrowUpDown size={13} aria-hidden />;
              return <th key={header.id} scope="col" aria-sort={active ? filters.descending ? 'descending' : 'ascending' : undefined}>
                {sortable.has(sort)
                  ? <button type="button" className="table-sort" onClick={() => onSort(sort)}>
                    {flexRender(header.column.columnDef.header, header.getContext())} {sortIcon}
                  </button>
                  : flexRender(header.column.columnDef.header, header.getContext())}
              </th>;
            })}
          </tr>)}</thead>
          <tbody>
            {table.getRowModel().rows.map(row => <tr key={row.id}>
              {row.getVisibleCells().map(cell => <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}
            </tr>)}
            {!table.getRowModel().rows.length && <tr><td colSpan={columns.length}>
              <div className="inventory-empty">
                <div className="empty-icon"><PackageSearch size={24} aria-hidden /></div>
                <strong>{error ? 'تعذّر تحميل الجرد' : busy ? 'جارٍ البحث…' : hasFilters ? 'لا توجد مواد مطابقة' : 'الجرد فارغ حالياً'}</strong>
                {error ? <button className="text-button" type="button" onClick={onRetry}>إعادة المحاولة</button>
                  : hasFilters && !busy ? <button className="text-button" type="button" onClick={onReset}>إزالة الفلاتر</button> : null}
              </div>
            </td></tr>}
          </tbody>
        </table>
      </div>
      <div className="pagination">
        <span>{total ? count(filters.page * filters.pageSize + 1) + '–' + count(Math.min((filters.page + 1) * filters.pageSize, total)) + ' من ' + count(total) : '٠ نتيجة'}</span>
        <div>
          <button type="button" className="icon-button" disabled={busy || !table.getCanPreviousPage()}
            onClick={() => onPage(filters.page - 1)} aria-label="الصفحة السابقة"><ChevronRight size={18} aria-hidden /></button>
          <span>{count(filters.page + 1)} / {count(pages)}</span>
          <button type="button" className="icon-button" disabled={busy || !table.getCanNextPage()}
            onClick={() => onPage(filters.page + 1)} aria-label="الصفحة التالية"><ChevronLeft size={18} aria-hidden /></button>
        </div>
      </div>
    </section>
  );
}
