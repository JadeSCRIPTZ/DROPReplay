import '@fontsource-variable/inter';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './styles/index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { engine } from './state/engine';
import { useApp } from './state/store';

// Opt-in hook for automated browser checks (?e2e). Not used by the app itself.
if (new URLSearchParams(location.search).has('e2e')) (window as unknown as Record<string, unknown>).__drop = { engine, useApp };

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
