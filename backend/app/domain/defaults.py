# ⚙️ [INÍCIO: DOMÍNIO - DEFAULTS]
"""Padroes do usuario que valem para varias acoes (§48).

A conta padrao e a escolhida na tela de Contas e fica no registro unico do perfil (`id='profile'`).
Quando ela nao existe, **nao inventamos** uma conta: quem chama decide o que fazer (o backend
responde 422; a tela cai na primeira da lista, que e comportamento de interface).

Vale para o Estoque (§54) e para a Folha (§55): as duas acoes nascem com a conta padrao, e o
usuario pode trocar no momento da acao.
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from ..models import UserProfile

# Id fixo do registro unico de perfil — mesma convencao do front (`services/settings.ts`).
PERFIL_ID = "profile"


def conta_padrao(db: Session) -> str:
    """Id da conta padrao do perfil — ou `""` quando o usuario ainda nao escolheu."""
    perfil = db.get(UserProfile, PERFIL_ID)
    return str(getattr(perfil, "defaultAccountId", "") or "")
# ⚙️ [FIM: DOMÍNIO - DEFAULTS]
