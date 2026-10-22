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

// Prototype (/prototype) and design specs (/kit/specs) load only when visited:
// they are not part of the app's start-up code. /kit now opens the prototype.
const PrototypePage = lazy(() => import('./features/prototype/PrototypePage'));
const KitPage = lazy(() => import('./features/kit/KitPage'));
// Admin label mode: not linked from the app; the database decides who may write.
const LabelModePage = lazy(() => import('./features/labels/LabelModePage'));
const path = window.location.pathname.replace(/\/$/, '');
if (path === '/kit') window.history.replaceState(null, '', `/prototype${window.location.search}`);
const page =
  path === '/prototype' || path === '/kit' ? (
    <Suspense fallback={null}>
      <PrototypePage />
    </Suspense>
  ) : path === '/admin/label' ? (
    <Suspense fallback={null}>
      <LabelModePage />
    </Suspense>
  ) : path === '/kit/specs' ? (
    <Suspense fallback={null}>
      <KitPage />
    </Suspense>
  ) : (
    <App />
  );

createRoot(root).render(<StrictMode>{page}</StrictMode>);
