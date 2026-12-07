import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppShell } from './components/AppShell';
import { useInventoryUi } from './inventoryUi';
import { OverviewDashboard } from './modules/overview/OverviewDashboard';
import { InventoryScreen } from './modules/inventory/InventoryScreen';
import '@fontsource-variable/cairo';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 0, refetchOnWindowFocus: true } },
});

function App() {
  const view = useInventoryUi((state) => state.view);
  return <AppShell>{view === 'overview' ? <OverviewDashboard /> : <InventoryScreen />}</AppShell>;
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
