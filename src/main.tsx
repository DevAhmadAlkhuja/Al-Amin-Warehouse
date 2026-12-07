import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppShell } from './components/AppShell';
import { useInventoryUi } from './inventoryUi';
import { OverviewDashboard } from './modules/overview/OverviewDashboard';
import { InventoryScreen } from './modules/inventory/InventoryScreen';
import { ItemFormRoute } from './modules/items/ItemForm';
import { ItemDetailsRoute } from './modules/items/ItemDetails';
import { useItemScanner } from './modules/items/useItemScanner';
import '@fontsource-variable/cairo';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 0, refetchOnWindowFocus: true } },
});

function App() {
  const view = useInventoryUi((state) => state.view);
  const id = useInventoryUi((state) => state.itemId);
  const openItem = useInventoryUi((state) => state.openItem);
  useItemScanner(openItem);
  const screen = view === 'overview' ? <OverviewDashboard />
    : view === 'inventory' ? <InventoryScreen />
      : view === 'details' && id ? <ItemDetailsRoute key={id} id={id} /> : <ItemFormRoute id={id} />;
  return <AppShell>{screen}</AppShell>;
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
