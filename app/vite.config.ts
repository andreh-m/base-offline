import { defineConfig } from 'vite';

// Configuração recomendada pelo PowerSync Web SDK (usado no navegador e como base no Capacitor)
export default defineConfig({
  optimizeDeps: {
    exclude: ['@powersync/web']
  },
  worker: {
    format: 'es'
  },
  build: {
    target: 'es2022'
  }
});
