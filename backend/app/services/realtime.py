"""Canal de tempo real (WebSocket) para as telas abertas.

O canal **nao carrega dado financeiro**: manda apenas um aviso curto ("isto mudou") e o
frontend recarrega pela API. Assim a autorizacao continua num unico lugar — as rotas HTTP,
com as regras de dono/workspace — e o WebSocket nao vira uma segunda superficie de dados.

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
    "goals": ("goals", "goalMovements", "accounts"),
    "recurrences": ("recurrenceRules", "transactions"),
    "inventory": ("inventoryProducts", "inventoryMovements"),
    "openfinance": ("accounts", "cards", "transactions", "openFinanceConnections"),
    "mercadopago": ("accounts", "cards", "transactions", "importJobs"),
    "workspaces": ("*",),  # remover a empresa apaga dados de varios recursos
    "admin": ("*",),  # reset/restauracao mexem em tudo
    "bootstrap": ("*",),  # primeiro acesso adota o acervo sem dono
}

# Endpoints publicos que publicam POR CONTA PROPRIA (sabem o dono e nao tem usuario logado).
# Sem esta excecao, o aviso do webhook cairia no canal anonimo e ninguem veria.
CAMINHOS_QUE_PUBLICAM_SOZINHOS = {
    "/api/mercadopago/webhook",
    # PULL do cron: tambem nao tem usuario logado (usa X-Admin-Key) e avisa o dono por conta
    # propria — sem a excecao, o aviso cairia no canal anonimo e ninguem veria.
    "/api/mercadopago/pull",
}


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
    ) -> None:
        """Avisa as telas daquele usuario que os RECURSOS mudaram. Seguro de rota SINCRONA.

        `recursos=None` (ou uma lista com `"*"`) significa "recarregue tudo". O evento NAO leva
        dado financeiro: o frontend reage buscando pela API.

        `call_soon_threadsafe` e proposital: os routers de importacao/webhook sao `def` e o
        FastAPI os executa numa threadpool, fora do loop — mexer no loop de outra thread sem
        isso seria uma corrida.
        """
        loop = self._loop
        if loop is None or loop.is_closed():
            return

        evento: dict[str, Any] = {
            "type": "data.changed",
            "resources": list(recursos) if recursos else ["*"],
        }
        if source:
            evento["source"] = source

        loop.call_soon_threadsafe(
            lambda: loop.create_task(self._enviar(self.chave(user_id), evento))
        )


# Instancia unica do processo (o FastAPI roda em um processo por worker).
gerenciador = GerenciadorDeConexoes()
