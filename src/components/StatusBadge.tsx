import { CircleCheck, CircleX, Wrench } from 'lucide-react';
import type { ItemStatus } from '../../shared/inventory';
import { statusLabels } from '../inventoryLabels';

const statusIcons = { working: CircleCheck, needs_check: Wrench, faulty: CircleX };

export function StatusBadge({ status }: { status: ItemStatus }) {
  const Icon = statusIcons[status];
  return <span className={`status-pill status-${status}`}><Icon size={13} aria-hidden />{statusLabels[status]}</span>;
}
