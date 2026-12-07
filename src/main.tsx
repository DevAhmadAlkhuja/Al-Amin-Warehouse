import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import './styles.css';

const queryClient = new QueryClient();
const formatter = new Intl.NumberFormat('ar-SY');

function App() {
  const status = useQuery({
    queryKey: ['app', 'status'],
    queryFn: () => window.api.app.status(),
    retry: false,
  });

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl items-center px-6 py-12">
      <section aria-labelledby="app-title" className="w-full overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
        <header className="border-b-2 border-[#D4AF37] bg-[#002623] px-8 py-7 text-white">
          <h1 id="app-title" className="text-3xl font-bold">جرد تقنية المعلومات</h1>
          <p className="mt-2 text-sm text-stone-200">مديرية الأنشطة الرياضية والثقافية</p>
        </header>
        <div className="px-8 py-7">
          <div role="status" className="font-semibold">
            {status.isPending && 'جارٍ فتح قاعدة البيانات المحلية…'}
            {status.isError && 'تعذّر قراءة حالة قاعدة البيانات المحلية.'}
            {status.isSuccess && '✓ قاعدة البيانات المحلية جاهزة'}
          </div>
          {status.isSuccess && (
            <dl className="mt-6 grid grid-cols-3 gap-3">
              {([
                ['المواد', status.data.counts.items],
                ['أنواع الموصلات', status.data.counts.connectors],
                ['المواقع', status.data.counts.locations],
              ] as const).map(([label, count]) => (
                <div key={label} className="rounded-lg border border-stone-200 bg-[#FAF8F5] p-4">
                  <dt className="text-sm text-[#495760]">{label}</dt>
                  <dd className="mt-1 text-2xl font-bold">{formatter.format(count)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </section>
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Could not mount the inventory application.');

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
