export const roles = ['admin', 'technician', 'viewer'] as const;
export type Role = typeof roles[number];
export type LocalUser = { id: string; name: string; username: string; role: Role; active: boolean };
export type Credentials = { username: string; password: string };
export type AccountDraft = Credentials & { name: string; role: Role };
export type AccountState = { firstRun: boolean; user: LocalUser | null };
export const accountChannels = {
  state: 'accounts:state', setup: 'accounts:setup', signIn: 'accounts:sign-in', signOut: 'accounts:sign-out',
  list: 'accounts:list', create: 'accounts:create', active: 'accounts:active',
  password: 'accounts:password', archive: 'accounts:archive', archives: 'accounts:archives',
} as const;
export interface AccountsApi {
  state(): Promise<AccountState>;
  setup(request: Omit<AccountDraft, 'role'>): Promise<AccountState>;
  signIn(request: Credentials): Promise<AccountState>;
  signOut(): Promise<AccountState>;
  list(): Promise<LocalUser[]>;
  create(request: AccountDraft): Promise<LocalUser>;
  setActive(id: string, active: boolean): Promise<LocalUser>;
  setPassword(request: { current: string; password: string }): Promise<void>;
  listArchived(offset: number): Promise<{ id: string; name: string; code: string }[]>;
  archive(id: string, action: 'archive' | 'restore' | 'delete'): Promise<boolean>;
}
