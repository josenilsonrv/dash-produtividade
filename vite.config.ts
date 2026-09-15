import { defineConfig, loadEnv } from 'vite';

/**
 * Configuracao do Vite.
 *
 * O proxy de `/api` evita CORS em desenvolvimento: o frontend chama `/api/...` na
 * propria origem (5173) e o Vite repassa para o backend FastAPI (8000).
 * Para apontar para outro backend, defina `VITE_API_URL` no `.env`.
 */
export default defineConfig(({ mode }) => {
  // Prefixo vazio: inclui o `.env` E o `process.env` do host (o Cloudflare Pages injeta as
  // variaveis de build como variavel de ambiente, nao como arquivo).
  const env = loadEnv(mode, process.cwd(), '');

  /**
   * Guarda de build: em producao a API fica em OUTRO dominio (Render). Sem `VITE_API_URL` o
   * bundle sairia com a base relativa `/api`, todas as requisicoes iriam para o proprio site e
   * o app mostraria "sem conexao" com o backend no ar — foi exatamente o que apareceu num
   * `dist/` local gerado com a variavel vazia. Falhar o build e melhor do que publicar isso.
   *
   * Para usar a mesma origem de proposito (proxy no mesmo dominio), defina `VITE_API_URL=/api`.
   */
  if (mode === 'production' && !env.VITE_API_URL?.trim()) {
    throw new Error(
      'VITE_API_URL vazia: o app iria falar com a propria origem e mostraria "sem conexão". ' +
        'Defina https://<sua-api>.onrender.com/api nas variaveis de build (Cloudflare Pages → ' +
        'Settings → Environment variables). Ver docs/deploy.md.',
    );
  }

  return {
    server: {
      proxy: {
        '/api': {
          target: env.VITE_BACKEND_URL?.trim() || 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
    },
  };
});
