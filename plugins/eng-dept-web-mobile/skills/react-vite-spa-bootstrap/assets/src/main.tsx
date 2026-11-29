import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';

import { createAppRouter } from './app/router';
import { loadAppConfig } from './lib/config';
import { createServices, ServicesContext } from './lib/services';
import { reloadOnStaleChunk } from './lib/stale-chunk';
import './index.css';

async function start(container: HTMLElement): Promise<void> {
  reloadOnStaleChunk();
  const services = createServices(await loadAppConfig());
  createRoot(container).render(
    <StrictMode>
      <ServicesContext value={services}>
        <QueryClientProvider client={services.queryClient}>
          <RouterProvider router={createAppRouter(services)} />
        </QueryClientProvider>
      </ServicesContext>
    </StrictMode>,
  );
}

const container = document.getElementById('root') ?? document.body;
start(container).catch((error: unknown) => {
  console.error(error);
  container.setAttribute('role', 'alert');
  container.textContent = 'The application could not start. Please try again later.';
});
