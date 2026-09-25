#!/bin/sh
# 🧪 [INÍCIO: SCRIPT - VERIFICAR BACKEND]
# Suite do backend rodada DENTRO do build do Render (ver docs/deploy.md).
#
# Por que um script e nao um one-liner no painel:
#   1. o motivo da falha fica no FIM do log de build, em portugues, em vez de depender de alguem
#      interpretar um traceback no meio de mil linhas de `pip install`;
#   2. nao depende de `python` estar no PATH do container de build — usa o `pytest` instalado
#      por `pip install -r backend/requirements-dev.txt` (se o `pip` funciona, ele existe);
#   3. fica versionado no repositorio, junto com o resto das regras de verificacao.
#
# O resultado vira uma mensagem no FIM do log, e ela diz O QUE nao passou (nome do teste e a
# assertiva), para quem opera saber ao bater o olho — sem rolar mil linhas de `pip install`.
#
# Contrato: sai com 0 (a suite passou, o deploy pode publicar) ou 1 (DEPLOY BLOQUEADO — o Render
# mantem a versao anterior no ar). Os 5 testes de integracao com o Postgres sao pulados sozinhos
# aqui: no build nao existe banco (ver docs/migracoes.md).
set -u

# Guarda a saida do pytest para poder RESUMIR a falha no fim, depois de mostra-la inteira.
saida="$(mktemp)"
trap 'rm -f "$saida"' EXIT

if pytest backend/tests -q -x --tb=short > "$saida" 2>&1; then
    cat "$saida"
    echo ""
    echo "VERIFICACAO: OK - a suite do backend passou. O deploy pode publicar."
    exit 0
fi

# O log inteiro continua no build (nada e escondido); o resumo vem depois dele.
cat "$saida"

fracassos="$(grep -E '^(FAILED|ERROR)' "$saida" | head -3)"
if [ -z "$fracassos" ]; then
    # Falha que nao e de teste (import quebrado, erro de colecao...): o fim da saida e o motivo.
    fracassos="$(tail -5 "$saida")"
fi

detalhe="$(grep -E '^E ' "$saida" | head -3)"

echo ""
echo "========================================================================"
echo "  DEPLOY BLOQUEADO - a suite do backend falhou"
echo "------------------------------------------------------------------------"
echo "  O que NAO passou:"
echo "$fracassos" | sed 's/^/    /'
if [ -n "$detalhe" ]; then
    echo "  Detalhe do pytest:"
    echo "$detalhe" | sed 's/^/    /'
fi
echo "------------------------------------------------------------------------"
echo "  A producao continua na versao anterior - ninguem ve o app quebrado."
echo "  Para liberar: corrija o teste e empurre de novo (o log completo esta acima)."
echo "  O mesmo resumo vai para o terminal de quem empurrou (hook .githooks/pre-push)."
echo "========================================================================"
exit 1
# 🧪 [FIM: SCRIPT - VERIFICAR BACKEND]
