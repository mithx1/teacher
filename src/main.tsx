import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { handleConfirmationRedirect } from './api/auth';
import { StoreProvider } from './data/store';
import './styles.css';

handleConfirmationRedirect();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </StrictMode>,
);
