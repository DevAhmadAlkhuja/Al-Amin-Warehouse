import { ChevronLeft, ChevronRight } from 'lucide-react';

import { custodyPageSize } from '../../../shared/custody';
export const custodyNumbers = new Intl.NumberFormat('ar');
const dateTimes = new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' });
const dates = new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeZone: 'UTC' });

export function timestamp(value: string): string {
  const clean = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/u.test(value) ? value.replace(' ', 'T') + 'Z' : value;
  const date = new Date(clean);
  return Number.isFinite(date.getTime()) ? dateTimes.format(date) : '—';
}

export function onlyDate(value: string): string {
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) ? dates.format(date) : '—';
}

export function localDateKey(now = new Date()): string {
  return `${String(now.getFullYear()).padStart(4,'0')}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
}

export function Pager({ offset, hasMore, update }: { offset: number; hasMore: boolean; update: (offset: number) => void }) {
  if (!offset && !hasMore) return null;
  return <nav className="custody-pager" aria-label="صفحات النتائج">
    <button className="button secondary-button" type="button" disabled={!offset} onClick={() => update(offset - custodyPageSize)}>
      <ChevronRight size={16} aria-hidden /> السابقة
    </button>
    <span>صفحة {custodyNumbers.format(offset / custodyPageSize + 1)}</span>
    <button className="button secondary-button" type="button" disabled={!hasMore} onClick={() => update(offset + custodyPageSize)}>
      التالية <ChevronLeft size={16} aria-hidden />
    </button>
  </nav>;
}
