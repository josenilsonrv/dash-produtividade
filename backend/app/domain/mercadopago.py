# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO]
"""Mapeamento dos dados do Mercado Pago para o nosso contrato (puro e testavel).

O Mercado Pago devolve valor COM sinal (debito negativo) e data em ISO com hora; o nosso
contrato usa `type` + valor positivo e `date` como `YYYY-MM-DD`. A traducao fica aqui,
isolada da rede — por isso da para testar o mapeamento sem tocar na API.

Idempotencia: cada movimentacao guarda o id do Mercado Pago em `externalId`, que e o
primeiro nivel do dedup (§43). Rodar a sincronizacao de novo nao duplica o extrato.
"""
from __future__ import annotations

from typing import Any

from .categorization import FONTE_MERCADOPAGO, contraparte, contrapartes_unicas
from .installments import dividir_em_parcelas
from .naming import (
    LIMITE_DA_DESCRICAO,  # reexportado: quem ja importa daqui continua funcionando
    ROTULOS_DE_METODO,
    TIPOS_DE_PAGAMENTO,
    categoria_de_fallback,
    texto_limpo as _texto_limpo,
)
from .provenance import TAG_TRANSFERENCIA_INTERNA


PALETA = ["#0ea5e9", "#22c55e", "#f97316", "#8b5cf6", "#ec4899", "#facc15"]
COR_MERCADO_PAGO = "#0ea5e9"

# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - NOME DO ITEM]
def nome_do_item(pagamento: dict[str, Any]) -> str:
    """Nome do item/estabelecimento de `additional_info`, quando o provedor manda.

    E o melhor rotulo que existe: "Uber do Brasil", "Posto Ipiranga" — em vez do generico
    "Cartão de crédito (master)". Com varios itens, usa o primeiro (o lancamento guarda um
    nome so) e, se o provedor nao trouxer, devolve vazio para o chamador tentar o resto.
    """
    info = pagamento.get("additional_info")
    if not isinstance(info, dict):
        return ""

    itens = info.get("items")
    if isinstance(itens, list):
        for item in itens:
            if isinstance(item, dict):
                texto = _texto_limpo(item.get("title") or item.get("description"))
                if texto:
                    return texto
    return ""
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - NOME DO ITEM]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - NOME DE PESSOA]
def _nome_de_pessoa(objeto: Any) -> str:
    """Nome de pessoa do pagador/recebedor, quando o provedor manda o objeto inteiro."""
    if not isinstance(objeto, dict):
        return ""
    completo = " ".join(
        parte
        for parte in (
            str(objeto.get("first_name") or "").strip(),
            str(objeto.get("last_name") or "").strip(),
        )
        if parte
    )
    return _texto_limpo(completo or objeto.get("name") or objeto.get("email") or "")
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - NOME DE PESSOA]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - INSTITUICAO DO PAGAMENTO]
def _instituicao_do_pagamento(pagamento: dict[str, Any]) -> str:
    """Nome do banco da contraparte, quando o Mercado Pago expoe (Pix/transferencia)."""
    interacao = pagamento.get("point_of_interaction")
    if not isinstance(interacao, dict):
        return ""
    dados = interacao.get("transaction_data")
    if not isinstance(dados, dict):
        return ""
    banco = dados.get("bank_info")
    if not isinstance(banco, dict):
        return ""
    for lado in ("collector", "payer"):
        info = banco.get(lado)
        if isinstance(info, dict):
            nome = _texto_limpo(
                info.get("financial_institution") or info.get("bank_name") or ""
            )
            if nome:
                return nome
    return ""
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - INSTITUICAO DO PAGAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - CONTRAPARTES DO PAGAMENTO]
def contrapartes_do_pagamento(
    pagamento: dict[str, Any], user_id: str
) -> list[dict[str, Any]]:
    """Fatores de contraparte do pagamento (§45), no contrato canonico.

    - **estabelecimento** (`merchant`): o nome do item/estabelecimento, quando existe;
    - **pessoa** (`person`): o nome do "outro lado" (pagador/recebedor);
    - **instituicao** (`institution`): o banco da contraparte — usado nas transferencias
      entre contas do PROPRIO usuario, onde o nome e o do titular e nao discrimina nada.

    Sem nenhum campo estruturado, sai um fator `unknown` com a legenda (confianca baixa):
    a persistencia continua possivel, so sinalizada para a interface avisar.
    """
    fatores: list[dict[str, Any] | None] = [
        contraparte("merchant", nome_do_item(pagamento), source=FONTE_MERCADOPAGO)
    ]

    if eh_transferencia_interna(pagamento, user_id):
        # O nome aqui e o do dono da conta (Pix para outro banco, carga da carteira): o que
        # ajuda a categorizar e a INSTITUICAO, nao a pessoa.
        fatores.append(
            contraparte(
                "institution",
                _instituicao_do_pagamento(pagamento),
                source=FONTE_MERCADOPAGO,
                confidence="low",
            )
        )
    elif direcao_do_pagamento(pagamento, user_id) == "expense":
        fatores.append(
            contraparte(
                "person",
                _nome_de_pessoa(pagamento.get("collector")),
                id=id_do_coletor(pagamento),
                source=FONTE_MERCADOPAGO,
            )
        )
    else:
        fatores.append(
            contraparte(
                "person",
                _nome_de_pessoa(pagamento.get("payer"))
                or _nome_de_pessoa(pagamento.get("collector")),
                id=id_do_pagador(pagamento) or id_do_coletor(pagamento),
                source=FONTE_MERCADOPAGO,
            )
        )

    encontrados = contrapartes_unicas(fatores)
    if encontrados:
        return encontrados

    return contrapartes_unicas(
        [
            contraparte(
                "unknown",
                descricao_do_pagamento(pagamento),
                source=FONTE_MERCADOPAGO,
                confidence="low",
            )
        ]
    )


# Pagamentos que NAO entram no extrato: nao aconteceram, foram desfeitos ou estao em disputa.
# Tudo o MAIS entra PAGO/RECEBIDO (§58) — inclusive o que o provedor ainda marca como
# `pending`/`in_process`/`authorized`: a linha do extrato e o registro de algo que ACONTECEU e a
# "captura" nao segura a contabilizacao (ver `status_do_pagamento`).
STATUS_IGNORADOS = {"rejected", "cancelled", "refunded", "charged_back", "in_mediation"}
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - CONTRAPARTES DO PAGAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - DATA ISO PARA DATE]
def data_iso_para_date(valor: str | None) -> str:
    """`2026-07-23T00:00:00.000-03:00` -> `2026-07-23` (o nosso contrato guarda so a data)."""
    return (valor or "")[:10]
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - DATA ISO PARA DATE]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - INSTANTE DO PAGAMENTO]
def instante_do_pagamento(pagamento: dict[str, Any]) -> str:
    """ISO do momento da transacao: aprovacao, criacao ou ultima atualizacao.

    `date_approved` e quando o dinheiro andou de verdade; sem ele, a criacao e, na falta das
    duas, a ultima atualizacao (pagamento ainda em processo). Vazio quando o provedor nao manda
    nenhuma das tres.
    """
    return str(
        pagamento.get("date_approved")
        or pagamento.get("date_created")
        or pagamento.get("date_last_updated")
        or ""
    ).strip()
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - INSTANTE DO PAGAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - DATA ISO PARA OCORRENCIA]
def data_iso_para_ocorrencia(valor: str | None) -> str:
    """ISO original do provedor, **preservando a hora** (`occurredAt` do lancamento).

    Diferente de `data_iso_para_date`, que guarda so o dia, este campo existe para o Historico
    de Importacoes mostrar o instante exato. Ausente/vazio -> `""` (a tela mostra "—").
    """
    return str(valor or "").strip()[:32]
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - DATA ISO PARA OCORRENCIA]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - EXTERNAL ID DO USUARIO]
def external_id_do_usuario(user_id: str) -> str:
    """Id da conta sincronizada: `mp:<id do usuario no Mercado Pago>`.

    O prefixo evita colisao com ids de outros provedores de sincronizacao (ex.: Pluggy).
    """
    return f"mp:{user_id}"
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - EXTERNAL ID DO USUARIO]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - EXTERNAL ID DO PAGAMENTO]
def external_id_do_pagamento(pagamento: dict[str, Any]) -> str:
    """Id do pagamento no nosso banco: `mp-<id>` (o id do Mercado Pago e numerico)."""
    return f"mp-{pagamento.get('id')}"
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - EXTERNAL ID DO PAGAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - VALOR DO PAGAMENTO]
def valor_do_pagamento(pagamento: dict[str, Any]) -> float:
    """Valor liquido do pagamento (bruto menos estornado), sempre positivo."""
    bruto = float(pagamento.get("transaction_amount") or 0)
    estornado = float(pagamento.get("transaction_amount_refunded") or 0)
    return round(bruto - estornado, 2)
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - VALOR DO PAGAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - STATUS DO PAGAMENTO]
def status_do_pagamento(status: str | None) -> str | None:
    """Status do nosso `Transaction`: `paid`, ou `None` quando o pagamento NAO deve ser importado.

    §58: o que veio de SINCRONIZACAO entra PAGO/RECEBIDO. O `pending`/`in_process`/`authorized` do
    provedor (pagamento ainda nao capturado) NAO segura a contabilizacao — antes o lancamento ficava
    "Pendente" para sempre: fora das Despesas (`conta_como_despesa` exige pago ou cartao) e fora do
    saldo, mesmo com o dinheiro ja tratado. Rejeitado/cancelado/estornado/em disputa ficam de fora.

    O unico `pendente` que resta e o das PARCELAS FUTURAS de uma compra parcelada
    (`transacoes_do_pagamento`): ali o dinheiro realmente ainda nao saiu.
    """
    chave = (status or "").strip().lower()
    if chave in STATUS_IGNORADOS:
        return None
    return "paid"
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - STATUS DO PAGAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - DESCRICAO DO PAGAMENTO]
def descricao_do_pagamento(pagamento: dict[str, Any]) -> str:
    """Nome do lancamento, do mais informativo para o mais generico.

    1. o **nome do item/estabelecimento** (`additional_info.items[].title`) — "Uber do Brasil";
    2. a **descricao** que o provedor mandou;
    3. um **rotulo curto do meio de pagamento** ("Pix", "Boleto", "Cartão de crédito");
    4. "Mercado Pago".

    O nome do meio de pagamento NAO entra mais como sufixo entre parenteses: o tipo de
    pagamento ja identifica o lancamento, e o titulo fica legivel.
    """
    texto = nome_do_item(pagamento) or _texto_limpo(pagamento.get("description"))
    if texto:
        return texto

    metodo = str(pagamento.get("payment_method_id") or "").strip().lower()
    if metodo in ROTULOS_DE_METODO:
        return ROTULOS_DE_METODO[metodo]

    tipo = TIPOS_DE_PAGAMENTO.get(str(pagamento.get("payment_type_id") or "").strip().lower())
    return tipo or "Mercado Pago"
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - DESCRICAO DO PAGAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - ID DO COLETOR]
def id_do_coletor(pagamento: dict[str, Any]) -> str:
    """Id de quem RECEBEU o pagamento.

    O Mercado Pago ora devolve `collector` como objeto (`{"id": ...}`), ora como id simples, e
    o detalhe do pagamento usa `collector_id` — aceitamos as tres formas para a direcao nao
    depender do formato da resposta.
    """
    coletor = pagamento.get("collector")
    if isinstance(coletor, dict):
        return str(coletor.get("id") or "")
    if coletor not in (None, ""):
        return str(coletor)
    return str(pagamento.get("collector_id") or "")
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - ID DO COLETOR]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - ID DO PAGADOR]
def id_do_pagador(pagamento: dict[str, Any]) -> str:
    """Id de quem PAGOU.

    Atencao: no `payments/search` o pagador nem sempre vem no campo plano `payer_id` — em
    `partition_transfer` (repasse de pagamento) ele vem só dentro do objeto `payer`. Ler os
    dois evita classificar entrada de dinheiro como despesa.
    """
    direto = pagamento.get("payer_id")
    if direto not in (None, ""):
        return str(direto)
    pagador = pagamento.get("payer")
    if isinstance(pagador, dict):
        return str(pagador.get("id") or "")
    return str(pagador or "")
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - ID DO PAGADOR]


# Nomes das PARTICOES de dinheiro do Mercado Pago: o SALDO da conta e os POTES (os "cofrinhos"
# do proprio app do MP). O dinheiro anda entre eles sem sair do titular — por isso nao e receita
# nem despesa.
PARTICAO_SALDO = "available"
PARTICAO_POTE = "available_for_pots"


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - MOVIMENTACAO DE POTE]
def movimentacao_de_pote(pagamento: dict[str, Any]) -> str | None:
    """`"aporte"`, `"resgate"` ou `None` — dinheiro entre o SALDO e um POTE do Mercado Pago.

    O MP registra essa ida e volta como um pagamento `partition_transfer` em que o PAGADOR e o
    RECEBEDOR sao o MESMO titular: ler por papel nao decide nada (caia no default `expense`, e
    um RESGATE virava saida de dinheiro). Quem decide e a PONTA, em `amounts`:

    - a origem vem em `amounts.payer.transaction_source.sources[].partitions[].partition`;
    - o destino vem em `amounts.collector.transaction_destination.fund_partition`.

    `available` e o SALDO da conta; `available_for_pots` e o POTE. Devolve `"aporte"` quando o
    dinheiro SAI do saldo e vai para o pote, `"resgate"` no caminho de volta e `None` quando nao
    e movimentacao de pote (pagamento comum, ou resposta antiga sem `amounts`).
    """
    amounts = pagamento.get("amounts")
    if not isinstance(amounts, dict):
        return None

    coletor = amounts.get("collector")
    destino_info = coletor.get("transaction_destination") if isinstance(coletor, dict) else None
    destino = (
        str(destino_info.get("fund_partition") or "").strip().lower()
        if isinstance(destino_info, dict)
        else ""
    )

    origem = ""
    pagador = amounts.get("payer")
    fonte_info = pagador.get("transaction_source") if isinstance(pagador, dict) else None
    fontes = fonte_info.get("sources") if isinstance(fonte_info, dict) else None
    for fonte in fontes if isinstance(fontes, list) else []:
        particoes = fonte.get("partitions") if isinstance(fonte, dict) else None
        for particao in particoes if isinstance(particoes, list) else []:
            if isinstance(particao, dict) and particao.get("partition"):
                origem = str(particao.get("partition")).strip().lower()
                break
        if origem:
            break

    if origem == PARTICAO_SALDO and destino == PARTICAO_POTE:
        return "aporte"
    if origem == PARTICAO_POTE and destino == PARTICAO_SALDO:
        return "resgate"
    return None
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - MOVIMENTACAO DE POTE]



# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - DIRECAO DO PAGAMENTO]
def direcao_do_pagamento(pagamento: dict[str, Any], user_id: str) -> str:
    """Receita ou despesa: compara o pagador e o recebedor com o NOSSO usuario.

    No Mercado Pago o valor vem sempre positivo; quem diz a direcao e o papel do usuario:

    - somos o **recebedor** (`collector`) e nao o pagador -> entrada;
    - somos o **pagador** -> saida;
    - existe pagador e NAO somos nos (caso dos `partition_transfer`, em que o recebedor nao
      vem no resultado) -> entrada.
    """
    # MOVIMENTACAO DE POTE (saldo <-> cofrinho do MP): pagador e recebedor sao o MESMO titular,
    # entao ler por papel cairia no default (`expense`) — e um RESGATE viraria saida de dinheiro.
    # Quem decide e a ponta: saiu do saldo (`aporte`) = `expense`; voltou para o saldo (`resgate`)
    # = `income`. E isso que faz a regra de transferencia (§47) montar as pontas certas.
    pote = movimentacao_de_pote(pagamento)
    if pote == "aporte":
        return "expense"
    if pote == "resgate":
        return "income"

    coletor = id_do_coletor(pagamento)
    pagador = id_do_pagador(pagamento)

    if coletor and coletor == user_id and pagador != user_id:
        return "income"
    if pagador and pagador == user_id and coletor != user_id:
        return "expense"
    if pagador and pagador != user_id:
        return "income"
    return "expense"
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - DIRECAO DO PAGAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - COR PARA]
def cor_para(chave: str) -> str:
    return PALETA[sum(ord(caractere) for caractere in chave) % len(PALETA)]
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - COR PARA]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - CATEGORIA POR NOME]
def categoria_por_nome(
    palavras: list[dict[str, Any]],
    descricao: str | None,
    tipo: str,
    categorias: list[dict[str, Any]],
) -> str:
    """Descricao do movimento -> id da nossa categoria (fallback compartilhado).

    Procura uma palavra conhecida no TEXTO usando o dicionario SEMEADO (`palavras`, lido do
    banco); sem correspondencia, cai na primeira categoria do mesmo tipo (despesa ou receita),
    porque `categoryId` e obrigatorio no nosso banco. A lista e a MESMA do Open Finance.
    """
    return categoria_de_fallback(palavras, descricao, tipo, categorias)



# Nome da categoria usada para movimentacao entre contas do proprio usuario. E uma categoria
# NORMAL (pode ser renomeada/reclassificada/excluida) — existe para marcar a transferencia sem
# inventar um tipo novo, deixando o usuario reclassificar depois.
CATEGORIA_TRANSFERENCIA = "Transferências"
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - CATEGORIA POR NOME]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - EH TRANSFERENCIA INTERNA]
def eh_transferencia_interna(pagamento: dict[str, Any], user_id: str) -> bool:
    """Movimentacao entre contas do proprio usuario (nao e receita nem despesa).

    Tres sinais que a API oferece:

    - movimentacao entre o SALDO e um POTE do MP (`partition_transfer` com pagador = recebedor):
      o dinheiro so muda de lugar dentro do MP (aporte/resgate);
    - `operation_type == "money_transfer"`: transferencia entre contas Mercado Pago;
    - Pix **recebido** de banco (`bank_transfer`): e assim que a carteira e carregada a partir
      de outra conta. Como o app nao tem a conta de origem para montar uma transferencia de
      verdade, o lancamento entra com a categoria "Transferencias", que o usuario pode trocar.
    """
    # Saldo <-> POTE do MP (cofrinhos do proprio titular): tambem e movimentacao interna.
    if movimentacao_de_pote(pagamento) is not None:
        return True
    operacao = str(pagamento.get("operation_type") or "").strip().lower()
    if operacao == "money_transfer":
        return True
    tipo = str(pagamento.get("payment_type_id") or "").strip().lower()
    return tipo == "bank_transfer" and direcao_do_pagamento(pagamento, user_id) == "income"
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - EH TRANSFERENCIA INTERNA]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - MAPEAR CONTA]
def mapear_conta(user_id: str, workspace_id: str) -> dict[str, Any]:
    """Conta do Mercado Pago -> campos do nosso `Account` (sem `id` e **sem saldo**).

    O saldo NAO vem da API: os endpoints de conta (`/users/{id}/mercadopago_account/...`)
    sao recusados para a maioria das aplicacoes. Quem define o saldo e a sincronizacao, a
    partir das movimentacoes importadas.

    `balance` fica FORA de proposito: estes campos sao aplicados em TODA sincronizacao
    (`setattr` na conta existente), e um `balance: 0` aqui ZERAVA o saldo a cada sync — o
    recalculo vinha depois e, se aquela etapa falhasse, o zero ficava gravado. Na criacao, o
    default da coluna (`Account.balance`) cuida disso.
    """
    return {
        "workspaceId": workspace_id,
        "name": "Mercado Pago",
        "institution": "Mercado Pago",
        "type": "checking",
        "color": COR_MERCADO_PAGO,
        "icon": "wallet",
        "currency": "BRL",
        "externalId": external_id_do_usuario(user_id),
    }
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - MAPEAR CONTA]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - MAPEAR PAGAMENTO]
def mapear_pagamento(
    pagamento: dict[str, Any],
    *,
    workspace_id: str,
    account_id: str,
    category_id: str,
    user_id: str,
    counterparties: list[dict[str, Any]] | None = None,
    category_source: str = "",
) -> dict[str, Any]:
    """Pagamento do Mercado Pago -> campos do nosso `Transaction`.

    O `externalId` (`mp-<id>`) e o que torna a sincronizacao idempotente.

    `cardId` continua `None` de proposito: o saldo da conta do Mercado Pago e a soma das
    movimentacoes, entao marcar a compra num cartao contaria a mesma despesa duas vezes.

    Movimentacao entre contas do PROPRIO usuario NAO vira `transfer`: o outro lado e um banco
    externo que o app nao conhece (ponta unica, §47). Sem as duas pontas nao ha como anular a
    entrada/saida, entao o lancamento entra como receita/despesa com a categoria
    "Transferências" — identificavel pelo usuario e reclassificavel. `transfer` fica para
    quando as DUAS pontas forem conhecidas (pareamento, `transferGroupId`).
    """
    return {
        "workspaceId": workspace_id,
        "type": direcao_do_pagamento(pagamento, user_id),
        "description": descricao_do_pagamento(pagamento),
        # §53: a legenda ORIGINAL do provedor fica guardada. O usuario pode reescrever o titulo
        # a vontade; o nome de origem nao se perde (serve para exibir e para o "Restaurar").
        "originalDescription": descricao_do_pagamento(pagamento),
        "amount": valor_do_pagamento(pagamento),
        # `date_approved` e quando o dinheiro andou de verdade; sem ele, a criacao e, na
        # falta das duas, a ultima atualizacao (pagamento ainda em processo).
        "date": data_iso_para_date(instante_do_pagamento(pagamento)),
        # A HORA original vai junto: `date` continua sendo o DIA (contrato de negocio) e o
        # Historico de Importacoes mostra o instante exato da transacao.
        "occurredAt": data_iso_para_ocorrencia(instante_do_pagamento(pagamento)),
        "categoryId": category_id,
        "accountId": account_id,
        "toAccountId": None,
        "cardId": None,
        "status": status_do_pagamento(pagamento.get("status")) or "paid",
        "externalId": external_id_do_pagamento(pagamento),
        # §47: a transferencia entre contas do PROPRIO titular leva a marca que deixa o TIPO
        # ajustavel depois — a ponta unica entra como receita/despesa por falta da outra conta.
        "tags": ["importado"]
        + ([TAG_TRANSFERENCIA_INTERNA] if eh_transferencia_interna(pagamento, user_id) else []),
        "isFixed": False,
        "counterparties": counterparties or [],
        "categorySource": category_source,
        # Trilha de ponta a ponta (§46): a origem do lancamento.
        "source": "mercadopago",
        "reconciled": False,
    }
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - MAPEAR PAGAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - PARCELAS DO PAGAMENTO]
def parcelas_do_pagamento(pagamento: dict[str, Any], data_base: str) -> list[dict[str, Any]]:
    """Divide um pagamento parcelado em parcelas (compra em 12x -> 12 lancamentos).

    O Mercado Pago devolve `installments` (quantidade) e `installment_amount` (valor da
    parcela). Sem isso, uma compra em 12x entrava como UMA despesa no mes da compra: o
    extrato ficava "achatado" (todo o gasto num mes so) e a tela de Parcelamentos nao via
    nada. Aqui cada parcela vira um lancamento ligado pelo mesmo `installmentGroup`.

    A soma das parcelas e SEMPRE igual ao total pago: a diferenca de arredondamento vai para
    a ultima parcela. Quando o provedor nao informa a quantidade, devolve lista vazia (o
    chamador segue com o lancamento unico).

    Devolve `[{numero, total, valor, data}]`, com as datas mes a mes a partir de `data_base`.
    """
    try:
        total = int(pagamento.get("installments") or 1)
    except (TypeError, ValueError):
        total = 1

    if total <= 1 or not data_base:
        return []

    valor_total = valor_do_pagamento(pagamento)
    if valor_total <= 0:
        return []

    try:
        valor_da_parcela = round(float(pagamento.get("installment_amount") or 0), 2)
    except (TypeError, ValueError):
        valor_da_parcela = 0.0

    # A DIVISAO e' do dominio de parcelas (FONTE UNICA, `installments.dividir_em_parcelas`): aqui
    # so' traduzimos o pagamento do provedor para o formato comum `[{numero, total, valor, data}]`.
    return dividir_em_parcelas(valor_total, total, data_base, valor_da_parcela)
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - PARCELAS DO PAGAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - TRANSACOES DO PAGAMENTO]
def transacoes_do_pagamento(
    pagamento: dict[str, Any],
    *,
    workspace_id: str,
    account_id: str,
    category_id: str,
    user_id: str,
    hoje: str,
    counterparties: list[dict[str, Any]] | None = None,
    category_source: str = "",
) -> list[dict[str, Any]]:
    """Pagamento do Mercado Pago -> lancamentos a inserir (um, ou um por parcela).

    Compra parcelada vira um lancamento por parcela, todos com o mesmo `installmentGroup`
    (o `externalId` do pagamento) e com `installmentNumber/installmentTotal` — exatamente o
    formato que a tela de Parcelamentos e o indicador "Parcelamentos Futuros" leem.

    A parcela cujo mes ja chegou entra como PAGA e as futuras como PENDENTES: e o que faz o
    saldo refletir o que ja saiu, e nao a compra inteira de uma vez.
    """
    unico = mapear_pagamento(
        pagamento,
        workspace_id=workspace_id,
        account_id=account_id,
        category_id=category_id,
        user_id=user_id,
        counterparties=counterparties,
        category_source=category_source,
    )
    base_external_id = str(unico["externalId"])

    parcelas = parcelas_do_pagamento(pagamento, str(unico["date"]))
    if not parcelas:
        return [unico]

    return [
        {
            **unico,
            "description": f"{unico['description']} - Parcela {parcela['numero']}/{parcela['total']}",
            "amount": parcela["valor"],
            "date": parcela["data"],
            "status": "paid" if parcela["data"] <= hoje else "pending",
            "externalId": f"{base_external_id}-{parcela['numero']}",
            "installmentGroup": base_external_id,
            "installmentNumber": parcela["numero"],
            "installmentTotal": parcela["total"],
        }
        for parcela in parcelas
    ]
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - TRANSACOES DO PAGAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - MERCADOPAGO - TRANSFERENCIA DE POTE]
def virar_transferencia_de_pote(
    item: dict[str, Any], pagamento: dict[str, Any], conta_pote_id: str
) -> dict[str, Any]:
    """Movimentacao de pote com a CONTA DO POTE conhecida -> TRANSFERENCIA das DUAS pontas (§60).

    Sem `conta_pote_id` o item volta como veio (PONTA UNICA: receita/despesa com o tipo do provedor).
    Com ele, o dinheiro passa a ser o que realmente e': **APORTE** sai do saldo e entra no pote
    (`saldo -> pote`) e **RESGATE** faz o caminho de volta (`pote -> saldo`) — nas duas, uma
    `transfer` NEUTRA no resultado que MOVE O SALDO das duas contas. A descricao, o `externalId`
    (`mp-<id>`) e a tag de transferencia interna NAO mudam: idempotencia e rastro seguem iguais.
    """
    sentido = movimentacao_de_pote(pagamento)
    if sentido is None or not conta_pote_id:
        return item
    conta_saldo = str(item.get("accountId") or "")
    if sentido == "aporte":
        item["accountId"] = conta_saldo
        item["toAccountId"] = conta_pote_id
    else:  # resgate: o pote e' a origem e a conta do provedor e' o destino
        item["accountId"] = conta_pote_id
        item["toAccountId"] = conta_saldo
    item["type"] = "transfer"
    return item
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO - TRANSFERENCIA DE POTE]
# ⚙️ [FIM: DOMÍNIO - MERCADOPAGO]
