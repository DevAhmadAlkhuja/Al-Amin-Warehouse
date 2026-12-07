import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, Plug } from 'lucide-react';
import { connectorCategories, type ConnectorSearchHit } from '../../../shared/ipc';
import { keepMedia, type ConnectorDraft } from '../../../shared/item-workflows';
import { PhotoEditor } from '../../components/PhotoEditor';
import { messageOf } from '../../components/itemMedia';
import { connectorCategoryLabels } from './connectorVisual';

const initial: ConnectorDraft = {
  nameAr: '', nameEn: '', category: 'other', aliases: '',
  hasMale: true, hasFemale: true, malePhoto: keepMedia, femalePhoto: keepMedia,
};

export function CustomConnectorForm({ onCreated, onBack }: {
  onCreated: (connector: ConnectorSearchHit) => void; onBack: () => void;
}) {
  const cache = useQueryClient();
  const [draft, setDraft] = useState(initial);
  const [processing, setProcessing] = useState(false);
  const [tab, setTab] = useState<'male' | 'female'>('male');
  const currentTab = tab === 'male' && !draft.hasMale ? 'female' : tab === 'female' && !draft.hasFemale ? 'male' : tab;
  const mutation = useMutation({
    mutationFn: () => window.api.connectors.create(draft),
    onSuccess: (connector) => {
      cache.setQueryData<ConnectorSearchHit[]>(['connectors', ''], (list) => [connector, ...(list ?? [])]);
      void cache.invalidateQueries({ queryKey: ['connectors'] });
      void cache.invalidateQueries({ queryKey: ['overview'] });
      onCreated(connector);
    },
  });
  function patch(changes: Partial<ConnectorDraft>) { setDraft(previous => ({ ...previous, ...changes })); }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!processing && !mutation.isPending) mutation.mutate();
  }

  return <>
    <div className="panel-heading">
      <h2 id="connector-title"><Plug size={18} aria-hidden /> إضافة نوع موصل جديد</h2>
      <button className="text-button" type="button" onClick={onBack} disabled={mutation.isPending}><ArrowRight size={16} aria-hidden /> المكتبة</button>
    </div>
    <form onSubmit={submit} className="custom-connector-form">
      <fieldset disabled={mutation.isPending}>
        <div className="custom-connector-fields">
          <label>اسم الموصل بالعربية<input required maxLength={100} value={draft.nameAr} onChange={event => patch({ nameAr: event.currentTarget.value })} /></label>
          <label>الاسم التقني بالإنجليزية<input dir="ltr" maxLength={100} value={draft.nameEn} onChange={event => patch({ nameEn: event.currentTarget.value })} /></label>
          <label>الفئة<select value={draft.category} onChange={event => patch({ category: event.currentTarget.value as ConnectorDraft['category'] })}>
            {connectorCategories.map(category => <option value={category} key={category}>{connectorCategoryLabels[category]}</option>)}
          </select></label>
          <label>الكلمات الشائعة<input maxLength={400} value={draft.aliases} placeholder="مثلاً شاحن، رأس أصفر" onChange={event => patch({ aliases: event.currentTarget.value })} /></label>
          <div className="gender-options" role="group" aria-label="الأجناس المتوفرة">
            <label><input type="checkbox" disabled={processing} checked={draft.hasMale} onChange={event => patch({ hasMale: event.currentTarget.checked })} /> ذكر</label>
            <label><input type="checkbox" disabled={processing} checked={draft.hasFemale} onChange={event => patch({ hasFemale: event.currentTarget.checked })} /> أنثى</label>
          </div>
        </div>
        {(draft.hasMale || draft.hasFemale) && <div>
          <div className="segments photo-tabs" role="group" aria-label="صور وجهي الموصل">
            {draft.hasMale && <button type="button" disabled={processing} aria-pressed={currentTab === 'male'} onClick={() => setTab('male')}>صورة الذكر</button>}
            {draft.hasFemale && <button type="button" disabled={processing} aria-pressed={currentTab === 'female'} onClick={() => setTab('female')}>صورة الأنثى</button>}
          </div>
          <PhotoEditor key={currentTab} label={currentTab === 'male' ? 'صورة وجه الموصل الذكر' : 'صورة وجه الموصل الأنثى'}
            value={currentTab === 'male' ? draft.malePhoto : draft.femalePhoto} camera cutout onProcessingChange={setProcessing}
            onChange={photo => patch(currentTab === 'male' ? { malePhoto: photo } : { femalePhoto: photo })} />
        </div>}
      </fieldset>
      {mutation.isError && <p role="alert" className="form-error">{messageOf(mutation.error, 'تعذّر إضافة الموصل.')}</p>}
      <div className="form-actions">
        <button type="button" className="button secondary-button" disabled={mutation.isPending} onClick={onBack}>إلغاء</button>
        <button type="submit" className="button primary-button" disabled={mutation.isPending || processing || (!draft.hasMale && !draft.hasFemale)}>
          <Check size={17} aria-hidden /> {mutation.isPending ? 'جارٍ الحفظ…' : 'حفظ وإضافة إلى المكتبة'}
        </button>
      </div>
    </form>
  </>;
}
