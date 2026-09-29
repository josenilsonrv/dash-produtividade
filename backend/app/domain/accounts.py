# ⚙️ [INÍCIO: DOMÍNIO - ACCOUNTS]
"""Quem manda em cada campo de uma CONTA quando um provedor sincroniza (§50/§F3).

O provedor (Mercado Pago, Open Finance) e a **fonte** da identidade (`externalId`), do vinculo com
o workspace e do saldo. A **ORGANIZACAO** da conta — nome, instituicao, tipo, cor, icone e moeda —
e do **USUARIO**, que a edita no formulario de conta (`AccountFormModal`).

Regra: a sincronizacao **cria** a conta com os campos do provedor, mas nas proximas rodadas **nao
reescreve** a organizacao. Sem isto, um `setattr` de todo o mapeamento apagava o nome que o usuario
tinha dado: a conta voltava a se chamar "Mercado Pago" a cada sincronizacao.

O **saldo** tambem fica fora daqui, por outro motivo: quem escreve nele e o dominio (o Mercado Pago
recalcula pelas movimentacoes; o Open Finance reconcilia por `conciliar`, §51).
"""
from __future__ import annotations

from typing import Any

# ⚙️ [INÍCIO: DOMÍNIO - ACCOUNTS - CAMPOS DA ORGANIZACAO]
# Campos que o USUARIO edita no formulario de conta. Sao aplicados UMA vez (na criacao) e nunca
# sobrescritos pela sincronizacao do provedor.
CAMPOS_DA_ORGANIZACAO = frozenset(
    {"name", "institution", "type", "color", "icon", "currency"}
)

# Uma conta EXISTENTE nao tem estes campos reescritos pela sincronizacao:
# - a ORGANIZACAO (do usuario, acima);
# - o SALDO (quem escreve e o dominio: `balances` no app, `conciliar` no Open Finance, §51).
CAMPOS_NAO_REESCRITOS = CAMPOS_DA_ORGANIZACAO | {"balance"}
# ⚙️ [FIM: DOMÍNIO - ACCOUNTS - CAMPOS DA ORGANIZACAO]


# ⚙️ [INÍCIO: DOMÍNIO - ACCOUNTS - ATUALIZAR DO PROVEDOR]
def atualizar_do_provedor(conta: Any, campos: dict[str, Any]) -> bool:
    """Aplica numa conta EXISTENTE apenas o que e do PROVEDOR. Devolve se algo mudou.

    Ficam de fora os campos de `CAMPOS_NAO_REESCRITOS` (organizacao do usuario e saldo). O que
    sobra — identidade (`externalId`/`workspaceId`), `balanceSource` do Open Finance — e do
    provedor e pode ser atualizado.

    A conta da sincronizacao passa a **preservar o nome/instituicao/tipo/cor/icone/moeda** que o
    usuario ajustou, em vez de reescreve-los a cada rodada.
    """
    mudou = False
    for chave, valor in campos.items():
        if chave in CAMPOS_NAO_REESCRITOS:
            continue
        if getattr(conta, chave, None) != valor:
            setattr(conta, chave, valor)
            mudou = True
    return mudou
# ⚙️ [FIM: DOMÍNIO - ACCOUNTS - ATUALIZAR DO PROVEDOR]
# ⚙️ [FIM: DOMÍNIO - ACCOUNTS]
