import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import './styles/index.css';

const PRELOAD_RELOAD_KEY = 'jasvi.admin.preload_reload_at';
window.addEventListener('vite:preloadError', (event) => {
  try {
    const last = Number(window.sessionStorage.getItem(PRELOAD_RELOAD_KEY) ?? '0');
    const now = Date.now();
    if (now - last < 10_000) return;
    window.sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(now));
  } catch {
    // Proceed with one-time reload even if sessionStorage is unavailable
  }
  event.preventDefault();
  window.location.reload();
});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>
);
