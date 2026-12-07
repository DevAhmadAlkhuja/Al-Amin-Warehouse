import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Modal({ title, children, onClose, className = '' }: {
  title: string; children: ReactNode; onClose: () => void; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (node && !node.open) node.showModal();
  }, []);
  return <dialog ref={ref} className={`connector-dialog ${className}`} aria-label={title}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.currentTarget === event.target) onClose(); }}>
    <div className="dialog-content">
      <div className="panel-heading"><h2>{title}</h2>
        <button className="icon-button" type="button" aria-label="إغلاق" onClick={onClose}><X size={20} aria-hidden /></button>
      </div>
      {children}
    </div>
  </dialog>;
}
