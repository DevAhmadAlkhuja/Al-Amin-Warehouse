import { useEffect, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Database, ImagePlus, LayoutDashboard, PackagePlus, Search, ShieldCheck, Warehouse } from 'lucide-react';
import { useInventoryUi } from '../inventoryUi';

export function AppShell({ children }: { children: ReactNode }) {
  const view = useInventoryUi((state) => state.view);
  const text = useInventoryUi((state) => state.filters.text);
  const openAdd = useInventoryUi((state) => state.openAdd);
  const openOverview = useInventoryUi((state) => state.openOverview);
  const openInventory = useInventoryUi((state) => state.openInventory);
  const setFilters = useInventoryUi((state) => state.setFilters);
  const cache = useQueryClient();
  const branding = useQuery({ queryKey: ['branding'], queryFn: () => window.api.branding.read() });
  const status = useQuery({ queryKey: ['app','status'], queryFn: () => window.api.app.status() });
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

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    openInventory(view === 'inventory' ? undefined : { text });
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <button type="button" className="logo-slot" title="اختيار شعار الجرد" aria-label="اختيار شعار الجرد"
            disabled={logo.isPending} onClick={() => logo.mutate()}>
            {branding.data?.logoUrl
              ? <img src={branding.data.logoUrl} alt="الشعار المحلي" />
              : <Warehouse size={28} strokeWidth={1.4} aria-hidden />}
            <span className="logo-action"><ImagePlus size={12} aria-hidden /></span>
          </button>
          <div className="brand-copy">
            <strong>جرد تقنية<br />المعلومات</strong>
            <span>قسم تقنية المعلومات</span>
          </div>
        </div>
        {logo.isError && <p className="brand-error" role="alert">
          {String(logo.error.message).replace(/^Error invoking remote method '[^']+': Error: /, '')}
        </p>}
        <nav className="primary-nav" aria-label="أقسام الجرد">
          <button type="button" aria-current={view === 'overview' ? 'page' : undefined} onClick={openOverview}>
            <LayoutDashboard size={19} aria-hidden /> النظرة العامة
          </button>
          <button type="button" aria-current={view === 'inventory' || view === 'details' ? 'page' : undefined} onClick={() => openInventory()}>
            <Search size={19} aria-hidden /> الجرد والبحث
          </button>
          <button type="button" aria-current={view === 'add' || view === 'edit' ? 'page' : undefined} onClick={openAdd}>
            <PackagePlus size={19} aria-hidden /> إضافة مادة
          </button>
        </nav>
        <div className="sidebar-footer">
          <ShieldCheck size={17} aria-hidden />
          <span>جرد محلي دون اتصال</span>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb"><span>جرد تقنية المعلومات</span><span aria-hidden>/</span>
            <strong>{{ overview: 'النظرة العامة', inventory: 'الجرد والبحث', add: 'إضافة مادة', edit: 'تعديل المادة', details: 'تفاصيل المادة' }[view]}</strong>
          </div>
          <form onSubmit={search} className="global-search" role="search">
            <button type="submit" className="icon-button" aria-label="البحث في الجرد"><Search size={18} aria-hidden /></button>
            <input maxLength={256} type="search" value={text} placeholder="ابحث عن مادة أو موصل أو رمز…"
              aria-label="بحث الجرد" onChange={(event) => setFilters({ text: event.currentTarget.value })} />
          </form>
        </header>
        <main className="workspace-content" id="workspace-main">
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
