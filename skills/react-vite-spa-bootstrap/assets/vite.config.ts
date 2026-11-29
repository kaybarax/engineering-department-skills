import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  // Only for the local servers. Nothing that differs between environments belongs in VITE_*: it ends up in the bundle.
  const env = loadEnv(mode, '.', ['PORT', 'HOST']);
  const local = { port: Number(env['PORT'] || 5173), host: env['HOST'] || '127.0.0.1', strictPort: true };
  return { plugins: [react()], server: local, preview: local };
});
