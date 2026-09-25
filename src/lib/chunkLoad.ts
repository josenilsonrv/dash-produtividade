// ⚙️ [INÍCIO: LIB - CHUNKLOAD]
/**
 * Detecção de "o navegador está com um bundle antigo".
 *
 * O widget da Pluggy entra por **import dinâmico** e o nome do chunk ganha hash novo a cada
 * deploy. Se a página continuar rodando o bundle anterior, o arquivo pedido não existe mais:
 * o Cloudflare Pages devolve o `index.html` e o import falha com
 * "Failed to fetch dynamically imported module". A única saída é recarregar.
 */
export function pareceChunkDesatualizado(falha: unknown): boolean {
  const texto = falha instanceof Error ? falha.message : String(falha);
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Failed to fetch/i.test(
    texto,
  );
}
// ⚙️ [FIM: LIB - CHUNKLOAD]
