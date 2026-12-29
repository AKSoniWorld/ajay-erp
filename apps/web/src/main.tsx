import '@fontsource-variable/noto-sans';
import '@fontsource/playfair-display/500.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app/App';
import { phone } from './lib/phone';
import './index.css';

if (phone) phone.ready();          // inside the Android app the pages always come from the server, so app and ERP fit together
else registerSW({ immediate: true });   // the service worker keeps the app itself available with no internet and updates it quietly

// networkMode "offlineFirst": cached data is shown immediately and requests fail quietly when there is no connection.
// Saving with no connection fails at once and says so: by default it would wait, and then be sent later without anybody pressing a button.
const client = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000, networkMode: 'offlineFirst', refetchOnWindowFocus: false },
  mutations: { networkMode: 'always' } } });

createRoot(document.getElementById('root')!).render(
  <React.StrictMode><QueryClientProvider client={client}><App /></QueryClientProvider></React.StrictMode>,
);
