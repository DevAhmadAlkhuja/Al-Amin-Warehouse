import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, ScanLine, Trash2, Upload, X } from 'lucide-react';
import type { MediaChange } from '../../shared/item-workflows';
import { fromCamera, fromImageFile, messageOf, toDataUrl, useMedia } from './itemMedia';

export function PhotoEditor({ label, path, value, onChange, cutout = false, camera = false, onProcessingChange }: {
  label: string; path?: string | null; value: MediaChange; onChange: (value: MediaChange) => void;
  cutout?: boolean; camera?: boolean; onProcessingChange?: (processing: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestId = useRef(0);
  const mounted = useRef(true);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const diskPhoto = useMedia(path);
  const preview = value.kind === 'replace' ? value.dataUrl : value.kind === 'keep' ? diskPhoto : null;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestId.current++;
      streamRef.current?.getTracks().forEach(track => track.stop());
      onProcessingChange?.(false);
    };
  }, [onProcessingChange]);
  useEffect(() => {
    if (cameraOpen && videoRef.current && streamRef.current) videoRef.current.srcObject = streamRef.current;
  }, [cameraOpen]);

  function stopCamera() {
    requestId.current++;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    setCameraOpen(false);
    setCameraReady(false);
  }

  async function startCamera() {
    setError('');
    const request = ++requestId.current;
    setBusy('جارٍ فتح الكاميرا…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1280 } } });
      if (requestId.current !== request || !mounted.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      setCameraOpen(true);
    } catch {
      if (mounted.current) setError('تعذّر فتح الكاميرا. تحقّق من توفرها وإذن استخدامها في النظام.');
    } finally {
      if (mounted.current) setBusy('');
    }
  }

  async function updateImage(task: () => Promise<Blob | string>, label: string) {
    setBusy(label);
    onProcessingChange?.(true);
    setError('');
    try {
      const result = await task();
      const dataUrl = typeof result === 'string' ? result : await toDataUrl(result);
      if (mounted.current) onChange({ kind: 'replace', dataUrl });
    } catch (reason) {
      if (mounted.current) setError(messageOf(reason, 'تعذّر تجهيز الصورة.'));
    } finally {
      if (mounted.current) {
        setBusy('');
        onProcessingChange?.(false);
      }
    }
  }

  async function removeBackground() {
    if (!preview) return;
    await updateImage(() => window.api.media.cutout(preview), 'جارٍ فصل الخلفية محلياً…');
  }

  return <div className="photo-field">
    <strong>{label}</strong>
    <div className="photo-preview">
      {cameraOpen ? <video ref={videoRef} autoPlay muted playsInline onLoadedData={() => setCameraReady(true)} />
        : preview ? <img src={preview} alt={label} />
          : <span><ImagePlus size={27} aria-hidden /><small>اختر صورة واضحة</small></span>}
    </div>
    <input ref={inputRef} hidden type="file" accept="image/png,image/jpeg,image/webp" aria-label={label}
      onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void updateImage(() => fromImageFile(file), 'جارٍ تجهيز الصورة…');
      }} />
    <div className="photo-tools">
      {cameraOpen ? <>
        <button type="button" className="button secondary-button" disabled={!cameraReady || Boolean(busy)} onClick={() => {
          const video = videoRef.current;
          if (video) void updateImage(() => fromCamera(video), 'جارٍ حفظ اللقطة…').finally(stopCamera);
        }}><Camera size={15} aria-hidden /> التقاط الصورة</button>
        <button type="button" className="icon-button" title="إغلاق الكاميرا" aria-label="إغلاق الكاميرا" onClick={stopCamera}><X size={18} aria-hidden /></button>
      </> : <>
        <button type="button" className="button secondary-button" disabled={Boolean(busy)} onClick={() => inputRef.current?.click()}><Upload size={15} aria-hidden /> رفع صورة</button>
        {camera && <button type="button" className="button secondary-button" disabled={Boolean(busy)} onClick={() => void startCamera()}><Camera size={15} aria-hidden /> الكاميرا</button>}
        {cutout && preview && <button type="button" className="button secondary-button" disabled={Boolean(busy)} onClick={() => void removeBackground()}><ScanLine size={15} aria-hidden /> إزالة الخلفية</button>}
        {preview && <button type="button" className="icon-button" title="إزالة الصورة" aria-label="إزالة الصورة" disabled={Boolean(busy)}
          onClick={() => { onChange({ kind: 'remove' }); setError(''); }}><Trash2 size={17} aria-hidden /></button>}
      </>}
    </div>
    {busy && <small role="status">{busy}</small>}
    {error && <small className="form-error" role="alert">{error}</small>}
  </div>;
}
