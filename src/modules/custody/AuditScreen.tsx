import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import type { AuditEntry, AuditRequest } from '../../../shared/custody';
import { messageOf } from '../../components/itemMedia';
import { custodyNumbers, Pager, timestamp } from './custodyView';
import './custody.css';

const entities = {
  all: 'كل العمليات', item: 'المواد', connector: 'الموصلات', location: 'المواقع', loan: 'الإعارات والعهد', backup: 'النسخ الاحتياطية',
} satisfies Record<AuditRequest['entity'],string>;
const actions = {
  split_unit: 'فصل قطعة من المخزون', create: 'إضافة', update: 'تعديل', archive: 'أرشفة', checkout: 'تسليم عهدة',
  return: 'إرجاع عهدة', return_inspection: 'تسجيل فحص العهدة', layout_update: 'تعديل المخطط', import: 'استيراد مخطط', backup: 'نسخ احتياطي', restore: 'استعادة نسخة',
} as const;
const conditions = { working: 'تعمل', needs_check: 'تحتاج فحصاً', faulty: 'معطّلة' } as const;

function getLabel<T extends Record<string,string>>(values: T, key: unknown): string | undefined {
  return typeof key === 'string' && Object.hasOwn(values,key) ? values[key as keyof T] : undefined;
}

function detailsFor(entry: AuditEntry): string {
  const values = entry.details;
  if (!values) return '—';
  const descriptions: string[] = [];
  if (typeof values.quantity === 'number' && Number.isSafeInteger(values.quantity)) {
    descriptions.push(typeof values.previousQuantity === 'number' && values.previousQuantity !== values.quantity
      ? `الكمية من ${custodyNumbers.format(values.previousQuantity)} إلى ${custodyNumbers.format(values.quantity)}`
      : `الكمية: ${custodyNumbers.format(values.quantity)}`);
  }
  const status = getLabel(conditions,values.returnCondition ?? values.status);
  const old = getLabel(conditions,values.previousStatus);
  if (status) descriptions.push(old && old !== status ? `الحالة من «${old}» إلى «${status}»` : `الحالة: ${status}`);
  if (typeof values.splitCode === 'string') {
    const condition = getLabel(conditions, values.splitStatus);
    descriptions.push(`رمز القطعة المفصولة: ${values.splitCode}${condition ? ` (${condition})` : ''}`);
  }
  if (typeof values.returnedItemCode === 'string') {
    descriptions.push(`رمز القطعة المستردة: ${values.returnedItemCode}`);
  }
  return descriptions.join(' · ') || '—';
}

export function AuditScreen() {
  const [offset,setOffset] = useState(0);
  const [entity,setEntity] = useState<AuditRequest['entity']>('all');
  const result = useQuery({queryKey: ['audit',offset,entity], queryFn: () => window.api.audit.list({offset,entity})});
  return <section className="custody-screen" aria-labelledby="audit-title">
    <header className="custody-heading">
      <div>
        <p className="custody-kicker"><ShieldCheck size={15} aria-hidden /> توثيق العمليات</p>
        <h1 id="audit-title">سجل التدقيق</h1>
        <p>راجع التغييرات المسجلة محلياً منذ تحديث التطبيق. السجل للقراءة فقط من هذه الشاشة.</p>
      </div>
    </header>
    <div className="panel custody-panel">
      <div className="custody-filter">
        <h2>العمليات المسجلة</h2>
        <label>نوع السجل <select aria-label='نوع السجل' value={entity} onChange={(event) => {
          setEntity(event.currentTarget.value as AuditRequest['entity']); setOffset(0);
        }}>
          {Object.entries(entities).map(([key,title]) => <option key={key} value={key}>{title}</option>)}
        </select></label>
      </div>
      {result.isError ? <p role="alert" className="inline-error">{messageOf(result.error, "تعذّرت قراءة السجل.")}</p>
        : result.isPending ? <p role="status">جارٍ قراءة سجل التدقيق…</p>
          : !result.data.records.length ? <p className="custody-empty">لا توجد عمليات مسجلة ضمن هذا العرض.</p>
            : <div className="custody-table-wrap"><table className="custody-table">
              <thead><tr><th>التاريخ والوقت</th><th>المستخدم</th><th>النوع</th><th>السجل</th><th>العملية</th><th>التفاصيل</th></tr></thead>
              <tbody>{result.data.records.map(entry => <tr key={entry.id}>
                <td>{timestamp(entry.createdAt)}</td>
                <td>{entry.actorName ?? '—'}</td>
                <td>{getLabel(entities,entry.entityType) ?? entry.entityType}</td>
                <th scope="row">{entry.entityLabel ?? '—'}</th>
                <td>{getLabel(actions,entry.action) ?? entry.action}</td>
                <td>{detailsFor(entry)}</td>
              </tr>)}</tbody>
            </table></div>}
      <Pager offset={offset} hasMore={result.data?.hasMore ?? false} update={setOffset} />
    </div>
  </section>;
}
