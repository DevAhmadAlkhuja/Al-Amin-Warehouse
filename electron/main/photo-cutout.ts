import { BrowserWindow } from 'electron';
import { validatePhotoDataUrl } from './media';

export function makePhotoCutout(url: string) {
  let processing = false;

  return async (input: unknown): Promise<string> => {
    if (processing) throw new Error('إزالة الخلفية جارية لصورة أخرى.');
    const dataUrl = validatePhotoDataUrl(input);
    processing = true;
    let window: BrowserWindow | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // The inference library generates numeric code at runtime. Isolate that page
      // from the inventory window and its privileged preload bridge.
      window = new BrowserWindow({ show: false, webPreferences: {
        contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false,
      } });
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-navigate', event => event.preventDefault());
      const contents = window.webContents;
      const inference = async () => {
        await window!.loadURL(url);
        return contents.executeJavaScript(`window.processConnectorPhoto(${JSON.stringify(dataUrl)})`);
      };
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Local inference timed out')), 75_000);
      });
      return validatePhotoDataUrl(await Promise.race([inference(), deadline]));
    } catch (error) {
      console.warn('Local background removal failed', error);
      throw new Error('تعذّرت إزالة الخلفية محلياً. يمكنك الاحتفاظ بالصورة الأصلية وإعادة المحاولة.');
    } finally {
      clearTimeout(timer);
      if (window && !window.isDestroyed()) window.destroy();
      processing = false;
    }
  };
}
