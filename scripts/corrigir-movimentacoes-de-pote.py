# 🧪 [INÍCIO: SCRIPT - CORRIGIR MOVIMENTACOES DE POTE]
"""Corrige as movimentacoes entre o SALDO do Mercado Pago e os POTES (cofrinhos do MP).

O Mercado Pago registra a ida e a volta do dinheiro entre o saldo da conta e um POTE como um
pagamento `partition_transfer` em que o PAGADOR e o RECEBEDOR sao o MESMO titular. Antes da
correcao do dominio a direcao saia pelo default (`expense`), entao tudo acabou gravado como
`Economias -> Mercado Pago`: a carteira era CREDITADA (inflando o Saldo, que passava das
receitas) e o pote DEBITADO. Na verdade o dinheiro SAI da conta no APORTE e VOLTA no RESGATE.

O script le cada pagamento na API (pelo `externalId`) e classifica `aporte`/`resgate` pelo
dominio (`domain.mercadopago.movimentacao_de_pote`); com `--apply`, troca as pontas dos APORTES
(`accountId` <-> `toAccountId`). Os RESGATES ja estavam no sentido certo. No fim, re-baseia o
saldo das contas `app` tocadas (`balances.saldo_das_movimentacoes`).

Uso:
    node scripts/python-do-venv.mjs scripts/corrigir-movimentacoes-de-pote.py           # dry-run
    node scripts/python-do-venv.mjs scripts/corrigir-movimentacoes-de-pote.py --apply   # grava
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.db import SessionLocal  # noqa: E402
from backend.app.domain.balances import saldo_das_movimentacoes  # noqa: E402
from backend.app.domain.mercadopago import movimentacao_de_pote  # noqa: E402
from backend.app.models import Account, Transaction  # noqa: E402
from backend.app.services.mercadopago import (  # noqa: E402
    MercadoPagoError,
    mercadopago_client,
)


# 🧪 [INÍCIO: SCRIPT - CORRIGIR MOVIMENTACOES DE POTE - ID DO PAGAMENTO]
def _id_do_pagamento(external_id: str) -> str:
    """`mp-181603069630` (ou `mp-181603069630-2`, de parcela) -> `181603069630`."""
    return str(external_id or "").removeprefix("mp-").split("-")[0]
# 🧪 [FIM: SCRIPT - CORRIGIR MOVIMENTACOES DE POTE - ID DO PAGAMENTO]


# 🧪 [INÍCIO: SCRIPT - CORRIGIR MOVIMENTACOES DE POTE - PAGAMENTOS DA JANELA]
def _pagamentos_da_janela(linhas: list[Transaction], cliente: Any) -> dict[str, dict[str, Any]]:
    """Os pagamentos da janela coberta pelos lancamentos, por id — UMA busca para todos.

    O `payments/search` ja devolve `amounts` (onde estao as pontas do pote), entao nao ha por que
    gastar uma chamada por lancamento: a busca cobre a janela inteira e o que faltar cai no
    `get_payment` (poucos casos).
    """
    datas = sorted(str(linha.date or "") for linha in linhas if linha.date)
    if not datas:
        return {}
    encontrados: dict[str, dict[str, Any]] = {}
    for pagamento in cliente.list_payments("", datas[0], datas[-1], limite_paginas=12):
        identificador = str(pagamento.get("id") or "")
        if identificador:
            encontrados[identificador] = pagamento
    return encontrados
# 🧪 [FIM: SCRIPT - CORRIGIR MOVIMENTACOES DE POTE - PAGAMENTOS DA JANELA]


# 🧪 [INÍCIO: SCRIPT - CORRIGIR MOVIMENTACOES DE POTE - MAIN]
def main() -> None:
    parser = argparse.ArgumentParser(
        description="Corrige as pontas dos aportes/resgates dos potes do Mercado Pago."
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Grava a troca das pontas (sem esta flag o script so' mostra o que mudaria).",
    )
    args = parser.parse_args()

    db = SessionLocal()
    if db is None:
        print("Sem banco configurado (SUPABASE_DB_URL vazio).")
        return

    try:
        linhas = [
            linha
            for linha in db.query(Transaction).all()
            if linha.source == "mercadopago" and linha.type == "transfer"
        ]
        if not linhas:
            print("Nenhuma transferencia do Mercado Pago para conferir.")
            return

        cliente = mercadopago_client()
        pagamentos = _pagamentos_da_janela(linhas, cliente)
        print(f"pagamentos na janela: {len(pagamentos)}")

        contas_tocadas: set[str] = set()
        aportes = resgates = 0
        soma_aportes = soma_resgates = 0.0
        corrigidas = erros = fora_do_pote = 0

        for linha in linhas:
            identificador = _id_do_pagamento(str(linha.externalId or ""))
            pagamento = pagamentos.get(identificador)
            if pagamento is None:
                try:
                    pagamento = cliente.get_payment(identificador)
                except MercadoPagoError as erro:
                    erros += 1
                    print(f"  [ERRO] id={linha.externalId} {erro}")
                    continue

            sentido = movimentacao_de_pote(pagamento)
            if sentido is None:
                fora_do_pote += 1
                continue

            valor = float(linha.amount or 0)
            if sentido == "aporte":
                aportes += 1
                soma_aportes += valor
                # O APORTE tira dinheiro da conta: a conta do provedor e a ORIGEM.
                if linha.accountId != linha.toAccountId:
                    linha.accountId, linha.toAccountId = linha.toAccountId, linha.accountId
                    corrigidas += 1
            else:
                resgates += 1
                soma_resgates += valor

            for conta_id in (linha.accountId, linha.toAccountId):
                if conta_id:
                    contas_tocadas.add(str(conta_id))

        print(
            f"conferidas={len(linhas)} aportes={aportes} (R$ {soma_aportes:.2f}) "
            f"resgates={resgates} (R$ {soma_resgates:.2f}) "
            f"fora_do_pote={fora_do_pote} erros={erros}"
        )
        print(f"pontas trocadas (aportes)={corrigidas}")

        if not args.apply:
            print("DRY-RUN: nada foi gravado. Rode com --apply para corrigir.")
            return

        db.flush()
        ajustadas = 0
        for conta_id in contas_tocadas:
            conta = db.get(Account, conta_id)
            if conta is None or getattr(conta, "balanceSource", "app") != "app":
                continue
            conta.balance = saldo_das_movimentacoes(db, conta.id)
            ajustadas += 1

        db.commit()
        print(f"OK: {corrigidas} lancamento(s) corrigido(s); {ajustadas} saldo(s) re-baseado(s).")
        for conta_id in sorted(contas_tocadas):
            conta = db.get(Account, conta_id)
            if conta is not None:
                print(f"  [{conta.type}] {conta.name!r} saldo={float(conta.balance or 0):.2f}")
    finally:
        db.close()
# 🧪 [FIM: SCRIPT - CORRIGIR MOVIMENTACOES DE POTE - MAIN]



if __name__ == "__main__":
    main()
# 🧪 [FIM: SCRIPT - CORRIGIR MOVIMENTACOES DE POTE]
