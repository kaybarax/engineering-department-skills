import react from '@vitejs/plugin-react';
import { type Connect, defineConfig, loadEnv, type Plugin } from 'vite';

// The local servers answer unknown paths with the page and 200. A health check must not take that for an answer.
const noHealth = ({ middlewares }: { middlewares: Connect.Server }): void => {
  middlewares.use('/health', (_request, response) => {
    response.statusCode = 404;
    response.end('The health paths are served by the container: scripts/e2e-server.sh');
  });
};
const health: Plugin = { name: 'no-health-paths', configureServer: noHealth, configurePreviewServer: noHealth };

export default defineConfig(({ mode }) => {
  // Only for the local servers. Nothing that differs between environments belongs in VITE_*: it ends up in the bundle.
  const env = loadEnv(mode, '.', ['PORT', 'HOST']);
  const local = { port: Number(env['PORT'] || 5173), host: env['HOST'] || '127.0.0.1', strictPort: true };
  return { plugins: [react(), health], server: local, preview: local };
});
