import type { ReportPreview } from '../../shared/reports';
import type { Branding } from '../../shared/inventory';
import { itemStatuses } from '../../shared/inventory';
import { numberFormat, statusLabels } from '../../src/inventoryLabels';

const format = numberFormat.format;
const absoluteFont = /^data:(?:font\/woff2|application\/font-woff2);base64,[A-Za-z0-9+/=]+$/;
const png = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const detail = (text: string) => text ? '<small><bdi>' + escapeHtml(text) + '</bdi></small>' : '';
const statusIcons = { working: '✓', needs_check: '!', faulty: '×' };
const reportDate = new Intl.DateTimeFormat('ar-SY', { dateStyle: 'medium', timeStyle: 'short' });

export function renderReportDocument(report: ReportPreview, branding: Branding, cairoFont: string): string {
  const font = branding.fontUrl && absoluteFont.test(branding.fontUrl)
    ? branding.fontUrl : absoluteFont.test(cairoFont) ? cairoFont : null;
  const logo = branding.logoUrl && png.test(branding.logoUrl)
    ? `<img alt="شعار المديرية" src="${branding.logoUrl}">` : '<span>جرد تقنية المعلومات</span>';
  const content = report.rows.map(row => `<tr>
    <td><bdi dir="ltr">${escapeHtml(row.code)}</bdi></td>
    <td><strong><bdi>${escapeHtml(row.name)}</bdi></strong>${detail(row.type + (row.standard ? ' · ' + row.standard : ''))}${detail(row.first && 'أ: ' + row.first)}${detail(row.second && 'ب: ' + row.second)}${detail(row.signal)}</td>
    <td><bdi>${escapeHtml(row.location)}</bdi></td>
    <td>${row.lengthMeters === null ? '—' : format(row.lengthMeters)}</td>
    <td><span class="badge ${row.status}">${statusIcons[row.status]} ${statusLabels[row.status]}</span></td>
    <td>${format(row.quantity)}</td>
  </tr>${row.faultDescription ? `<tr class="fault-detail"><td colspan="6"><strong>وصف العطل (<bdi dir="ltr">${escapeHtml(row.code)}</bdi>): </strong><bdi>${escapeHtml(row.faultDescription)}</bdi></td></tr>` : ''}`).join('');
  return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:">
  <title>تقرير جرد قسم تقنية المعلومات</title><style>
    ${font ? `@font-face{font-family:ReportArabic;src:url("${font}") format("woff2");font-weight:100 1000}` : ''}
    @page{size:A4;margin:13mm}
    *{box-sizing:border-box}
    body{margin:0;color:#122b28;background:#fff;font:10pt ReportArabic,Qomra,Cairo,sans-serif;line-height:1.55}
    header{display:flex;align-items:center;justify-content:space-between;gap:12mm;padding-bottom:4mm;border-bottom:1px solid #d5deda}
    header img{width:17mm;height:17mm;object-fit:contain}
    header span{padding:3mm;border:1px solid #d0a33c;border-radius:2mm}
    header strong,small{display:block}
    h1{font-size:19pt;margin:5mm 0 0;text-align:center}
    p.date{margin:0 0 4mm;text-align:center;font-size:9pt;color:#495760}
    p.filters{margin:0 0 3mm;color:#334b44;overflow-wrap:anywhere;line-height:1.4}
    .totals{display:flex;flex-wrap:wrap;gap:2mm;margin:0 0 4mm}
    .totals span{padding:1mm 2mm;border-radius:1mm;background:#f4f6f5}
    .working{background:#e2f5ef;color:#075b4a}.needs_check{background:#fff1d2;color:#774000}
    .faulty{background:#fce5e6;color:#982333}
    .badge{display:inline-block;padding:.2mm 1mm;border-radius:1mm;white-space:nowrap;font-size:8pt}
    table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:9pt}
    thead{display:table-header-group}
    th{background:#0b7567;color:#fff;text-align:start;padding:2mm;line-height:1.25}
    td{padding:1.7mm 2mm;border-bottom:1px solid #e4e9e7;vertical-align:top;overflow-wrap:anywhere}
    tbody tr:nth-child(even){background:#f7faf8}
    tr{break-inside:avoid}
    small{font-size:8pt;color:#495760}
    .fault-detail td{background:#fff9e9;font-size:8pt;color:#583b24;padding-inline-start:4mm}
    .empty{text-align:center;padding:5mm;color:#495760}
    footer{margin-top:5mm;font-weight:700;break-inside:avoid}
    footer span{display:inline-block;width:42mm;border-bottom:1px solid #9cacaa;margin-inline-start:2mm}
  </style></head><body>
  <header>${logo}<div><strong>الجمهورية العربية السورية</strong><strong>مديرية الأنشطة الرياضية والثقافية</strong><div>قسم تقنية المعلومات</div></div></header>
  <main><h1>تقرير جرد قسم تقنية المعلومات</h1>
    <p class="date">وقت إعداد التقرير: ${escapeHtml(reportDate.format(new Date(report.generatedAt)))}</p>
    <p class="filters">${escapeHtml(report.filterDescriptions.length ? report.filterDescriptions.join(' · ') : 'النطاق: الجرد الكامل')}</p>
    <div class="totals"><span>المواد: <b>${format(report.rowCount)}</b></span><span>إجمالي القطع: <b>${format(report.totalQuantity)}</b></span>
    ${itemStatuses.map(status => `<span class="${status}">${statusLabels[status]}: <b>${format(report.byStatus[status])}</b></span>`).join('')}</div>
    ${report.includesFaultDescriptions ? '<p class="filters">يتضمن التقرير أوصاف الأعطال المسجّلة.</p>' : ''}
    <table><colgroup><col style="width:15%"><col style="width:29%"><col style="width:24%"><col style="width:10%"><col style="width:14%"><col style="width:8%"></colgroup>
    <thead><tr><th>رمز الجرد</th><th>المادة والموصلات</th><th>الموقع</th><th>الطول (م)</th><th>الحالة</th><th>الكمية</th></tr></thead>
    <tbody>${content || '<tr><td class="empty" colspan="6">لا توجد مواد ضمن نطاق التقرير.</td></tr>'}</tbody></table>
  </main><footer>اعتماد مسؤول قسم تقنية المعلومات <span></span></footer></body></html>`;
}
