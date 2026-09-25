# ⚙️ [INÍCIO: DOMÍNIO - NAMING]
"""Tratamento de NOMES compartilhado entre Mercado Pago e Open Finance (§45).

O que existia so no Mercado Pago (limpeza de texto, rotulo do meio de pagamento e o
de/para palavra-chave -> categoria) passa a viver aqui, para os dois provedores falarem a
MESMA lingua. Assim uma regra de categoria aprendida no Mercado Pago vale, sem traducao,
no Open Finance.

Divisao de responsabilidade:

- **aqui**: texto/normalizacao/similaridade, rotulos, palavras-chave e o de/para de
  banco por codigo (COMPE/ISPB: a Pluggy nao traz o nome do banco);
- **`mercadopago.py` / `openfinance.py`**: extrair a CONTRAPARTE do payload de cada
  provedor (o que e estabelecimento/pessoa/instituicao) e delegar o resto para ca.

Regra de ouro da contraparte: o `kind` vem do CAMPO ESTRUTURAL do provedor, nunca de um
classificador de texto. Sem campo estruturado, o fator sai como `unknown` (a persistencia
continua possivel) — ver `categorization.py`.
"""
from __future__ import annotations

import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import CategoryKeyword
from .dedup import description_similarity, normalize_text

# Nome de item/comerciante do provedor pode vir longo (e com espacos/quebras repetidas).
LIMITE_DA_DESCRICAO = 120


# ⚙️ [INÍCIO: DOMÍNIO - NAMING - TEXTO LIMPO]
def texto_limpo(valor: Any) -> str:
    """Texto de uma linha so, sem espacos repetidos e com tamanho controlado."""
    if valor in (None, ""):
        return ""
    return " ".join(str(valor).split())[:LIMITE_DA_DESCRICAO].strip()
# ⚙️ [FIM: DOMÍNIO - NAMING - TEXTO LIMPO]


# ⚙️ [INÍCIO: DOMÍNIO - NAMING - NORMALIZAR]
def normalizar(valor: Any) -> str:
    """Forma canonica para comparar nomes: minusculo, sem acento, sem pontuacao."""
    return normalize_text(texto_limpo(valor))
# ⚙️ [FIM: DOMÍNIO - NAMING - NORMALIZAR]


# ⚙️ [INÍCIO: DOMÍNIO - NAMING - SIMILARIDADE]
def similaridade(a: Any, b: Any) -> float:
    """Similaridade de Jaccard entre dois nomes (0 a 1), ja usada no dedup."""
    return description_similarity(str(a or ""), str(b or ""))


# O de/para palavra -> categoria NAO mora mais aqui: virou DADO (§P12), semeado na tabela
# `categoryKeywords` (`domain/seed.py`) e lido pela API. Este modulo guarda o que e CODIGO:
# normalizacao, rotulos, o de/para de banco por codigo e a FUNCAO PURA que casa as palavras
# recebidas por parametro. Assim corrigir uma palavra e mexer em UM lugar (o dado), e os dois
# lados (servidor Python e navegador TypeScript) leem a MESMA lista.

# payment_type_id (Mercado Pago) -> rotulo do lancamento (linguagem do app, nao da API).
TIPOS_DE_PAGAMENTO = {
    "account_money": "Saldo Mercado Pago",
    "credit_card": "Cartão de crédito",
    "debit_card": "Cartão de débito",
    "ticket": "Boleto",
    "bank_transfer": "Transferência/Pix",
    "atm": "Caixa eletrônico",
    "digital_wallet": "Carteira digital",
    "voucher": "Voucher",
}

# Meio de pagamento -> nome CURTO e legivel.
#
# Reune os codigos do Mercado Pago (`payment_method_id`) e os da Pluggy
# (`paymentData.paymentMethod`), para os dois provedores gerarem o MESMO rotulo. Antes o
# lancamento saia como "Transferência/Pix (pix)": o nome do meio de pagamento virava
# sufixo entre parenteses, repetindo o que o tipo ja dizia. O que o usuario quer ler e o
# nome da coisa ("Pix", "Boleto") — o detalhe tecnico fica no campo do provedor.
ROTULOS_DE_METODO = {
    "pix": "Pix",
    "account_money": "Saldo Mercado Pago",
    "bolbradesco": "Boleto",
    "pec": "Transferência bancária",
    "debel": "Débito automático",
    "diners": "Cartão Diners",
    "master": "Cartão Mastercard",
    "visa": "Cartão Visa",
    "amex": "Cartão Amex",
    "elo": "Cartão Elo",
    "hipercard": "Cartão Hipercard",
    # Meios que aparecem na Pluggy (Open Finance).
    "ted": "TED",
    "doc": "DOC",
    "boleto": "Boleto",
    "debito automatico": "Débito automático",
    "credit card": "Cartão de crédito",
    "debit card": "Cartão de débito",
}

# Codigo do banco (COMPE/ISPB, o `routingNumber` da Pluggy) -> nome da instituicao.
#
# A Pluggy nao entrega o NOME do banco da contraparte: entrega o codigo. Sem este de/para,
# uma transferencia entre contas proprias nao teria fator nenhum para persistir (§45) — e e
# justamente nesse caso que a instituicao e o fator util (o nome da pessoa e o titular).
BANCOS_POR_CODIGO = {
    "001": "Banco do Brasil",
    "003": "Banco da Amazônia",
    "004": "Banco do Nordeste",
    "021": "Banestes",
    "033": "Santander",
    "036": "Banco Bradesco BBI",
    "037": "Banpará",
    "041": "Banrisul",
    "047": "Banese",
    "070": "BRB",
    "077": "Inter",
    "085": "Cecred Ailos",
    "097": "Credisis",
    "104": "Caixa Econômica Federal",
    "121": "Agibank",
    "136": "Unicred",
    "197": "Stone",
    "208": "BTG Pactual",
    "212": "Banco Original",
    "218": "Banco BS2",
    "237": "Bradesco",
    "246": "Banco ABC Brasil",
    "260": "Nubank",
    "274": "Money Plus",
    "290": "PagBank",
    "299": "Banco Afinz",
    "323": "Mercado Pago",
    "336": "C6 Bank",
    "341": "Itaú",
    "356": "Banco Real",
    "364": "Gerencianet",
    "370": "Banco Mizuho",
    "376": "Banco J.P. Morgan",
    "380": "PicPay",
    "389": "Banco Mercantil",
    "399": "HSBC",
    "422": "Banco Safra",
    "453": "Banco Rural",
    "487": "Deutsche Bank",
    "623": "Banco Pan",
    "637": "Banco Sofisa",
    "655": "Votorantim",
    "707": "Daycoval",
    "745": "Citibank",
    "748": "Sicredi",
    "751": "Scotiabank",
    "756": "Sicoob",
}
# ⚙️ [FIM: DOMÍNIO - NAMING - SIMILARIDADE]


# ⚙️ [INÍCIO: DOMÍNIO - NAMING - INSTITUICAO POR CODIGO]
def instituicao_por_codigo(codigo: Any) -> str:
    """Codigo do banco -> nome conhecido (ou `""` quando nao esta no de/para)."""
    chave = str(codigo or "").strip()
    if not chave:
        return ""
    return BANCOS_POR_CODIGO.get(chave.zfill(3), "")
# ⚙️ [FIM: DOMÍNIO - NAMING - INSTITUICAO POR CODIGO]


# ⚙️ [INÍCIO: DOMÍNIO - NAMING - ROTULO DO METODO]
def rotulo_do_metodo(metodo: Any) -> str:
    """Meio de pagamento -> rotulo curto ("Pix", "TED", "Cartao Visa")."""
    return ROTULOS_DE_METODO.get(str(metodo or "").strip().lower(), "")


# Nome canonico da categoria padrao -> chave ESTAVEL (§48).
#
# O de/para de palavras-chave continua escrito com os nomes (legivel), mas a resolucao
# prefere a CHAVE — assim RENOMEAR a categoria padrao nao quebra o heuristico embutido.
# As regras do usuario nao dependem disto (apontam para o `id`).
CHAVE_POR_NOME = {
    "Moradia": "moradia",
    "Alimentação": "alimentacao",
    "Transporte": "transporte",
    "Saúde": "saude",
    "Educação": "educacao",
    "Lazer": "lazer",
    "Assinaturas": "assinaturas",
    "Salário": "salario",
    "Freelance": "freelance",
    "Investimentos": "investimentos",
    "Compras": "compras",
    "Impostos": "impostos",
    "Transferências": "transferencias",
}
# ⚙️ [FIM: DOMÍNIO - NAMING - ROTULO DO METODO]


# ⚙️ [INÍCIO: DOMÍNIO - NAMING - ID DA CATEGORIA]
def id_da_categoria(nome: str, categorias: list[dict[str, Any]]) -> str:
    """Nome canonico -> id da nossa categoria, preferindo a CHAVE estavel (§48)."""
    chave = CHAVE_POR_NOME.get(nome)
    if chave:
        for item in categorias:
            if str(item.get("categoryKey") or "") == chave:
                return str(item.get("id") or "")
    for item in categorias:
        if str(item.get("name")) == nome:
            return str(item.get("id") or "")
    return ""


# Chave estavel -> nome canonico (inverso). Serve para categorias anteriores a coluna
# `categoryKey` (sem chave): o dicionario aponta para a CHAVE, e a resolucao ainda encontra a
# categoria pelo NOME canonico.
NOME_POR_CHAVE = {chave: nome for nome, chave in CHAVE_POR_NOME.items()}
# ⚙️ [FIM: DOMÍNIO - NAMING - ID DA CATEGORIA]


# ⚙️ [INÍCIO: DOMÍNIO - NAMING - ID POR CHAVE]
def id_por_chave(chave: str, categorias: list[dict[str, Any]]) -> str:
    """Chave estavel da categoria -> `id` do usuario (ou `""`).

    Prefere `categoryKey`; sem ela (categoria antiga), cai no NOME canonico da chave — e assim
    renomear a categoria continua funcionando.
    """
    if not chave:
        return ""
    for item in categorias:
        if str(item.get("categoryKey") or "") == chave:
            return str(item.get("id") or "")
    nome = NOME_POR_CHAVE.get(chave, "")
    if nome:
        for item in categorias:
            if str(item.get("name")) == nome:
                return str(item.get("id") or "")
    return ""
# ⚙️ [FIM: DOMÍNIO - NAMING - ID POR CHAVE]


# ⚙️ [INÍCIO: DOMÍNIO - NAMING - TIPO COMPATIVEL]
def _tipo_compativel(valor: Any, tipo: str) -> bool:
    """O tipo da palavra/categoria vale para o lancamento? (`both` vale para os dois.)"""
    return str(valor or "both") in (tipo, "both")
# ⚙️ [FIM: DOMÍNIO - NAMING - TIPO COMPATIVEL]


# ⚙️ [INÍCIO: DOMÍNIO - NAMING - TERMO CASA]
def _termo_casa(termo: str, texto: str) -> bool:
    """O termo aparece no texto como PALAVRA (fronteira), nao no meio de outra palavra.

    "das" nao casa "vendas"; "gas" nao casa "gasolina"; "mercado" casa em "mercado livre"
    (mas o termo especifico tem prioridade menor e decide antes). O texto ja vem normalizado.
    """
    if not termo or not texto:
        return False
    padrao = rf"(?<![a-z0-9]){re.escape(termo)}(?![a-z0-9])"
    return re.search(padrao, texto) is not None
# ⚙️ [FIM: DOMÍNIO - NAMING - TERMO CASA]


# ⚙️ [INÍCIO: DOMÍNIO - NAMING - PALAVRAS CHAVE]
def palavras_chave(db: Session) -> list[dict[str, Any]]:
    """Dicionario do banco, ordenado por `priority` (menor primeiro = mais prioritario)."""
    consulta = select(CategoryKeyword).order_by(CategoryKeyword.priority)
    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]
# ⚙️ [FIM: DOMÍNIO - NAMING - PALAVRAS CHAVE]


# ⚙️ [INÍCIO: DOMÍNIO - NAMING - CATEGORIA POR PALAVRA CHAVE]
def categoria_por_palavra_chave(
    palavras: list[dict[str, Any]],
    descricao: str | None,
    tipo: str,
    categorias: list[dict[str, Any]],
) -> str:
    """Descricao -> id da nossa categoria, pelo dicionario SEMEADO (ou `""`).

    FUNCAO PURA: recebe as linhas (`palavras`) e as categorias; nao toca banco. A ordem e a
    `priority` (menor primeiro), entao "mercado livre" decide antes de "mercado". A palavra e a
    categoria precisam ser compativeis com o `tipo` do lancamento.
    """
    texto = normalizar(descricao)
    if not texto:
        return ""

    for palavra in sorted(palavras, key=lambda linha: int(linha.get("priority") or 0)):
        if not palavra.get("active", True):
            continue
        if not _tipo_compativel(palavra.get("type"), tipo):
            continue
        termo = str(palavra.get("term") or "")
        if not _termo_casa(termo, texto):
            continue
        alvo = id_por_chave(str(palavra.get("categoryKey") or ""), categorias)
        if not alvo:
            continue
        categoria = next((item for item in categorias if str(item.get("id")) == alvo), None)
        if categoria is not None and not _tipo_compativel(categoria.get("type"), tipo):
            continue
        return alvo
    return ""
# ⚙️ [FIM: DOMÍNIO - NAMING - CATEGORIA POR PALAVRA CHAVE]


# ⚙️ [INÍCIO: DOMÍNIO - NAMING - PRIMEIRA DO TIPO]
def primeira_do_tipo(tipo: str, categorias: list[dict[str, Any]]) -> str:
    """Primeira categoria compativel com o tipo — `categoryId` e obrigatorio no banco."""
    for item in categorias:
        if str(item.get("type")) in (tipo, "both"):
            return str(item.get("id") or "")
    return ""
# ⚙️ [FIM: DOMÍNIO - NAMING - PRIMEIRA DO TIPO]


# ⚙️ [INÍCIO: DOMÍNIO - NAMING - CATEGORIA DE FALLBACK]
def categoria_de_fallback(
    palavras: list[dict[str, Any]],
    descricao: str | None,
    tipo: str,
    categorias: list[dict[str, Any]],
) -> str:
    """Palavra-chave quando casar; senao a primeira categoria do tipo (nunca vazio)."""
    return categoria_por_palavra_chave(palavras, descricao, tipo, categorias) or primeira_do_tipo(
        tipo, categorias
    )
# ⚙️ [FIM: DOMÍNIO - NAMING - CATEGORIA DE FALLBACK]



# ⚙️ [FIM: DOMÍNIO - NAMING]
