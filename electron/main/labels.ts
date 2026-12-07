import QRCode from 'qrcode';
import { itemQrText, type ItemDetails, type LabelFormat } from '../../shared/item-workflows';

export function renderLabelSvg(item: Pick<ItemDetails, 'id'>): Promise<string> {
  return QRCode.toString(itemQrText(item.id), { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export async function renderLabelDocument(
  item: Pick<ItemDetails, 'id' | 'name' | 'inventoryCode'>,
  format: LabelFormat, copies: number, fontUrl: string | null, codePayload = itemQrText(item.id),
): Promise<string> {
  const svg = await QRCode.toString(codePayload, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
  const a4 = format === 'a4';
  const face = fontUrl ? `@font-face{font-family:LabelArabic;src:url("${fontUrl}")}` : '';
  const label = `<article class="label"><div class="qr">${svg}</div><div class="words">
    <strong>${escapeHtml(item.name)}</strong><bdi>${escapeHtml(item.inventoryCode)}</bdi>
  </div></article>`;
  return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
  <style>${face}
    @page{size:${a4 ? 'A4; margin:9mm' : '52mm 31mm; margin:0'}}
    *{box-sizing:border-box}body{margin:0;color:#101d19;font-family:LabelArabic,Qomra,Cairo,sans-serif}
    main{display:${a4 ? 'grid' : 'block'};grid-template-columns:repeat(3,1fr);gap:3mm}
    .label{display:flex;align-items:center;gap:2mm;width:${a4 ? '100%' : '52mm'};
      height:${a4 ? '29mm' : '31mm'};padding:2mm;border:${a4 ? '.25mm solid #89958e' : '0'};
      page-break-inside:avoid;break-inside:avoid}
    ${a4 ? '' : '.label:not(:last-child){break-after:page}'}
    .qr{width:21mm;flex:none}.qr svg{display:block;width:100%;height:auto}.words{min-width:0;font-size:8.5pt;overflow-wrap:anywhere}
    .words strong,.words bdi{display:block}.words bdi{margin-top:1mm;font-size:8pt}
  </style></head><body><main>${label.repeat(copies)}</main></body></html>`;
}
