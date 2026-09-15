"""Categorizacao persistente por CONTRAPARTE (§45).

A legenda do provedor muda ("UBER *TRIP 123" hoje, "Uber do Brasil" amanha), entao a regra
nao casa texto exato: casa por `kind` + `matchKey`/`aliases` (normalizados) + similaridade,
e por `counterpartyId` quando o provedor entrega uma identidade (CNPJ/documento/id).

O fator `kind` vem do campo ESTRUTURAL do provedor (ver `naming.py`): nao existe
classificador de texto. Se nada estruturado vier, o fator e `unknown` e a persistencia
continua possivel — so sinalizada, para a UI avisar.

Precedencia: `merchant` (estabelecimento) > `person` (pessoa) > `institution` (banco, usado
em transferencia entre contas proprias) > `unknown`. A regra aponta para `categoryId`,
nunca para o nome da categoria.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import CategoryRule
from .naming import normalizar, similaridade, texto_limpo

FONTE_MERCADOPAGO = "mercadopago"
FONTE_OPENFINANCE = "openfinance"

# Ordem de preferencia do fator: o estabelecimento e o mais especifico; a instituicao e o
# ultimo recurso (usada quando o nome da pessoa e o proprio titular, que nao discrimina).
PESO_POR_KIND = {"merchant": 0, "person": 1, "institution": 2, "unknown": 3, "": 4}

SIMILARIDADE_MINIMA = 0.6
LIMITE_DE_ALIASES = 20
# Containment so vale para nomes com tamanho util: "ita" dentro de "itaú" casaria besteira.
TAMANHO_MINIMO_PARA_CONTER = 4


def chave(nome: Any) -> str:
    """Forma canonica do nome de uma contraparte (usada em `matchKey` e `aliases`)."""
    return normalizar(nome)


def contraparte(
    kind: str,
    nome: Any,
    *,
    id: Any = None,
    source: str = "",
    confidence: str = "high",
) -> dict[str, Any] | None:
    """Monta um fator de contraparte no contrato canonico (ou `None` se nao ha nome)."""
    texto = texto_limpo(nome)
    if not texto:
        return None
    item: dict[str, Any] = {"kind": kind, "name": texto, "source": source, "confidence": confidence}
    if id not in (None, ""):
        item["id"] = str(id)
    return item


def contrapartes_unicas(itens: list[dict[str, Any] | None]) -> list[dict[str, Any]]:
    """Remove fatores repetidos (mesmo `kind` e mesma forma canonica)."""
    vistos: set[tuple[str, str]] = set()
    saida: list[dict[str, Any]] = []
    for item in itens:
        if not item:
            continue
        marca = (str(item.get("kind") or ""), chave(item.get("name")))
        if marca in vistos:
            continue
        vistos.add(marca)
        saida.append(item)
    return saida


def _casa(regra: dict[str, Any], fator: dict[str, Any]) -> bool:
    alvo_id = str(regra.get("counterpartyId") or "")
    if alvo_id and str(fator.get("id") or "") == alvo_id:
        return True

    alvo = str(regra.get("matchKey") or "") or chave(regra.get("pattern"))
    atual = chave(fator.get("name"))
    if not alvo or not atual:
        return False
    if alvo == atual:
        return True

    for candidato in [alvo, *[str(a) for a in (regra.get("aliases") or [])]]:
        if len(candidato) >= TAMANHO_MINIMO_PARA_CONTER and (
            candidato in atual or atual in candidato
        ):
            return True
    return similaridade(alvo, atual) >= SIMILARIDADE_MINIMA


def regras_ordenadas(regras: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Regras ativas, da mais especifica para a mais generica (matchKey maior desempata)."""
    ativas = [
        regra
        for regra in regras
        if regra.get("active", True) and str(regra.get("categoryId") or "")
    ]
    return sorted(
        ativas,
        key=lambda regra: (
            PESO_POR_KIND.get(str(regra.get("kind") or ""), 9),
            -len(str(regra.get("matchKey") or "")),
        ),
    )


def _compativel(regra: dict[str, Any], tipo: str, source: str) -> bool:
    if str(regra.get("type") or "both") not in (tipo, "both"):
        return False
    origem = str(regra.get("source") or "")
    return not origem or not source or origem == source


def categoria_por_regra(
    regras: list[dict[str, Any]],
    contrapartes: list[dict[str, Any]],
    tipo: str,
    source: str = "",
) -> tuple[str, dict[str, Any] | None]:
    """Melhor regra para os fatores do lancamento: `(categoryId, regra)` ou `("", None)`."""
    for regra in regras_ordenadas(regras):
        if not _compativel(regra, tipo, source):
            continue
        kind = str(regra.get("kind") or "")
        for fator in contrapartes:
            kind_fator = str(fator.get("kind") or "")
            # A regra casa o proprio fator OU um fator `unknown`: quando o provedor omite o
            # campo estruturado, o nome ainda vem na legenda — e a regra do estabelecimento/
            # pessoa continua valendo (por isso ela e resistente a mudanca da legenda).
            if kind and kind != kind_fator and kind_fator != "unknown":
                continue
            if _casa(regra, fator):
                return str(regra["categoryId"]), regra
    return "", None


def aprender_alias(regra: dict[str, Any], nomes: list[Any]) -> list[str]:
    """Variantes normalizadas ja vistas para a regra (limitado) — o "aprendizado" do match."""
    aliases = [str(a) for a in (regra.get("aliases") or []) if a]
    for nome in nomes:
        valor = chave(nome)
        if valor and valor not in aliases and valor != str(regra.get("matchKey") or ""):
            aliases.append(valor)
    return aliases[:LIMITE_DE_ALIASES]


def registrar_aliases(
    db: Session, regra: dict[str, Any], contrapartes: list[dict[str, Any]]
) -> bool:
    """Persiste as variantes de nome vistas para a regra (§45). Devolve `True` se mudou.

    E o que faz o casamento MELHORAR com o tempo: a legenda muda, a variante fica guardada
    em `aliases` e a proxima vez casa sem depender da similaridade. So considera os fatores
    do MESMO tipo da regra (ou `unknown`) — assim o nome da instituicao nao entra no alias de
    uma regra de estabelecimento.
    """
    kind = str(regra.get("kind") or "")
    nomes = [
        str(fator.get("name") or "")
        for fator in contrapartes
        if not kind
        or kind == str(fator.get("kind") or "")
        or str(fator.get("kind") or "") == "unknown"
    ]

    atuais = [str(a) for a in (regra.get("aliases") or []) if a]
    novos = aprender_alias(regra, nomes)
    if novos == atuais:
        return False

    linha = db.get(CategoryRule, str(regra.get("id") or ""))
    if linha is None:
        return False
    linha.aliases = novos
    # Mantem a lista em memoria coerente para os proximos pagamentos do mesmo lote.
    regra["aliases"] = novos
    return True


def regras_do_usuario(db: Session, user_id: str | None) -> list[dict[str, Any]]:
    """Regras do usuario (base da categorizacao automatica na sincronizacao)."""
    consulta = select(CategoryRule)
    if user_id is not None:
        consulta = consulta.where(CategoryRule.userId == user_id)
    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]
