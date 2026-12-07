import { useQuery } from '@tanstack/react-query';

export function useMedia(path: string | null | undefined) {
  return useQuery({
    queryKey: ['media', path], enabled: Boolean(path), staleTime: Infinity,
    queryFn: () => path ? window.api.media.read(path) : Promise.resolve(null),
  }).data;
}

export function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : fallback;
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) =>
    blob ? resolve(blob) : reject(new Error('تعذّر ترميز الصورة.')), 'image/webp', .82));
}

async function draw(source: CanvasImageSource, width: number, height: number): Promise<Blob> {
  if (!width || !height || width * height > 36_000_000) throw new Error('أبعاد الصورة كبيرة جداً.');
  const scale = Math.min(1, 1280 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('تعذّر تجهيز الصورة.');
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvasBlob(canvas);
}

export async function fromImageFile(blob: Blob): Promise<Blob> {
  if (blob.size > 12 * 1024 * 1024) throw new Error('اختر صورة بحجم ١٢ ميغابايت أو أقل.');
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(blob.type)) throw new Error('اختر صورة PNG أو JPEG أو WebP.');
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(blob);
  } catch {
    throw new Error('تعذّر فتح الصورة المختارة.');
  }
  try {
    return await draw(image, image.width, image.height);
  } finally {
    image.close();
  }
}

export function fromCamera(video: HTMLVideoElement): Promise<Blob> {
  return draw(video, video.videoWidth, video.videoHeight);
}

export function toDataUrl(blob: Blob): Promise<string> {
  if (blob.type !== 'image/webp' || blob.size > 1_100_000) throw new Error('تعذّر حفظ الصورة بعد تجهيزها.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('تعذّرت قراءة الصورة.'));
    reader.readAsDataURL(blob);
  });
}

export function localBlob(url: string): Blob {
  const [, encoded] = url.split(',', 2);
  return new Blob([Uint8Array.from(atob(encoded), character => character.charCodeAt(0))], { type: 'image/webp' });
}
