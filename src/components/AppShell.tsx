import { accountStateKey, useLocalUser } from '../modules/accounts/AccountsScreen';
import { useEffect, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Box, UserRound, LogOut, ClipboardList, FileSpreadsheet, History, Database, ImagePlus, LayoutDashboard, PackagePlus, Search, ShieldCheck, Warehouse } from 'lucide-react';
import { canOpenWorkspace, roleNames, workspaceParent, workspaceRoutes, workspaceSections } from '../workspaceRoutes';
import { useInventoryUi } from '../inventoryUi';

export function AppShell({ children }: { children: ReactNode }) {
  const user = useLocalUser();
  const canWrite = canOpenWorkspace('add', user?.role);
  const openAccounts = useInventoryUi((state) => state.openAccounts);
  const view = useInventoryUi((state) => state.view);
  const text = useInventoryUi((state) => state.filters.text);
  const openAdd = useInventoryUi((state) => state.openAdd);
  const openOverview = useInventoryUi((state) => state.openOverview);
  const openInventory = useInventoryUi((state) => state.openInventory);
  const openRoom = useInventoryUi((state) => state.openRoom);
  const openReports = useInventoryUi((state) => state.openReports);
  const openLoans = useInventoryUi((state) => state.openLoans);
  const openAudit = useInventoryUi((state) => state.openAudit);
  const openBackups = useInventoryUi((state) => state.openBackups);
  const resetFilters = useInventoryUi((state) => state.resetFilters);
  const setFilters = useInventoryUi((state) => state.setFilters);
  const cache = useQueryClient();
  const branding = useQuery({ queryKey: ['branding'], queryFn: () => window.api.branding.read() });
  const status = useQuery({ queryKey: ['app','status'], queryFn: () => window.api.app.status() });
  const logout = useMutation({
    mutationFn: window.api.accounts.signOut,
    onSuccess: state => { cache.clear(); resetFilters(); openOverview(); cache.setQueryData(accountStateKey, state); },
  });
  const logo = useMutation({
    mutationFn: () => window.api.branding.pickLogo(),
    onSuccess: (value) => { if (value) cache.setQueryData(['branding'], value); },
  });

  const fontUrl = branding.data?.fontUrl;
  useEffect(() => {
    if (!fontUrl) return;
    let active = true;
    const font = new FontFace('Qomra Local', `url("${fontUrl}")`, { weight: '400' });
    void font.load().then(() => { if (active) document.fonts.add(font); }).catch(() => undefined);
    return () => { active = false; document.fonts.delete(font); };
  }, [fontUrl]);

  const destinations = {
    overview: { icon: LayoutDashboard, go: openOverview },
    inventory: { icon: Search, go: () => openInventory() },
    add: { icon: PackagePlus, go: openAdd },
    room: { icon: Box, go: () => openRoom() },
    reports: { icon: FileSpreadsheet, go: openReports },
    loans: { icon: ClipboardList, go: openLoans },
    audit: { icon: History, go: openAudit },
    backups: { icon: Archive, go: openBackups },
    accounts: { icon: UserRound, go: openAccounts },
  };
  const navKeys = Object.keys(destinations) as (keyof typeof destinations)[];

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    openInventory(view === 'inventory' ? undefined : { text });
  }

  return (
    <div className="app-shell">
      <a className="workspace-skip" href="#workspace-main">انتقل إلى المحتوى</a>
      <aside className="sidebar">
        <div className="brand">
          <button type="button" className="logo-slot" title="اختيار شعار الجرد" aria-label="اختيار شعار الجرد"
            disabled={!canWrite || logo.isPending} onClick={() => logo.mutate()}>
            {branding.data?.logoUrl
              ? <img src={branding.data.logoUrl} alt="الشعار المحلي" />
              : <Warehouse size={28} strokeWidth={1.4} aria-hidden />}
            <span className="logo-action"><ImagePlus size={12} aria-hidden /></span>
          </button>
          <div className="brand-copy">
            <strong>مستودع الأمين</strong>
            <span>قسم تقنية المعلومات</span>
          </div>
        </div>
        {logo.isError && <p className="brand-error" role="alert">
          {String(logo.error.message).replace(/^Error invoking remote method '[^']+': Error: /, '')}
        </p>}
        <nav className="primary-nav" aria-label="أقسام الجرد">
          {workspaceSections.map(section => {
            const pages = navKeys.filter(key => workspaceRoutes[key].section === section.id && canOpenWorkspace(key, user?.role));
            return <div key={section.id} className="nav-section" role="group" aria-labelledby={'nav-' + section.id}>
              <span className="nav-section-title" id={'nav-' + section.id}>{section.label}</span>
              {pages.map(key => {
                const { icon: Icon, go } = destinations[key];
                return <button key={key} type="button" aria-current={workspaceParent(view) === key ? 'page' : undefined}
                  onClick={go}><Icon size={18} aria-hidden /> {workspaceRoutes[key].label}</button>;
              })}
            </div>;
          })}
          <div className="nav-session">
            {user && <div className="nav-identity"><span className="nav-avatar" aria-hidden><UserRound size={17} /></span>
              <span><strong>{user.name}</strong><small>{roleNames[user.role]} · حساب محلي</small></span></div>}
            {logout.isError && <p className="brand-error" role="alert">تعذّر تسجيل الخروج. جرّب مرة تانية.</p>}
            <button type="button" onClick={() => logout.mutate()} disabled={logout.isPending}>
              <LogOut size={18} aria-hidden /> تسجيل الخروج
            </button>
          </div>
        </nav>
        <div className="sidebar-footer">
          <ShieldCheck size={17} aria-hidden />
          <span>جرد محلي دون اتصال</span>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb"><span>مستودع الأمين</span><span aria-hidden>/</span>
            <strong>{workspaceRoutes[view].label}</strong>
          </div>
          <form onSubmit={search} className="global-search" role="search">
            <button type="submit" className="icon-button" aria-label="البحث في الجرد"><Search size={18} aria-hidden /></button>
            <input maxLength={256} type="search" value={text} placeholder="ابحث عن مادة أو موصل أو رمز…"
              aria-label="بحث الجرد" onChange={(event) => setFilters({ text: event.currentTarget.value })} />
          </form>
        </header>
        <main className="workspace-content" id="workspace-main" tabIndex={-1}>
          {children}
          <footer className="workspace-footer" role="status">
            <Database size={14} aria-hidden />
            {status.isSuccess ? 'قاعدة البيانات المحلية جاهزة' :
              status.isError ? 'تعذّر قراءة قاعدة البيانات المحلية' : 'جارٍ فتح قاعدة البيانات المحلية…'}
          </footer>
        </main>
      </div>
    </div>
  );
}
