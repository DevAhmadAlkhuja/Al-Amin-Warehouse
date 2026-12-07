import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Plus, Search, X } from 'lucide-react';
import { connectorCategories, type ConnectorSearchHit } from '../../../shared/ipc';
import type { ConnectorGender, EndpointFilter } from '../../../shared/inventory';
import { ConnectorIcon } from './CableBuilder';
import { CustomConnectorForm } from './CustomConnectorForm';
import { useMedia } from '../../components/itemMedia';
import { connectorCategoryLabels } from './connectorVisual';

const genders = [
  { id: 'any', label: 'أي جنس' }, { id: 'male', label: 'ذكر' }, { id: 'female', label: 'أنثى' },
] as const;

function ConnectorThumbnail({ connector, gender }: { connector: ConnectorSearchHit; gender: ConnectorGender }) {
  const path = gender === 'female' ? connector.femaleImagePath : gender === 'male' ? connector.maleImagePath
    : connector.maleImagePath ?? connector.femaleImagePath;
  const photo = useMedia(path);
  return photo ? <img src={photo} alt="" /> : <ConnectorIcon connector={connector} />;
}

export function ConnectorPicker({ title, value, onSelect, onClose, exactGender = false }: {
  title: string; value: EndpointFilter | null; exactGender?: boolean;
  onSelect: (value: EndpointFilter | null) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [gender, setGender] = useState<ConnectorGender>(value?.gender ?? 'any');
  const [adding, setAdding] = useState(false);
  const [category, setCategory] = useState<ConnectorSearchHit['category'] | ''>('');
  const query = useQuery({ queryKey: ['connectors', text],
    queryFn: () => window.api.connectors.search({ text, limit: 100 }) });
  const connectors = query.data?.filter((connector) =>
    (!category || connector.category === category) &&
    (gender === 'any' || (gender === 'male' ? connector.hasMale : connector.hasFemale)));

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    if (!adding) search.current?.focus();
  }, [adding]);

  return (
    <dialog ref={dialog} className="connector-dialog" aria-labelledby="connector-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="dialog-content">
        {adding ? <CustomConnectorForm onBack={() => setAdding(false)} onCreated={connector => {
          const selected = gender === 'male' && connector.hasMale || gender === 'female' && connector.hasFemale
            ? gender : !exactGender ? 'any' : connector.hasMale ? 'male' : 'female';
          onSelect({ id: connector.id, gender: selected });
        }} /> : <>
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
        {exactGender && gender === 'any' && <p className="picker-gender-hint">بتقدر تختار «ذكر» للقابس أو «أنثى» للمأخذ. إذا ما حددت، الخيار بيبيّن النوع اللي رح يختاره.</p>}
        <div className="connector-options" aria-busy={query.isPending}>
          {query.isError && <p role="alert">تعذّر تحميل الموصلات. <button className="text-button" onClick={() => void query.refetch()}>إعادة المحاولة</button></p>}
          {query.isPending && <p>جارٍ البحث عن الموصلات…</p>}
          {connectors?.length === 0 && <p>لا توجد موصلات مطابقة.</p>}
          {connectors?.map((connector) => {
            const selectedGender = exactGender && gender === 'any' ? (connector.hasMale ? 'male' : 'female') : gender;
            const form = selectedGender === 'male' ? 'قابس (ذكر)' : selectedGender === 'female' ? 'مأخذ (أنثى)' : '';
            return <button type="button" className="connector-option" key={connector.id}
            onClick={() => onSelect({ id: connector.id, gender: selectedGender })}>
            <span className="connector-option-preview"><ConnectorThumbnail connector={connector} gender={selectedGender} /></span>
            <span className="connector-option-label"><strong>{connector.nameAr}</strong>
              <small>{[connectorCategoryLabels[connector.category], exactGender && form].filter(Boolean).join(' · ')}</small></span>
            {value?.id === connector.id && <Check size={17} aria-hidden />}
          </button>; })}
        </div>
        <div className="picker-footer connector-footer">
          <button type="button" className="button primary-button" onClick={() => setAdding(true)}><Plus size={16} aria-hidden /> إضافة نوع موصل جديد</button>
          {value && <button type="button" className="text-button" onClick={() => onSelect(null)}>إزالة اختيار الموصل</button>}
        </div>
        </>}
      </div>
    </dialog>
  );
}
