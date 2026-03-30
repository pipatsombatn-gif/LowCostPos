import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

/** บังคับชื่อแท็บ — กันแคช HTML เก่า (เช่น Docker image หรือ service worker) ยังเป็น title เดิม */
document.title = 'Low Cost POS';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
