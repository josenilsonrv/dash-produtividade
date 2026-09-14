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
from typing import Any

from fastapi import WebSocket

logger = logging.getLogger(__name__)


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

    def publicar(self, user_id: str | None, tipo: str, **dados: Any) -> None:
        """Avisa as telas daquele usuario. Seguro chamar de rota SINCRONA.

        `call_soon_threadsafe` e proposital: os routers de importacao/webhook sao `def` e o
        FastAPI os executa numa threadpool, fora do loop — mexer no loop de outra thread sem
        isso seria uma corrida.
        """
        loop = self._loop
        if loop is None or loop.is_closed():
            return

        evento: dict[str, Any] = {"type": tipo, **dados}
        loop.call_soon_threadsafe(
            lambda: loop.create_task(self._enviar(self.chave(user_id), evento))
        )


# Instancia unica do processo (o FastAPI roda em um processo por worker).
gerenciador = GerenciadorDeConexoes()
