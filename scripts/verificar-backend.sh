#!/bin/sh
# Suite do backend rodada DENTRO do build do Render (ver docs/deploy.md).
#
# Por que um script e nao um one-liner no painel:
#   1. o motivo da falha fica no FIM do log de build, em portugues, em vez de depender de alguem
#      interpretar um traceback no meio de mil linhas de `pip install`;
#   2. nao depende de `python` estar no PATH do container de build — usa o `pytest` instalado
#      por `pip install -r backend/requirements-dev.txt` (se o `pip` funciona, ele existe);
#   3. fica versionado no repositorio, junto com o resto das regras de verificacao.
#
# Contrato: sai com 0 (a suite passou, o deploy pode publicar) ou 1 (DEPLOY BLOQUEADO — o Render
# mantem a versao anterior no ar). Os 5 testes de integracao com o Postgres sao pulados sozinhos
# aqui: no build nao existe banco (ver docs/migracoes.md).
set -u

if pytest backend/tests -q -x --tb=short; then
    echo ""
    echo "VERIFICACAO: OK - a suite do backend passou. O deploy pode publicar."
    exit 0
fi

echo ""
echo "========================================================================"
echo "  DEPLOY BLOQUEADO - a suite do backend falhou"
echo "========================================================================"
echo "  O motivo esta na saida ACIMA (o teste que falhou e o traceback)."
echo "  A producao continua na versao anterior - ninguem ve o app quebrado."
echo "  Para liberar: corrija o teste e empurre de novo (ou ajuste o Build"
echo "  Command no painel do Render, temporariamente, se for uma emergencia)."
echo "========================================================================"
exit 1
