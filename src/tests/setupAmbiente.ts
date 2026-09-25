// 🧪 [INÍCIO: TESTE - SETUPAMBIENTE]
/**
 * Ambiente minimo de navegador para os testes.
 *
 * Os testes de TELA renderizam componentes com `renderToString` (SSR). Em SSR a hidratacao do
 * backend e pulada (`import.meta.env.SSR`), mas os servicos locais (`src/services/storage.ts`) e o
 * tema ainda leem `localStorage`/`document` - que nao existem no ambiente `node` do Vitest. Aqui
 * instalamos os MESMOS stubs que o smoke usa (`scripts/smoke-render.tsx`), para o teste renderizar
 * a tela de verdade.
 *
 * E um SETUP (`vite.config.ts` -> `test.setupFiles`), carregado ANTES dos modulos de teste.
 */
const store = new Map<string, string>();

const localStorageStub = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    store.set(key, value);
  },
  removeItem: (key: string) => {
    store.delete(key);
  },
  clear: () => {
    store.clear();
  },
  key: (index: number) => Array.from(store.keys())[index] ?? null,
  get length() {
    return store.size;
  },
};

const ambiente = globalThis as unknown as { localStorage?: unknown; document?: unknown };

if (ambiente.localStorage === undefined) {
  Object.defineProperty(globalThis, 'localStorage', { value: localStorageStub, configurable: true });
}

if (ambiente.document === undefined) {
  Object.defineProperty(globalThis, 'document', {
    value: {
      documentElement: {
        classList: { toggle: () => {}, add: () => {}, remove: () => {} },
        style: {},
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    configurable: true,
  });
}
// 🧪 [FIM: TESTE - SETUPAMBIENTE]
