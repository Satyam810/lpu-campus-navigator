import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/base.css';
import { i18n } from './i18n';
import { App } from './app/App';
import { installChunkRecovery } from './app/chunk-recovery';

installChunkRecovery();
document.documentElement.lang = i18n.language;

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

// Internal design kit review page, loaded only when visited (not part of the app's start-up code).
const KitPage = lazy(() => import('./features/kit/KitPage'));
const page =
  window.location.pathname === '/kit' ? (
    <Suspense fallback={null}>
      <KitPage />
    </Suspense>
  ) : (
    <App />
  );

createRoot(root).render(<StrictMode>{page}</StrictMode>);
