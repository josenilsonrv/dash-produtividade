import { defineConfig } from 'vite';

/**
 * Configuracao do Vite.
 *
 * O proxy de `/api` evita CORS em desenvolvimento: o frontend chama `/api/...` na
 * propria origem (5173) e o Vite repassa para o backend FastAPI (8000).
 * Para apontar para outro backend, defina `VITE_API_URL` no `.env`.
 */
export default defineConfig({
  server: {
    proxy: {
      '/api': {
        target: process.env.VITE_BACKEND_URL ?? 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
});
