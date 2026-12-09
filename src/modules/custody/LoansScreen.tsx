import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArchiveRestore, ClipboardList, PackageCheck, Plus } from 'lucide-react';
import type { AvailableAsset, CheckoutDraft, LoanRecord, PageRequest, ReturnDraft } from '../../../shared/custody';
import { type ItemStatus } from '../../../shared/inventory';
import { messageOf } from '../../components/itemMedia';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';
import { custodyNumbers, localDateKey, onlyDate, Pager, timestamp } from './custodyView';
import './custody.css';

const states = { active: 'العهد النشطة', returned: 'العهد المستردة', all: 'كل العهد' } as const;

export function LoansScreen() {
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState<PageRequest['status']>('active');
  const [creating, setCreating] = useState(false);
  const [returning, setReturning] = useState<LoanRecord | null>(null);
  const [feedback, setFeedback] = useState('');
  const cache = useQueryClient();
  const result = useQuery({queryKey: ['custody',offset,status], queryFn: () => window.api.custody.list({ offset, status })});

  function update(message: string) {
    setFeedback(message);
    setCreating(false);
    setReturning(null);
    setOffset(0);
    for (const key of ['custody', 'custody-assets', 'audit', 'inventory', 'overview', 'item', 'reports', 'room-items', 'app']) {
      void cache.invalidateQueries({ queryKey: [key] });
    }
  }

  return <section className="custody-screen" aria-labelledby="loans-title">
    <header className="custody-heading">
      <div>
        <p className="custody-kicker"><ClipboardList size={15} aria-hidden /> حركة المستودع</p>
        <h1 id="loans-title">الإعارات والعهد</h1>
        <p>سجّل لمن سلّمت المادة، وتابع وقت إرجاعها وحالتها عند الاستلام.</p>
      </div>
      <button type="button" className="button primary-button" onClick={() => {setFeedback('');setCreating(true);}}>
        <Plus size={18} aria-hidden /> تسجيل إعارة
      </button>
    </header>
    {feedback && <p className="custody-feedback" role="status"><PackageCheck size={18} aria-hidden /> {feedback}</p>}
    <div className="panel custody-panel">
      <div className="custody-filter">
        <h2>سجل العهد</h2>
        <label>عرض <select aria-label='عرض' value={status} onChange={(event) => {
          const value = event.currentTarget.value as PageRequest['status'];
          setStatus(value); setOffset(0);
        }}>
          {Object.entries(states).map(([key,title]) => <option key={key} value={key}>{title}</option>)}
        </select></label>
      </div>
      {result.isError ? <p className="inline-error" role="alert">{messageOf(result.error, "تعذّرت قراءة السجل.")}</p>
        : result.isPending ? <p role="status">جارٍ قراءة العهد…</p>
          : !result.data.records.length ? <p className="custody-empty">لا توجد عهد ضمن هذا العرض.</p>
            : <div className="custody-table-wrap"><table className="custody-table">
              <thead><tr><th>المادة</th><th>المستلم والوجهة</th><th>الكمية</th><th>التسليم</th><th>الإرجاع</th><th>الإجراء</th></tr></thead>
              <tbody>{result.data.records.map(loan => <tr key={loan.id}>
                <th scope="row">{loan.itemName}<small><bdi>{loan.inventoryCode}</bdi></small></th>
                <td>{loan.borrowerName}<small>{loan.destination}</small>{loan.notes && <small>{loan.notes}</small>}</td>
                <td>{custodyNumbers.format(loan.quantity)}</td>
                <td>{timestamp(loan.checkedOutAt)}</td>
                <td>{loan.returnedAt ? timestamp(loan.returnedAt)
                  : loan.expectedReturn ? <><small className={loan.expectedReturn < localDateKey() ? 'custody-overdue' : undefined}>
                      {loan.expectedReturn < localDateKey() ? 'متأخرة' : 'متوقع'}</small>{onlyDate(loan.expectedReturn)}</>
                    : 'عهدة مفتوحة'}</td>
                <td>{loan.returnCondition ? <>
                  <StatusBadge status={loan.returnCondition} />
                  {loan.returnItemCode && <small>رمز القطعة: <bdi>{loan.returnItemCode}</bdi></small>}
                  {loan.returnFaultDescription && <details className="return-fault">
                    <summary>وصف الاستلام</summary>
                    <p>{loan.returnFaultDescription}</p>
                  </details>}
                </>
                  : loan.returnedAt ? 'تم الإرجاع' : <button className="button secondary-button" type="button" onClick={() => {
                    setFeedback(''); setReturning(loan);
                  }}><ArchiveRestore size={16} aria-hidden /> إرجاع</button>}</td>
              </tr>)}</tbody>
            </table></div>}
      <Pager offset={offset} hasMore={result.data?.hasMore ?? false} update={setOffset} />
    </div>
    {creating && <CheckoutForm close={() => setCreating(false)} complete={() => update('سُجلت الإعارة وحُجزت الكمية.')} />}
    {returning && <ReturnForm loan={returning} close={() => setReturning(null)} complete={(record) =>
      update(record.returnCondition === 'working' ? 'سُجل إرجاع العهدة.'
        : record.returnItemCode && record.returnItemCode !== record.inventoryCode
          ? 'سُجل الإرجاع وعُزلت القطعة من دون تغيير حالة البقية.'
          : record.returnItemCode ? 'سُجل الإرجاع وحالة القطعة.'
            : 'سُجل الإرجاع. تبقى دفعة المادة خارج الإعارة لحين الفحص.')} />}
  </section>;
}

function CheckoutForm({ close, complete }: { close: () => void; complete: () => void }) {
  const [search, setSearch] = useState('');
  const [asset, setAsset] = useState<AvailableAsset | null>(null);
  const [quantity, setQuantity] = useState('1');
  const [borrowerName, setBorrower] = useState('');
  const [destination, setDestination] = useState('');
  const [expectedReturn, setExpectedReturn] = useState('');
  const [notes, setNotes] = useState('');
  const options = useQuery({queryKey: ['custody-assets',search.trim()],
    queryFn: () => window.api.custody.available(search.trim())});
  const save = useMutation({mutationFn: (draft: CheckoutDraft) => window.api.custody.checkout(draft),onSuccess: complete});
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!asset || save.isPending) return;
    save.mutate({itemId:asset.id, quantity:Number(quantity), borrowerName, destination,
      expectedReturn:expectedReturn || null, notes});
  }
  return <Modal title="تسجيل إعارة أو عهدة" onClose={() => {if (!save.isPending) close();}}>
    <form className="custody-form" onSubmit={submit}>
      <div className="custody-field">
        <label htmlFor="custody-search">ابحث باسم المادة أو رمزها</label>
        <input id="custody-search" type="search" maxLength={120} value={search}
          onChange={event => {setSearch(event.currentTarget.value);setAsset(null);}} />
      </div>
      <div className="custody-field">
        <label htmlFor="custody-asset">المادة المتاحة للإعارة</label>
        <select id="custody-asset" required value={asset?.id ?? ''} onChange={event => {
          setAsset((options.data ?? []).find(item => item.id === event.currentTarget.value) ?? null);
          setQuantity('1');
        }}>
          <option value="">{options.isPending ? 'جارٍ البحث…' : 'اختر مادة'}</option>
          {options.data?.map(item => <option key={item.id} value={item.id}>
            {item.name} ({item.inventoryCode}) · متاح {custodyNumbers.format(item.available)}
          </option>)}
        </select>
        {options.isError ? <span role="alert" className="inline-error">{messageOf(options.error, "تعذّر تحميل المواد.")}</span>
          : options.data?.length === 0 && <small>لا توجد مواد صالحة ومتاحة مطابقة للبحث.</small>}
        {asset && <small>المتاح {custodyNumbers.format(asset.available)} من أصل {custodyNumbers.format(asset.total)}.</small>}
      </div>
      <label className="custody-field">الكمية
        <input required type="number" step={1} min={1} max={asset?.available ?? 1}
          value={quantity} onChange={event => setQuantity(event.currentTarget.value)} />
      </label>
      <label className="custody-field">اسم المستلم
        <input required maxLength={120} value={borrowerName} onChange={event => setBorrower(event.currentTarget.value)} />
      </label>
      <label className="custody-field">الوجهة / القسم
        <input required maxLength={160} value={destination} onChange={event => setDestination(event.currentTarget.value)} />
      </label>
      <label className="custody-field">تاريخ الإرجاع المتوقع (اختياري)
        <input type="date" min={localDateKey()} value={expectedReturn} onChange={event => setExpectedReturn(event.currentTarget.value)} />
        <small>اتركه فارغاً للعهدة المفتوحة.</small>
      </label>
      <label className="custody-field custody-wide">ملاحظات
        <textarea maxLength={500} rows={2} value={notes} onChange={event => setNotes(event.currentTarget.value)} />
      </label>
      {save.isError && <p role="alert" className="inline-error custody-wide">{messageOf(save.error, "تعذّر حفظ العملية.")}</p>}
      <div className="custody-actions custody-wide">
        <button className="button secondary-button" type="button" disabled={save.isPending} onClick={close}>إلغاء</button>
        <button className="button primary-button" type="submit" disabled={!asset || save.isPending}>
          {save.isPending ? 'جارٍ الحفظ…' : 'تأكيد التسليم'}
        </button>
      </div>
    </form>
  </Modal>;
}

function ReturnForm({loan,close,complete}: {loan: LoanRecord;close: () => void;complete: (record: LoanRecord) => void}) {
  const [condition, setCondition] = useState<ItemStatus | ''>('');
  const [faultDescription, setFaultDescription] = useState('');
  const needsInspection = condition === 'faulty' || condition === 'needs_check';
  const save = useMutation({mutationFn: (draft: ReturnDraft) => window.api.custody.return(draft), onSuccess: complete});
  return <Modal title="إرجاع العهدة" onClose={() => {if (!save.isPending) close();}}>
    <p>{loan.itemName} · {custodyNumbers.format(loan.quantity)} وحدة · {loan.borrowerName}</p>
    <form className="custody-form" onSubmit={event => {
      event.preventDefault();
      if (save.isPending) return;
      if (condition === 'working') save.mutate({id:loan.id,condition});
      else if (needsInspection && faultDescription.trim()) save.mutate({id:loan.id,condition,faultDescription});
    }}>
      <label className="custody-field custody-wide">حالة الوحدات المستردة
        <select required disabled={save.isPending} value={condition} onChange={event => setCondition(event.currentTarget.value as ItemStatus | '')}>
          <option value="">اختر حالة الاستلام</option>
          <option value="working">تعمل</option>
          <option value="needs_check">تحتاج فحصاً</option>
          <option value="faulty">معطّلة</option>
        </select>
      </label>
      {needsInspection && <>
        <label className="custody-field custody-wide">وصف العطل أو سبب الفحص
          <textarea required maxLength={1200} rows={3} value={faultDescription} disabled={save.isPending}
            onChange={event => setFaultDescription(event.currentTarget.value)} />
        </label>
        <p className="custody-wide">
          {loan.quantity > 1 ? 'تبقى الدفعة خارج الإعارة لحين الفحص، لأن هذا الإرجاع يشمل أكثر من قطعة.'
            : 'لن تُعار القطعة المستردة قبل فحصها. إذا كانت من دفعة شغّالة، تبقى بقية القطع متاحة حسب الإعارات.'}
        </p>
      </>}
      {save.isError && <p className="inline-error custody-wide" role="alert">{messageOf(save.error, "تعذّر حفظ العملية.")}</p>}
      <div className="custody-actions custody-wide">
        <button className="button secondary-button" type="button" disabled={save.isPending} onClick={close}>إلغاء</button>
        <button className="button primary-button" type="submit" disabled={!condition || save.isPending ||
          (needsInspection && !faultDescription.trim())}>تأكيد الإرجاع</button>
      </div>
    </form>
  </Modal>;
}
