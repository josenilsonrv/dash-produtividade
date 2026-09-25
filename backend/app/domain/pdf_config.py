# ⚙️ [INÍCIO: DOMÍNIO - PDF CONFIG]
"""Configuracao da ESTRUTURA do extrato em PDF — o "MODELO" de extracao.

Duas coisas com nomes parecidos e papeis diferentes (plano `unificacao-importacao` §12):

- **Modelo** (este modulo): a RECEITA DE LEITURA — onde estao a data, a descricao e o valor
  da MOVIMENTACAO, e o que deve ser IGNORADO (saldo, ID, agencia...). E dado, vem do usuario
  e orienta a COLETA;
- **Molde** (`ingest.normalizar`): a FORMA CANONICA que todo dado assume. E codigo, nunca lida
  com colunas e NAO muda com a configuracao.

Este modulo e PURO (sem PDF, sem banco, sem rede) e concentra:

- os PAPEIS e as ORGANIZACOES reconhecidas;
- a validacao/normalizacao da configuracao vinda do cliente;
- a ASSINATURA do documento (evidencia estavel para reusar um modelo salvo);
- a RESOLUCAO da configuracao salva contra as colunas detectadas — por cabecalho, depois por
  tipo/ordinal e so entao por posicao (§11/§19). A posicao e evidencia FORTE do usuario, mas
  nunca a unica caracteristica guardada.
"""
from __future__ import annotations

from typing import Any

from .dedup import hash_string
from .pdf import normalizar_texto

# Papel que o usuario atribui a um elemento do PDF (§5/§9/§10).
ROLE_DATE = "date"
ROLE_DESCRIPTION = "description"
ROLE_AMOUNT = "amount"
ROLE_IGNORE = "ignore"
ROLES = (ROLE_DATE, ROLE_DESCRIPTION, ROLE_AMOUNT, ROLE_IGNORE)

# Organizacao aparente do documento (§8). O usuario NAO precisa escolher: o sistema infere.
ORG_TABLE = "TABLE"
ORG_LIST = "LIST"
ORG_GROUPED_DATE = "GROUPED_DATE"
ORG_MULTILINE = "MULTILINE"
ORG_UNKNOWN = "UNKNOWN"
ORGANIZACOES = (ORG_TABLE, ORG_LIST, ORG_GROUPED_DATE, ORG_MULTILINE, ORG_UNKNOWN)

MODE_COLUMNS = "columns"
MODE_LINES = "lines"
MODES = (MODE_COLUMNS, MODE_LINES)

VERSAO = 1


# ⚙️ [INÍCIO: DOMÍNIO - PDF CONFIG - CONFIGURACAO INVALIDA]
class ConfiguracaoInvalida(ValueError):
    """Configuracao do usuario que nao permite extrair — vira 422 com mensagem legivel."""
# ⚙️ [FIM: DOMÍNIO - PDF CONFIG - CONFIGURACAO INVALIDA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF CONFIG - TEXTO]
def _texto(valor: Any) -> str:
    return str(valor or "").strip()
# ⚙️ [FIM: DOMÍNIO - PDF CONFIG - TEXTO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF CONFIG - INTEIRO]
def _inteiro(valor: Any, padrao: int = -1) -> int:
    try:
        return int(valor)
    except (TypeError, ValueError):
        return padrao
# ⚙️ [FIM: DOMÍNIO - PDF CONFIG - INTEIRO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF CONFIG - ITENS]
def _itens(valor: Any) -> list[dict[str, Any]]:
    return [dict(item) for item in valor if isinstance(item, dict)] if isinstance(valor, list) else []
# ⚙️ [FIM: DOMÍNIO - PDF CONFIG - ITENS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF CONFIG - NORMALIZAR CONFIG]
def normalizar_config(bruta: Any) -> dict[str, Any]:
    """Configuracao do cliente -> forma canonica VALIDADA (§5/§9/§10).

    Regras do contrato universal (§1/§33): exatamente UMA origem de data, ao menos UMA de
    descricao e ao menos UMA de valor. O resto e `ignore`. Sem isso, nao ha como extrair.

    Levanta `ConfiguracaoInvalida` (vira 422) com uma mensagem que diz o que falta.
    """
    if bruta is None or bruta == "":
        raise ConfiguracaoInvalida("Configuracao de estrutura vazia.")
    if not isinstance(bruta, dict):
        raise ConfiguracaoInvalida("Configuracao de estrutura invalida.")

    organization = _texto(bruta.get("organization")).upper() or ORG_UNKNOWN
    if organization not in ORGANIZACOES:
        organization = ORG_UNKNOWN

    columns: list[dict[str, Any]] = []
    for posicao, item in enumerate(_itens(bruta.get("columns"))):
        papel = _texto(item.get("role")).lower()
        if papel not in ROLES:
            raise ConfiguracaoInvalida(
                f"Papel invalido na coluna {posicao + 1}: {papel or '(vazio)'}."
            )
        columns.append(
            {
                "index": _inteiro(item.get("index"), posicao),
                "role": papel,
                "header": _texto(item.get("header")),
                "tipo": _texto(item.get("tipo")),
                "ordinal": _inteiro(item.get("ordinal"), -1),
            }
        )

    lines: list[dict[str, Any]] = []
    for posicao, item in enumerate(_itens(bruta.get("lines"))):
        papel = _texto(item.get("role")).lower()
        if papel not in ROLES:
            raise ConfiguracaoInvalida(f"Papel invalido na linha {posicao + 1}: {papel or '(vazio)'}.")
        lines.append({"order": _inteiro(item.get("order"), posicao), "role": papel})

    mode = _texto(bruta.get("mode")).lower()
    if mode not in MODES:
        mode = MODE_COLUMNS if columns else MODE_LINES if lines else MODE_COLUMNS

    config: dict[str, Any] = {
        "version": _inteiro(bruta.get("version"), VERSAO) or VERSAO,
        "organization": organization,
        "mode": mode,
        "columns": columns,
        "lines": lines,
        "groupDate": bool(bruta.get("groupDate")),
        "signature": _texto(bruta.get("signature")),
    }
    validar_config(config)
    return config
# ⚙️ [FIM: DOMÍNIO - PDF CONFIG - NORMALIZAR CONFIG]


# ⚙️ [INÍCIO: DOMÍNIO - PDF CONFIG - VALIDAR CONFIG]
def validar_config(config: dict[str, Any]) -> None:
    """Exatamente 1 DATA, >= 1 DESCRICAO e >= 1 VALOR DA MOVIMENTACAO (§5/§33)."""
    papeis = [item["role"] for item in config.get("columns") or []]
    papeis += [item["role"] for item in config.get("lines") or []]
    if not papeis:
        raise ConfiguracaoInvalida(
            "Informe onde estao a data, a descricao e o valor da movimentacao."
        )
    if papeis.count(ROLE_DATE) != 1:
        raise ConfiguracaoInvalida("Marque exatamente UM elemento como DATA.")
    if ROLE_DESCRIPTION not in papeis:
        raise ConfiguracaoInvalida("Marque ao menos UM elemento como DESCRICAO.")
    if ROLE_AMOUNT not in papeis:
        raise ConfiguracaoInvalida("Marque ao menos UM elemento como VALOR DA MOVIMENTACAO.")
# ⚙️ [FIM: DOMÍNIO - PDF CONFIG - VALIDAR CONFIG]


# ⚙️ [INÍCIO: DOMÍNIO - PDF CONFIG - ASSINATURA DO DOCUMENTO]
def assinatura_do_documento(
    organization: str, headers: list[str], tipos: list[str] | None = None
) -> str:
    """Assinatura ESTAVEL do documento (§18/§19): organizacao + cabecalhos + tipos de coluna.

    Nao depende do nome do arquivo nem da posicao das colunas: e o que permite reconhecer um
    modelo compativel em importacoes futuras sem aplicar um modelo errado (§19).
    """
    partes = [organization]
    partes.extend(normalizar_texto(header) for header in headers or [])
    partes.append("|")
    partes.extend(str(tipo or "") for tipo in tipos or [])
    return hash_string("~".join(partes))
# ⚙️ [FIM: DOMÍNIO - PDF CONFIG - ASSINATURA DO DOCUMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF CONFIG - RESOLVER CONFIG]
def resolver_config(
    colunas_detectadas: list[dict[str, Any]], config: dict[str, Any]
) -> dict[str, list[int]]:
    """Configuracao salva -> indices das colunas DETECTADAS (§11/§19).

    Ordem de evidencia (a posicao do usuario e forte, mas nao e a unica):

    1. **cabecalho** normalizado igual;
    2. **tipo + ordinal** (ex.: 1a coluna de dinheiro continua sendo a 1a de dinheiro);
    3. **posicao** (indice) — ultimo recurso, so se estiver livre.

    Devolve `{papel: [indices]}` na forma que a extracao consome.
    """
    por_papel: dict[str, list[int]] = {papel: [] for papel in ROLES}
    usadas: set[int] = set()
    disponiveis = list(colunas_detectadas or [])

    def _livre(coluna: dict[str, Any] | None) -> bool:
        return coluna is not None and int(coluna.get("index", -1)) not in usadas

    for item in config.get("columns") or []:
        papel = item["role"]
        alvo = None
        cabecalho = normalizar_texto(item.get("header"))
        if cabecalho:
            alvo = next(
                (
                    coluna
                    for coluna in disponiveis
                    if _livre(coluna) and normalizar_texto(coluna.get("header")) == cabecalho
                ),
                None,
            )
        if alvo is None and item.get("tipo"):
            alvo = next(
                (
                    coluna
                    for coluna in disponiveis
                    if _livre(coluna)
                    and coluna.get("tipo") == item.get("tipo")
                    and int(coluna.get("ordinal", -1)) == int(item.get("ordinal", -1))
                ),
                None,
            )
        if alvo is None:
            alvo = next(
                (
                    coluna
                    for coluna in disponiveis
                    if _livre(coluna) and int(coluna.get("index", -1)) == int(item["index"])
                ),
                None,
            )
        if alvo is None:
            continue
        usadas.add(int(alvo["index"]))
        por_papel[papel].append(int(alvo["index"]))
    return por_papel
# ⚙️ [FIM: DOMÍNIO - PDF CONFIG - RESOLVER CONFIG]


# ⚙️ [INÍCIO: DOMÍNIO - PDF CONFIG - RESUMO DA CONFIG]
def resumo_da_config(config: dict[str, Any]) -> str:
    """Descricao curta para diagnostico/log (nunca para decidir)."""
    if config.get("mode") == MODE_LINES:
        papeis = ", ".join(f"{item['order']}:{item['role']}" for item in config.get("lines") or [])
    else:
        papeis = ", ".join(f"{item['index']}:{item['role']}" for item in config.get("columns") or [])
    return f"{config.get('organization')} ({config.get('mode')}) [{papeis}]"
# ⚙️ [FIM: DOMÍNIO - PDF CONFIG - RESUMO DA CONFIG]
# ⚙️ [FIM: DOMÍNIO - PDF CONFIG]
