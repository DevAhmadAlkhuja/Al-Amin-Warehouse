import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Search, X } from 'lucide-react';
import { connectorCategories, type ConnectorSearchHit } from '../../../shared/ipc';
import type { ConnectorGender, EndpointFilter } from '../../../shared/inventory';
import { ConnectorIcon } from './CableBuilder';
import { connectorCategoryLabels } from './connectorVisual';

const genders = [
  { id: 'any', label: 'أي جنس' }, { id: 'male', label: 'ذكر' }, { id: 'female', label: 'أنثى' },
] as const;

export function ConnectorPicker({ title, value, onSelect, onClose }: {
  title: string; value: EndpointFilter | null;
  onSelect: (value: EndpointFilter | null) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [gender, setGender] = useState<ConnectorGender>(value?.gender ?? 'any');
  const [category, setCategory] = useState<ConnectorSearchHit['category'] | ''>('');
  const query = useQuery({ queryKey: ['connectors', text],
    queryFn: () => window.api.connectors.search({ text, limit: 100 }) });
  const connectors = query.data?.filter((connector) =>
    (!category || connector.category === category) &&
    (gender === 'any' || (gender === 'male' ? connector.hasMale : connector.hasFemale)));

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    search.current?.focus();
  }, []);

  return (
    <dialog ref={dialog} className="connector-dialog" aria-labelledby="connector-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="dialog-content">
        <div className="panel-heading">
          <h2 id="connector-title">{title}</h2>
          <button type="button" className="icon-button" aria-label="إغلاق اختيار الموصل" onClick={onClose}><X size={20} aria-hidden /></button>
        </div>
        <div className="picker-controls">
          <label className="picker-search"><Search size={17} aria-hidden />
            <input ref={search} type="search" value={text} maxLength={256} placeholder="موصل أو اسم شائع، مثل ميكي أو طابعة"
              aria-label="ابحث عن موصل" onChange={(event) => setText(event.currentTarget.value)} />
          </label>
          <div className="picker-filter-line">
            <label>الفئة <select value={category} onChange={(event) => setCategory(event.currentTarget.value as typeof category)}>
              <option value="">كل الفئات</option>
              {connectorCategories.map((key) => <option key={key} value={key}>{connectorCategoryLabels[key]}</option>)}
            </select></label>
            <div className="segments" role="group" aria-label="جنس الموصل">
              {genders.map((option) => <button key={option.id} type="button" aria-pressed={gender === option.id}
                onClick={() => setGender(option.id)}>{option.label}</button>)}
            </div>
          </div>
        </div>
        <div className="connector-options" aria-busy={query.isPending}>
          {query.isError && <p role="alert">تعذّر تحميل الموصلات. <button className="text-button" onClick={() => void query.refetch()}>إعادة المحاولة</button></p>}
          {query.isPending && <p>جارٍ البحث عن الموصلات…</p>}
          {connectors?.length === 0 && <p>لا توجد موصلات مطابقة.</p>}
          {connectors?.map((connector) => <button type="button" className="connector-option" key={connector.id}
            onClick={() => onSelect({ id: connector.id, gender })}>
            <span className="connector-option-preview"><ConnectorIcon connector={connector} /></span>
            <span className="connector-option-label"><strong>{connector.nameAr}</strong>
              <small>{connectorCategoryLabels[connector.category]}</small></span>
            {value?.id === connector.id && <Check size={17} aria-hidden />}
          </button>)}
        </div>
        {value && <div className="picker-footer"><button type="button" className="text-button" onClick={() => onSelect(null)}>إزالة الموصل من البحث</button></div>}
      </div>
    </dialog>
  );
}
