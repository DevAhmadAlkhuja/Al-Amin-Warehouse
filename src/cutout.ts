import { removeBackground } from '@imgly/background-removal';
import { localBlob, toDataUrl } from './components/itemMedia';

declare global {
  interface Window { processConnectorPhoto(dataUrl: string): Promise<string> }
}

window.processConnectorPhoto = async (dataUrl) => toDataUrl(await removeBackground(localBlob(dataUrl), {
  publicPath: 'inventory-ml://assets/',
  device: 'cpu',
  model: 'isnet_quint8',
  proxyToWorker: false,
  output: { format: 'image/webp', quality: .85 },
}));
