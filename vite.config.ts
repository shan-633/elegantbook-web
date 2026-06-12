import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  // Relative base for production so the bundle works at a domain root OR under
  // any sub-path (e.g. example.com/myapp/). Dev server stays at '/'.
  base: command === 'build' ? './' : '/',
  plugins: [react()],
  server: {
    port: 5173,
    open: false,
  },
  worker: {
    format: 'es',
  },
}));
