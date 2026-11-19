# 🔄 [INÍCIO: SERVIÇO - REALTIME]
"""Canal de tempo real (WebSocket) para as telas abertas.

O canal **nao carrega dado financeiro**: manda apenas um aviso curto ("isto mudou") e o
frontend recarrega pela API. Assim a autorizacao continua num unico lugar — as rotas HTTP,
com as regras de dono/workspace — e o WebSocket nao vira uma segunda superficie de dados.

Desde o F4 o aviso tambem NOMEIA o evento de dominio (`event`/`action`, ex.:
`transaction.created`), em campos aditivos: continua sendo um aviso, nunca o dado em si.

As conexoes ficam em memoria, o que basta para um servico unico (Render). Com mais de uma
instancia, o mesmo `publicar` passaria a ir para um Redis pub/sub, sem mudar os chamadores.
"""
from __future__ import annotations

import asyncio
import logging
from typing import Any, Sequence

from fastapi import WebSocket

logger = logging.getLogger(__name__)

# ============ o que cada escrita afeta ============

# A chave e o primeiro segmento depois de `/api/`; o valor sao as colecoes que o frontend deve
# recarregar. Escritas que mexem em mais de uma colecao aparecem aqui explicitamente (ex.:
# lancamento ajusta saldo de conta) e `*` significa "recarregue tudo".
RECURSOS_POR_PREFIXO: dict[str, tuple[str, ...]] = {
    "transactions": ("transactions", "accounts"),
    "cardStatementPayments": ("cardStatementPayments", "transactions", "cards"),
    "statements": ("cardStatementPayments", "transactions", "cards"),
    "imports": ("transactions", "accounts", "importJobs"),
    "goals": ("goals", "goalMovements", "accounts", "notifications"),
    "recurrences": ("recurrenceRules", "transactions"),
    "inventory": ("inventoryProducts", "inventoryMovements"),
    "openfinance": ("accounts", "cards", "transactions", "openFinanceConnections"),
    "mercadopago": ("accounts", "cards", "transactions", "importJobs"),
    # Ajuste de lastro (§61): cria lancamento de "Ajuste de saldo" e mexe no saldo das contas.
    "lastro": ("transactions", "accounts"),
    # Conciliacao (§44): cada acao muda o lancamento (tipo/conta/categoria/pontas), o saldo das
    # contas e, no descartar, o proprio lote. Sem esta entrada o aviso sairia como "conciliation",
    # que nenhuma colecao do front escuta — e a fila de outra aba ficava velha ate um F5.
    "conciliation": ("transactions", "accounts", "importJobs"),
    "workspaces": ("*",),  # remover a empresa apaga dados de varios recursos
    "admin": ("*",),  # reset/restauracao mexem em tudo
    "bootstrap": ("*",),  # primeiro acesso adota o acervo sem dono
}

# Endpoints publicos que publicam POR CONTA PROPRIA (sabem o dono e nao tem usuario logado).
# Sem esta excecao, o aviso do webhook cairia no canal anonimo e ninguem veria.
CAMINHOS_QUE_PUBLICAM_SOZINHOS = {
    "/api/mercadopago/webhook",
}


# 🔄 [INÍCIO: SERVIÇO - REALTIME - RECURSOS DO CAMINHO]
def recursos_do_caminho(caminho: str) -> tuple[str, ...]:
    """Recursos afetados por uma escrita, a partir do caminho da API.

    Sem correspondencia especifica, assume que o recurso e o proprio nome do caminho — e o que
    cobre, de uma vez, todos os recursos do CRUD generico (categorias, contas, cartoes, metas
    de gasto, patrimonio, etc.). Assim, um recurso novo ja nasce com tempo real.
    """
    if caminho in CAMINHOS_QUE_PUBLICAM_SOZINHOS:
        return ()

    partes = [parte for parte in caminho.split("/") if parte]
    if len(partes) < 2 or partes[0] != "api" or partes[1] == "ws":
        return ()

    primeiro = partes[1]
    return RECURSOS_POR_PREFIXO.get(primeiro, (primeiro,))



# ============ F4: eventos de dominio (nome do que mudou) ============
#
# O aviso continua sendo "isto mudou" (`type` + `resources`) — o que entra agora e o NOME do evento
# (`event`) e a acao (`action`), em campos ADITIVOS: o frontend atual so olha `type` e recarrega as
# colecoes de `resources`, entao nada quebra (decisao 12A).
#
# O nome e derivado do CAMINHO + METODO pelo middleware (item 4.2 do P3): assim nenhum router novo
# precisa lembrar de publicar, e o vocabulario fica num unico lugar.

# Metodo de escrita -> acao. MESMO vocabulario da auditoria (`services/audit.py` importa daqui).
ACOES_POR_METODO: dict[str, str] = {
    "POST": "create",
    "PUT": "replace",
    "PATCH": "update",
    "DELETE": "delete",
}
METODOS_DE_ESCRITA = frozenset(ACOES_POR_METODO)

# Sufixo do nome do evento por metodo (POST cria, PUT/PATCH altera, DELETE apaga).
SUFIXOS_POR_METODO: dict[str, str] = {
    "POST": "created",
    "PUT": "updated",
    "PATCH": "updated",
    "DELETE": "deleted",
}

# Endpoints cujo SIGNIFICADO nao e "criou/alterou/apagou o proprio recurso": o nome do evento e
# especifico. Chave: (metodo, recurso, ULTIMO segmento do caminho) — o ultimo segmento e estavel
# para sub-recursos (`/api/transactions/{id}/reconciliation` -> "reconciliation").
EVENTOS_ESPECIAIS: dict[tuple[str, str, str], str] = {
    # Pagar a fatura NAO cria um "statement": registra o PAGAMENTO de um ciclo.
    ("POST", "statements", "pay"): "statement.paid",
    # Conciliacao de um lancamento e uma alteracao com nome proprio (§44).
    ("PATCH", "transactions", "reconciliation"): "transaction.reconciled",
}

# Rotas de PREVIA/analise: respondem 2xx mas NAO gravam nada, entao nao tem evento de dominio.
ROTAS_SEM_EVENTO: frozenset[str] = frozenset(
    {
        "/api/imports/pdf",
        "/api/imports/pdf/analisar",
    }
)
# 🔄 [FIM: SERVIÇO - REALTIME - RECURSOS DO CAMINHO]


# 🔄 [INÍCIO: SERVIÇO - REALTIME - SINGULAR]
def _singular(recurso: str) -> str:
    """`transactions` -> `transaction`; `categories` -> `category`.

    Heuristica simples (suficiente para os recursos do app) — o nome do evento e um CONTRATO de
    leitura, entao os recursos reais ficam cobertos por teste.
    """
    if recurso.endswith("ies") and len(recurso) > 3:
        return recurso[:-3] + "y"
    if recurso.endswith("s") and not recurso.endswith("ss"):
        return recurso[:-1]
    return recurso
# 🔄 [FIM: SERVIÇO - REALTIME - SINGULAR]


# 🔄 [INÍCIO: SERVIÇO - REALTIME - EVENTO DO CAMINHO]
def evento_do_caminho(metodo: str, caminho: str) -> str | None:
    """Nome do EVENTO de dominio de uma escrita, ou `None` quando nao ha evento.

    Especificos primeiro (`EVENTOS_ESPECIAIS`), generico depois (`<recurso>.<created|updated|deleted>`).
    """
    if caminho in ROTAS_SEM_EVENTO:
        return None

    partes = [parte for parte in caminho.split("/") if parte]
    if len(partes) < 2 or partes[0] != "api":
        return None

    recurso = partes[1]
    sufixo = partes[-1] if len(partes) > 2 else ""
    especifico = EVENTOS_ESPECIAIS.get((metodo.upper(), recurso, sufixo))
    if especifico:
        return especifico

    acao = SUFIXOS_POR_METODO.get(metodo.upper())
    if acao is None:
        return None
    return f"{_singular(recurso)}.{acao}"
# 🔄 [FIM: SERVIÇO - REALTIME - EVENTO DO CAMINHO]


# 🔄 [INÍCIO: SERVIÇO - REALTIME - GERENCIADOR DE CONEXOES]
class GerenciadorDeConexoes:
    """Guarda as conexoes por usuario e entrega os avisos."""

    def __init__(self) -> None:
        self._conexoes: dict[str, set[WebSocket]] = {}
        self._loop: asyncio.AbstractEventLoop | None = None

    # ============ ciclo de vida ============

    def definir_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        """Guarda o loop do servidor, para publicar a partir de endpoint SINCRONO.

        Chamado no startup (`main.lifespan`). Sem isso, `publicar` vindo da threadpool seria
        uma corrida com o loop.
        """
        self._loop = loop

    @staticmethod
    def chave(user_id: str | None) -> str:
        """Canal do usuario. Sem login (desenvolvimento) existe um canal anonimo."""
        return user_id or "anonimo"

    async def conectar(self, user_id: str | None, websocket: WebSocket) -> str:
        chave = self.chave(user_id)
        self._conexoes.setdefault(chave, set()).add(websocket)
        return chave

    def desconectar(self, chave: str, websocket: WebSocket) -> None:
        conexoes = self._conexoes.get(chave)
        if not conexoes:
            return
        conexoes.discard(websocket)
        if not conexoes:
            self._conexoes.pop(chave, None)

    def total(self) -> int:
        """Quantas conexoes abertas (usado pelo `/api/health` e pelos testes)."""
        return sum(len(conexoes) for conexoes in self._conexoes.values())

    # ============ entrega ============

    async def _enviar(self, chave: str, evento: dict[str, Any]) -> None:
        """Manda o evento para as conexoes do canal, descartando as que morreram."""
        for websocket in list(self._conexoes.get(chave, ())):
            try:
                await websocket.send_json(evento)
            except Exception:  # noqa: BLE001 - conexao morta sai da lista, sem derrubar o resto
                logger.debug("Tempo real: descartando conexao que falhou ao enviar.")
                self.desconectar(chave, websocket)

    def publicar(
        self,
        user_id: str | None,
        recursos: Sequence[str] | None = None,
        *,
        source: str = "",
        evento: str | None = None,
        acao: str | None = None,
    ) -> None:
        """Avisa as telas daquele usuario que os RECURSOS mudaram. Seguro de rota SINCRONA.

        `recursos=None` (ou uma lista com `"*"`) significa "recarregue tudo". O aviso NAO leva
        dado financeiro: o frontend reage buscando pela API.

        `evento`/`acao` (F4) nomeiam o EVENTO de dominio (`transaction.created` + `create`) em
        campos ADITIVOS ao envelope antigo — quem so conhece `type`/`resources` continua igual.

        `call_soon_threadsafe` e proposital: os routers de importacao/webhook sao `def` e o
        FastAPI os executa numa threadpool, fora do loop — mexer no loop de outra thread sem
        isso seria uma corrida.
        """
        loop = self._loop
        if loop is None or loop.is_closed():
            return

        aviso: dict[str, Any] = {
            "type": "data.changed",
            "resources": list(recursos) if recursos else ["*"],
        }
        if evento:
            aviso["event"] = evento
        if acao:
            aviso["action"] = acao
        if source:
            aviso["source"] = source

        loop.call_soon_threadsafe(
            lambda: loop.create_task(self._enviar(self.chave(user_id), aviso))
        )


# Instancia unica do processo (o FastAPI roda em um processo por worker).
gerenciador = GerenciadorDeConexoes()
# 🔄 [FIM: SERVIÇO - REALTIME - GERENCIADOR DE CONEXOES]
# 🔄 [FIM: SERVIÇO - REALTIME]
