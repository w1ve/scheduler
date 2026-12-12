import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The client is served from the site root by the Worker's static assets
// binding; club schedulers live under /<CLUBCALL>/ and share the same bundle.
export default defineConfig({
  root: 'client',
  base: '/',
  plugins: [react()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    sourcemap: false,
  },
});
