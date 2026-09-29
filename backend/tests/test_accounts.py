# 🧪 [INÍCIO: TESTE - ACCOUNTS]
"""Quem manda em cada campo da CONTA quando um provedor sincroniza (§50/§F3).

O que se protege aqui: a **ORGANIZACAO** da conta (nome, instituicao, tipo, cor, icone, moeda) e do
**USUARIO**. A sincronizacao CRIA a conta com os campos do provedor e, nas rodadas seguintes, nao os
reescreve — antes um `setattr` de todo o mapeamento apagava um nome renomeado (a conta voltava a se
chamar "Mercado Pago" a cada sync).
"""
from __future__ import annotations

from backend.app.domain.accounts import (
    CAMPOS_DA_ORGANIZACAO,
    CAMPOS_NAO_REESCRITOS,
    atualizar_do_provedor,
)
from backend.app.models import Account


# 🧪 [INÍCIO: TESTE - CONTA DE APOIO]
def _conta(**overrides: object) -> Account:
    """Conta ja' ajustada pelo usuario (nome/cor proprios)."""
    campos: dict[str, object] = {
        "id": "acc1",
        "workspaceId": "w1",
        "name": "Carteira MP",
        "institution": "Meu banco",
        "type": "checking",
        "color": "#22c55e",
        "icon": "wallet",
        "currency": "BRL",
        "externalId": "mp:123",
    }
    campos.update(overrides)
    return Account(**campos)
# 🧪 [FIM: TESTE - CONTA DE APOIO]


# 🧪 [INÍCIO: TESTE - ORGANIZACAO DA CONTA E PRESERVADA]
def test_organizacao_da_conta_e_preservada() -> None:
    conta = _conta()

    mudou = atualizar_do_provedor(
        conta,
        {
            "name": "Mercado Pago",
            "institution": "Mercado Pago",
            "type": "checking",
            "color": "#6366f1",
            "icon": "wallet",
            "currency": "BRL",
            "externalId": "mp:123",
            "workspaceId": "w1",
        },
    )

    # O que o usuario ajustou continua como estava...
    assert conta.name == "Carteira MP"
    assert conta.institution == "Meu banco"
    assert conta.color == "#22c55e"
    # ...e nada mudou de fato (a identidade ja' era a mesma).
    assert mudou is False
# 🧪 [FIM: TESTE - ORGANIZACAO DA CONTA E PRESERVADA]


# 🧪 [INÍCIO: TESTE - IDENTIDADE DO PROVEDOR E ATUALIZADA]
def test_identidade_do_provedor_e_atualizada() -> None:
    """O que e' do PROVEDOR continua entrando (inclusive `balanceSource`, do Open Finance)."""
    conta = _conta(externalId="", balanceSource="app")

    mudou = atualizar_do_provedor(
        conta, {"externalId": "mp:999", "workspaceId": "w2", "balanceSource": "institution"}
    )

    assert mudou is True
    assert conta.externalId == "mp:999"
    assert conta.workspaceId == "w2"
    assert conta.balanceSource == "institution"
# 🧪 [FIM: TESTE - IDENTIDADE DO PROVEDOR E ATUALIZADA]


# 🧪 [INÍCIO: TESTE - SALDO NAO E REESCRITO PELA SINCRONIZACAO]
def test_saldo_nao_e_reescrito_pela_sincronizacao() -> None:
    """O saldo tem UM escritor no dominio: o MP recalcula e o Open Finance reconcilia (§51)."""
    conta = _conta(balance=1234.56)

    atualizar_do_provedor(conta, {"balance": 0.0})

    assert conta.balance == 1234.56
# 🧪 [FIM: TESTE - SALDO NAO E REESCRITO PELA SINCRONIZACAO]


# 🧪 [INÍCIO: TESTE - CAMPOS PROTEGIDOS]
def test_campos_protegidos() -> None:
    assert CAMPOS_DA_ORGANIZACAO == {
        "name",
        "institution",
        "type",
        "color",
        "icon",
        "currency",
    }
    assert "balance" in CAMPOS_NAO_REESCRITOS
    assert CAMPOS_DA_ORGANIZACAO <= CAMPOS_NAO_REESCRITOS
# 🧪 [FIM: TESTE - CAMPOS PROTEGIDOS]
# 🧪 [FIM: TESTE - ACCOUNTS]
