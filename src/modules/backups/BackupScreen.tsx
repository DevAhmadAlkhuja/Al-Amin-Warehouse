import { useState } from 'react';
import { Archive, HardDriveDownload, RotateCcw } from 'lucide-react';

export function BackupScreen() {
  const [pending, setPending] = useState<'create' | 'restore' | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function run(action: 'create' | 'restore') {
    setPending(action);
    setNotice('');
    setError('');
    let restarting = false;
    try {
      const completed = await window.api.backups[action]();
      restarting = completed && action === 'restore';
      if (completed) setNotice(restarting ? 'تم التحقق من النسخة. ستُطبّق الاستعادة عند إعادة التشغيل.' :
        'حُفظت النسخة الاحتياطية بنجاح.');
    } catch (failure) {
      const message = failure instanceof Error ? failure.message.split(/Error:\s*/).at(-1) : '';
      setError(message || 'تعذّرت العملية.');
    } finally {
      if (!restarting) setPending(null);
    }
  }

  return <section className="screen-stack" aria-labelledby="backup-title">
    <article className="panel form-fields">
      <div className="panel-heading">
        <h2 id="backup-title"><Archive size={20} aria-hidden /> النسخ الاحتياطي والاستعادة</h2>
      </div>
      <p>احفظ الجرد والصور والشعار ومخطط الغرفة في ملف ZIP محلي واحد.</p>
      <p>الملف غير مشفّر. احتفظ به في مكان آمن خارج مجلد بيانات التطبيق.</p>
      <p>ينشئ التطبيق نسخة يومية محلية أثناء تشغيله ويحتفظ بآخر ١٤ نسخة يومية.</p>
      <div className="form-actions">
        <button type="button" className="button primary-button" disabled={pending !== null}
          onClick={() => void run('create')}>
          <HardDriveDownload size={18} aria-hidden /> إنشاء نسخة احتياطية
        </button>
        <button type="button" className="button" disabled={pending !== null}
          onClick={() => void run('restore')}>
          <RotateCcw size={18} aria-hidden /> استعادة نسخة
        </button>
      </div>
      <p>الاستعادة تستبدل الجرد والحسابات المحلية بعد تأكيدك. تُحفظ البيانات الحالية في مجلد أمان منفصل.</p>
      <div role="status">{notice || (pending ? 'جارٍ التحقق ومعالجة الملف…' : '')}</div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </article>
  </section>;
}
