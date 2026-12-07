import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, FileSpreadsheet, FileText, Minus, Plus } from 'lucide-react';
import { defaultInventory, itemStatuses } from '../../../shared/inventory';
import type { ReportFilters, ReportFormat, ReportPreview } from '../../../shared/reports';
import { numberFormat, statusLabels } from '../../inventoryLabels';
import { useInventoryUi } from '../../inventoryUi';
import './reports.css';

type Scope = 'all' | 'filtered';
const n = numberFormat.format;
const statusIcon = { working: '✓', needs_check: '!', faulty: '×' };
const reportDate = new Intl.DateTimeFormat('ar-SY', { dateStyle: 'medium' });

function StatusChart({ report }: { report: ReportPreview }) {
  const ratio = (value: number) => report.totalQuantity ? 100 * value / report.totalQuantity : 0;
  const working = ratio(report.byStatus.working);
  const review = working + ratio(report.byStatus.needs_check);
  const background = report.totalQuantity
    ? `conic-gradient(#0b886c 0% ${working}%, #e8a830 ${working}% ${review}%, #bb3448 ${review}% 100%)`
    : '#dde7e2';
  return <section className="panel report-summary" aria-label="ملخّص حالات المواد">
    <h2>ملخّص حالات المواد</h2>
    <div className="report-donut" style={{ background }} aria-hidden="true">
      <div><strong>{n(report.totalQuantity)}</strong><small>إجمالي القطع</small></div>
    </div>
    <div className="report-legend">
      {itemStatuses.map(status => <div key={status} className={status}>
        <span><i aria-hidden>{statusIcon[status]}</i> {statusLabels[status]}</span>
        <strong>{n(report.byStatus[status])}</strong>
      </div>)}
    </div>
  </section>;
}

function ReportPaper({ report, scale }: { report: ReportPreview; scale: number }) {
  const branding = useQuery({ queryKey: ['branding'], queryFn: () => window.api.branding.read() });
  return <div className="report-paper" style={{ fontSize: scale + '%' }}>
    <div className="report-paper-head">
      {branding.data?.logoUrl ? <img src={branding.data.logoUrl} alt="شعار المديرية" /> : <span className="report-paper-mark">جرد تقنية المعلومات</span>}
      <div><strong>الجمهورية العربية السورية</strong><strong>مديرية الأنشطة الرياضية والثقافية</strong><span>قسم تقنية المعلومات</span></div>
    </div>
    <h3>تقرير جرد قسم تقنية المعلومات</h3>
    <p className="report-paper-date">{reportDate.format(new Date(report.generatedAt))}</p>
    <p className="report-filters-summary">
      {report.filterDescriptions.length ? report.filterDescriptions.join(' · ') : 'النطاق: الجرد الكامل'}
    </p>
    <div className="report-paper-totals">
      <span>المواد: <b>{n(report.rowCount)}</b></span>
      <span>إجمالي القطع: <b>{n(report.totalQuantity)}</b></span>
      {itemStatuses.map(status => <span key={status} className={status}>{statusLabels[status]}: <b>{n(report.byStatus[status])}</b></span>)}
    </div>
    <div className="report-paper-table-wrap">
      <table className="report-paper-table">
        <thead><tr>{['رمز الجرد', 'المادة', 'الموقع', 'الطول (م)', 'الحالة', 'الكمية'].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>
          {report.rows.map(row => <Fragment key={row.code}><tr>
            <td><bdi dir="ltr">{row.code}</bdi></td><td><strong><bdi>{row.name}</bdi></strong>
              <small>{row.type}{row.standard && <> · <bdi>{row.standard}</bdi></>}</small>
              {[row.first && 'أ: ' + row.first, row.second && 'ب: ' + row.second, row.signal]
                .filter(Boolean).map((detail, index) => <small key={index}><bdi>{detail}</bdi></small>)}
            </td><td>{row.location}</td><td>{row.lengthMeters === null ? '—' : n(row.lengthMeters)}</td>
            <td><span className={row.status}>{statusIcon[row.status]} {statusLabels[row.status]}</span></td><td>{n(row.quantity)}</td>
          </tr>{row.faultDescription && <tr className="report-fault-detail">
            <td colSpan={6}><strong>وصف العطل: </strong><bdi>{row.faultDescription}</bdi></td>
          </tr>}</Fragment>)}
          {!report.rows.length && <tr><td className="report-no-results" colSpan={6}>لا توجد مواد ضمن نطاق التقرير.</td></tr>}
        </tbody>
      </table>
    </div>
    {report.rowCount > report.rows.length && <p className="report-preview-caption">
      المعاينة تعرض أول {n(report.rows.length)} مواد؛ يشمل التصدير كل المواد المطابقة.
    </p>}
    <p className="report-paper-signature">اعتماد مسؤول قسم تقنية المعلومات <span /></p>
  </div>;
}

export function ReportsScreen() {
  const current = useInventoryUi(state => state.filters);
  const [scope, setScope] = useState<Scope>('all');
  const [saving, setSaving] = useState<ReportFormat | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [zoom, setZoom] = useState(100);
  const [includeFaultDescriptions, setIncludeFaultDescriptions] = useState(false);
  const form = scope === 'all' ? { ...defaultInventory, sort: 'code' as const, descending: false } : current;
  const { page: _page, pageSize: _pageSize, ...filters }: typeof defaultInventory = form;
  const request: ReportFilters = { ...filters, includeFaultDescriptions };
  const preview = useQuery({ queryKey: ['reports', request],
    queryFn: () => window.api.reports.previewInventory(request), retry: false });
  const result = preview.data;

  async function save(format: ReportFormat) {
    if (saving || !result) return;
    setSaving(format);
    setFeedback(null);
    try {
      const outcome = await window.api.reports.saveInventory({ format, filters: request });
      if (outcome.saved) setFeedback({ ok: true, message: 'تم حفظ التقرير (' + n(outcome.rowCount) + ' مادة).' });
    } catch (error) {
      const safe = error instanceof Error ? error.message.match(/(?:التقرير يتجاوز|امتداد اسم الملف|يوجد ملف قيد التصدير|تعذّر حفظ التقرير).+$/u)?.[0] : null;
      setFeedback({ ok: false, message: safe || 'تعذّر حفظ التقرير. أعد المحاولة.' });
    } finally { setSaving(null); }
  }

  return <>
    <header className="page-heading">
      <div><h1>التقارير وتصدير الجرد</h1><p>عاين تقرير الجرد واحفظه محلياً بصيغة PDF أو Excel.</p></div>
      <div className="form-actions">
        <button type="button" className="button secondary-button report-pdf-button" disabled={saving !== null || !result}
          onClick={() => void save('pdf')}><FileText size={17} aria-hidden />{saving === 'pdf' ? 'جارٍ حفظ PDF…' : 'تصدير PDF'}</button>
        <button type="button" className="button primary-button" disabled={saving !== null || !result}
          onClick={() => void save('xlsx')}><FileSpreadsheet size={17} aria-hidden />{saving === 'xlsx' ? 'جارٍ حفظ Excel…' : 'تصدير Excel'}</button>
      </div>
    </header>
    {feedback && <p className={feedback.ok ? 'report-save-success' : 'form-error'} role={feedback.ok ? 'status' : 'alert'}>{feedback.message}</p>}
    <div className="reports-grid">
      <div className="report-options">
        <section className="panel report-scope">
          <h2>إعدادات التصدير ونطاق التقرير</h2>
          <div className="report-radios" role="group" aria-label="نطاق التقرير">
            <label>
              <input type="radio" name="report-scope" checked={scope === 'all'} disabled={saving !== null}
                onChange={() => { setScope('all'); setFeedback(null); }} />
              <span><strong>الجرد الكامل</strong><small>جميع المواد غير المؤرشفة في كل المواقع</small></span>
            </label>
            <label>
              <input type="radio" name="report-scope" checked={scope === 'filtered'} disabled={saving !== null}
                onChange={() => { setScope('filtered'); setFeedback(null); }} />
              <span><strong>نتائج البحث الحالية</strong><small>الفلاتر المطبّقة في شاشة الجرد، دون التقيد بصفحة النتائج</small></span>
            </label>
          </div>
          <label className="report-fault-option">
            <input type="checkbox" checked={includeFaultDescriptions} disabled={saving !== null}
              onChange={event => { setIncludeFaultDescriptions(event.currentTarget.checked); setFeedback(null); }} />
            <span><strong>تضمين وصف الأعطال في التقرير</strong><small>عطّل هذا الخيار قبل مشاركة التقرير إذا كانت الأوصاف تتضمن تفاصيل داخلية.</small></span>
          </label>
          {result && <p className="report-scope-date"><CalendarDays size={16} aria-hidden /> تاريخ إعداد التقرير: {reportDate.format(new Date(result.generatedAt))}</p>}
        </section>
        {result && <StatusChart report={result} />}
      </div>
      <section className="panel report-preview" aria-label="معاينة التقرير" aria-busy={preview.isPending}>
        <div className="report-preview-bar">
          <h2>معاينة التقرير <bdi dir="ltr">(A4)</bdi></h2>
          <div role="group" aria-label="تكبير المعاينة">
            <button type="button" className="icon-button" disabled={zoom >= 140} aria-label="تكبير"
              onClick={() => setZoom(value => value + 10)}><Plus size={16} aria-hidden /></button>
            <bdi dir="ltr">{zoom}%</bdi>
            <button type="button" className="icon-button" disabled={zoom <= 80} aria-label="تصغير"
              onClick={() => setZoom(value => value - 10)}><Minus size={16} aria-hidden /></button>
          </div>
        </div>
        <div className="report-preview-canvas">
          {result && <ReportPaper report={result} scale={zoom} />}
          {preview.isPending && <p role="status">جارٍ إعداد المعاينة…</p>}
          {preview.isError && <p role="alert">{preview.error instanceof Error && preview.error.message.includes('٥٬٠٠٠') ?
            'التقرير يتجاوز ٥٬٠٠٠ مادة. حدّد فئة أو موقعاً وقسّم التصدير.' : 'تعذّرت معاينة التقرير.'}
            <button type="button" className="text-button" onClick={() => void preview.refetch()}>إعادة المحاولة</button>
          </p>}
        </div>
      </section>
    </div>
  </>;
}
