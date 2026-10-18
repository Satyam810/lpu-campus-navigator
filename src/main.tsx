import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/base.css';
import { i18n } from './i18n';
import { App } from './app/App';
import { installChunkRecovery } from './app/chunk-recovery';

installChunkRecovery();
document.documentElement.lang = i18n.language;

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
