import { createContext, useContext, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { roles, type AccountDraft, type AccountState, type LocalUser } from '../../../shared/accounts';
import './accounts.css';

const UserContext = createContext<LocalUser | null>(null);
export const useLocalUser = () => useContext(UserContext);
const labels = { admin: 'مدير', technician: 'فني', viewer: 'مشاهد' };
export const accountStateKey = ['local-account-state'];
const readable = (e: Error) => e.message.replace(/^Error invoking remote method '[^']+': Error: /, '');

export function AccountsGate({ children }: { children: ReactNode }) {
  const cache = useQueryClient();
  const state = useQuery({ queryKey: accountStateKey, queryFn: () => window.api.accounts.state() });
  const auth = useMutation({
    mutationFn: async (draft: Omit<AccountDraft, 'role'>) => state.data?.firstRun
      ? window.api.accounts.setup(draft) : window.api.accounts.signIn(draft),
    onSuccess: (value: AccountState) => { auth.reset(); cache.setQueryData(accountStateKey, value); },
  });
  const setup = state.data?.firstRun;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    auth.mutate({
      name: String(form.get('name') ?? ''),
      username: String(form.get('username') ?? ''),
      password: String(form.get('password') ?? ''),
    });
  }
  if (state.data?.user) return <UserContext.Provider value={state.data.user}>{children}</UserContext.Provider>;
  return <main className="account-gate">
    <section className="account-card">
      <small>مستودع الأمين</small>
      <h1>{setup ? 'إنشاء حساب المدير' : 'تسجيل الدخول إلى المستودع'}</h1>
      {state.isPending ? <p role="status">جارٍ فتح المستودع المحلي…</p>
        : state.isError ? <><p role="alert">تعذّر فتح النظام المحلي.</p>
          <button type="button" className="secondary-button" onClick={() => void state.refetch()}>إعادة المحاولة</button></>
        : <form onSubmit={submit} key={String(setup)}>
          {setup && <><p>الإعداد لمرة واحدة. احتفظ بكلمة المرور في مكان آمن؛ لا توجد استعادة عبر الإنترنت.</p>
            <label>الاسم الكامل<input name="name" required maxLength={96} autoComplete="name" /></label></>}
          <label>اسم المستخدم<input name="username" required maxLength={48} autoComplete="username" /></label>
          <label>كلمة المرور<input name="password" type="password" required minLength={setup ? 12 : 1}
            maxLength={128} autoComplete={setup ? 'new-password' : 'current-password'} /></label>
          {auth.isError && <p role="alert">{readable(auth.error)}</p>}
          <button type="submit" className="primary-button" disabled={auth.isPending}>
            {setup ? 'إنشاء المدير' : 'تسجيل الدخول'}
          </button>
        </form>}
    </section>
  </main>;
}

export function AccountsScreen() {
  const user = useLocalUser();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['accounts'], queryFn: () => window.api.accounts.list(), enabled: user?.role === 'admin' });
  const [offset, setOffset] = useState(0);
  const archives = useQuery({ queryKey: ['archived', offset], queryFn: () => window.api.accounts.listArchived(offset),
    enabled: user?.role !== 'viewer' });
  const create = useMutation({
    mutationFn: window.api.accounts.create,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['accounts'] }),
  });
  const change = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => window.api.accounts.setActive(id, active),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['accounts'] }),
  });
  const archive = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'restore' | 'delete' }) => window.api.accounts.archive(id, action),
    onSuccess: () => void qc.invalidateQueries(),
  });
  const password = useMutation({ mutationFn: window.api.accounts.setPassword });
  return <div className="account-settings">
    <header className="page-heading"><h1>الحساب والإدارة</h1><p>{user?.name} · {user && labels[user.role]}</p></header>
    <section className="account-card">
      <h2>تغيير كلمة مروري</h2>
      <form onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const values = new FormData(form);
        password.mutate({ current: String(values.get('old')), password: String(values.get('new')) },
          { onSuccess: () => form.reset() });
      }}>
        <label>كلمة المرور الحالية<input name="old" type="password" autoComplete="current-password" required maxLength={128} /></label>
        <label>كلمة المرور الجديدة<input name="new" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label>
        {password.isError && <p role="alert">{readable(password.error)}</p>}
        {password.isSuccess && <p role="status">تم تغيير كلمة المرور.</p>}
        <button type="submit" className="primary-button" disabled={password.isPending}>تغيير كلمة المرور</button>
      </form>
    </section>
    {user?.role === 'admin' && <section className="account-card">
      <h2>حسابات المستودع</h2>
      <form onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        create.mutate({ name: String(data.get('name')), username: String(data.get('login')),
          password: String(data.get('secret')), role: (roles.find(role => role === data.get('role')) ?? 'viewer') },
          { onSuccess: () => form.reset() });
      }}>
        <label>الاسم الكامل<input name="name" required maxLength={96} /></label>
        <label>اسم المستخدم<input name="login" required maxLength={48} autoComplete="off" /></label>
        <label>كلمة المرور الأولية<input name="secret" type="password" required autoComplete="new-password" minLength={12} maxLength={128} /></label>
        <label>الدور<select name="role" defaultValue="viewer">{roles.map(role => <option key={role} value={role}>{labels[role]}</option>)}</select></label>
        <button type="submit" className="primary-button" disabled={create.isPending}>إضافة حساب</button>
      </form>
      {create.isError && <p role="alert">{readable(create.error)}</p>}
      {change.isError && <p role="alert">{readable(change.error)}</p>}
      <ul className="account-list">{list.data?.map(account => <li key={account.id}>
        <span>{account.name} · <bdi>{account.username}</bdi> · {labels[account.role]}</span>
        {account.id !== user.id && <button className="secondary-button" type="button" disabled={change.isPending}
          onClick={() => change.mutate({ id: account.id, active: !account.active })}>{account.active ? 'تعطيل' : 'تفعيل'}</button>}
      </li>)}</ul>
    </section>}
    {user && user.role !== 'viewer' && <section className="account-card">
      <h2>المواد المؤرشفة</h2>
      {archive.isError && <p role="alert">{readable(archive.error)}</p>}
      {archives.data?.length === 0 && <p>ما في مواد مؤرشفة في هذه الصفحة.</p>}
      <ul className="account-list">{archives.data?.map(item => <li key={item.id}>
        <span>{item.name} · <bdi>{item.code}</bdi></span>
        <button className="secondary-button" type="button" disabled={archive.isPending}
          onClick={() => archive.mutate({ id: item.id, action: 'restore' })}>استعادة</button>
        {user.role === 'admin' && <button className="secondary-button" type="button" disabled={archive.isPending}
          onClick={() => archive.mutate({ id: item.id, action: 'delete' })}>حذف نهائي</button>}
      </li>)}</ul>
      {offset > 0 && <button type="button" onClick={() => setOffset(offset - 50)}>السابق</button>}
      {archives.data?.length === 50 && <button type="button" onClick={() => setOffset(offset + 50)}>التالي</button>}
    </section>}
  </div>;
}
