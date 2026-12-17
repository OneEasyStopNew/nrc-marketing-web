import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { isApiError } from '@/api/errors';
import { AppCrash } from '@/components/ErrorBoundary';
import { ThemeProvider } from '@/context/ThemeContext';
import { LanguageProvider } from '@/context/LanguageContext';
import { AstryxProvider } from '@/theme/AstryxProvider';
import { AuthProvider } from '@/auth/AuthProvider';
import { ToastProvider } from '@/components/ui/Toast';
import { installChunkReload, sessionStorageOrNull } from '@/lib/chunkReload';
import { rememberSimTools } from '@/lib/simTools';
import App from './App';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Retry only what the API says is temporary; never permission, validation or session errors.
      retry: (count, err) => isApiError(err) && err.retryable && count < 2,
    },
  },
});

function Root() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <LanguageProvider>
          <AstryxProvider>
            <ToastProvider>
              <AuthProvider>
                <App />
              </AuthProvider>
            </ToastProvider>
          </AstryxProvider>
        </LanguageProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

// A data router so pages can block navigation while edits are unsaved (useBlocker).
// App keeps its own <Routes> under this single catch-all route.
const router = createBrowserRouter([{ path: '*', element: <Root />, errorElement: <AppCrash /> }]);

installChunkReload(window, sessionStorageOrNull(), () => window.location.reload());
rememberSimTools(window.location.search, sessionStorageOrNull());

// useTransitions={false}: show the new page as soon as the address changes (React Router 6's
// behaviour). By default React Router 7 renders page changes as React transitions, which keeps
// the old page on screen, still editable, after the address moves; text typed there was lost.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} useTransitions={false} />
  </StrictMode>,
);
