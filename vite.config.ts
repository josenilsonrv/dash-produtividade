// 🚀 [INÍCIO: BUILD - VITE.CONFIG]
import { defineConfig, loadEnv } from 'vite';

/**
 * Configuracao do Vite.
 *
 * O proxy de `/api` evita CORS em desenvolvimento: o frontend chama `/api/...` na
 * propria origem (5173) e o Vite repassa para o backend FastAPI (8000).
 * Para apontar para outro backend, defina `VITE_API_URL` no `.env`.
 */
export default defineConfig(({ mode }) => {
  /*
   * O SMOKE TEM AMBIENTE PROPRIO.
   *
   * O `.env.smoke` ja declara isso (roda sem Supabase de proposito), mas no Vite variavel de
   * ambiente do host vence arquivo `.env` - e o build do Cloudflare Pages traz
   * `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` de producao. Resultado real: o smoke rodava com
   * login configurado, a tela de login saia como FORMULARIO (4912 bytes em vez de 1005) e a
   * guarda "Login sem configuracao avisa em vez de fingir" reprovava o deploy do site.
   *
   * Descartar as `VITE_*` do host SO neste modo e o que faz o smoke dar o MESMO resultado na
   * maquina e no servidor - sem isso, "verde" depende de onde ele roda. O build de producao e o
   * de desenvolvimento nao passam por aqui.
   */
  if (mode === 'smoke') {
    const doHost = Object.keys(process.env).filter((chave) => chave.startsWith('VITE_'));
    for (const chave of doHost) {
      delete process.env[chave];
    }
    if (doHost.length > 0) {
      // Fica no log do build de proposito: quem le o deploy ve que o ambiente foi neutralizado.
      console.log(`[smoke] VITE_* do host ignoradas (o smoke usa o .env.smoke): ${doHost.join(', ')}`);
    }
  }

  // Prefixo vazio: inclui o `.env` E o `process.env` do host (o Cloudflare Pages injeta as
  // variaveis de build como variavel de ambiente, nao como arquivo).
  const env = loadEnv(mode, process.cwd(), '');

  /**
   * Guarda de build: em producao a API fica em OUTRO dominio (Render). Sem `VITE_API_URL` o
   * bundle sairia com a base relativa `/api`, todas as requisicoes iriam para o proprio site e
   * o app mostraria "sem conexao" com o backend no ar - foi exatamente o que apareceu num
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
    /*
     * Vitest: ambiente minimo de navegador para os testes de TELA (src/tests/). Fica aqui (e nao
     * num vitest.config.ts separado) porque o Vitest le esta mesma config; o build de producao
     * ignora a chave test. O setup instala localStorage/document nos testes SSR - ver
     * src/tests/setupAmbiente.ts.
     */
    test: {
      setupFiles: ['./src/tests/setupAmbiente.ts'],
    },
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
// 🚀 [FIM: BUILD - VITE.CONFIG]
