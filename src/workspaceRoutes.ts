import type { LocalUser } from '../shared/accounts';
import type { View } from './inventoryUi';

type Access = 'read' | 'write' | 'admin';
export const workspaceRoutes = {
  overview: { label: 'النظرة العامة', section: 'daily', access: 'read' },
  inventory: { label: 'الجرد والبحث', section: 'daily', access: 'read' },
  add: { label: 'إضافة مادة', section: 'daily', access: 'write' },
  room: { label: 'خريطة الغرفة', section: 'daily', access: 'read' },
  loans: { label: 'العهد والإعارات', section: 'operations', access: 'write' },
  reports: { label: 'التقارير', section: 'operations', access: 'read' },
  audit: { label: 'سجل العمليات', section: 'management', access: 'write' },
  backups: { label: 'النسخ الاحتياطي', section: 'management', access: 'admin' },
  accounts: { label: 'الحساب والإدارة', section: 'management', access: 'read' },
  edit: { label: 'تعديل المادة', parent: 'add', access: 'write' },
  details: { label: 'تفاصيل المادة', parent: 'inventory', access: 'read' },
} as const satisfies Record<View, { label: string; section?: Section; parent?: View; access: Access }>;

type Section = 'daily' | 'operations' | 'management';
export const workspaceSections: { id: Section; label: string }[] = [
  { id: 'daily', label: 'المستودع' },
  { id: 'operations', label: 'المتابعة والتقارير' },
  { id: 'management', label: 'إدارة النظام' },
];

export const roleNames: Record<LocalUser['role'], string> = { admin: 'مدير', technician: 'فني', viewer: 'مشاهد' };

export function canOpenWorkspace(view: View, role: LocalUser['role'] | undefined): boolean {
  if (!role) return false;
  const { access } = workspaceRoutes[view];
  return access === 'read' || role === 'admin' || (access === 'write' && role === 'technician');
}

export function workspaceParent(view: View) {
  const definition = workspaceRoutes[view];
  return 'parent' in definition ? definition.parent : view;
}
