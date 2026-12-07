import type { ConnectorSearchHit } from '../../../shared/ipc';

export type ConnectorShape = 'hdmi' | 'usb-c' | 'rectangular' | 'round' | 'network' | 'dsub' | 'power';

const shapes: Partial<Record<string, ConnectorShape>> = {
  conn_hdmi: 'hdmi', conn_mini_hdmi: 'hdmi', conn_micro_hdmi: 'hdmi',
  conn_usbc: 'usb-c', conn_micro_usb: 'usb-c', conn_mini_usb: 'usb-c', conn_lightning: 'usb-c',
  conn_rj45: 'network', conn_rj11: 'network', conn_console: 'network',
  conn_vga: 'dsub', conn_dvi: 'dsub', conn_rs232: 'dsub', conn_db25: 'dsub',
  conn_aux35: 'round', conn_jack635: 'round', conn_xlr: 'round', conn_rca: 'round',
  conn_bnc: 'round', conn_bnc_dc: 'round', conn_ftype: 'round', conn_sma: 'round',
  conn_ntype: 'round', conn_uhf: 'round', conn_dc_barrel: 'round', conn_ps2: 'round',
};

export function connectorShape(connector?: ConnectorSearchHit): ConnectorShape {
  if (!connector) return 'rectangular';
  const defined = shapes[connector.id];
  if (defined) return defined;
  return connector.category === 'power' ? 'power' : 'rectangular';
}

export const connectorCategoryLabels: Record<ConnectorSearchHit['category'], string> = {
  video: 'الفيديو والشاشات', usb_data: 'USB والبيانات', audio_stage: 'الصوت والمسرح',
  network_fiber: 'الشبكات والألياف', rf_cctv: 'المراقبة والاتصالات', power: 'الطاقة',
  legacy_internal: 'قديمة وداخلية', other: 'أخرى',
};
