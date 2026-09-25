# 🔄 [INÍCIO: ROTA - REALTIME]
"""Endpoint de WebSocket: avisos de tempo real para as telas abertas.

O token vai na **query string** porque o navegador nao consegue definir o header
`Authorization` em `new WebSocket`. A validacao e a MESMA do HTTP (`security.user_from_token`:
assinatura, emissor e `ALLOWED_EMAILS`), e o canal de cada usuario e isolado — um cliente so
recebe os avisos do proprio dono.

O servidor nao envia dado financeiro: apenas `{"type": "..."}`, e quem le recarrega pela API.
"""
from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect

from ..config import settings
from ..security import user_from_token
from ..services.realtime import gerenciador

router = APIRouter(tags=["tempo-real"])

logger = logging.getLogger(__name__)


@router.websocket("/api/ws")
async def tempo_real(websocket: WebSocket, token: str = Query(default="")) -> None:
    """Canal de avisos. Reconecta sozinho do lado do cliente (veja `src/services/realtime.ts`)."""
    user_id: str | None = None

    if settings.auth_enabled:
        try:
            user_id = user_from_token(token).id
        except HTTPException as erro:
            # Recusamos DEPOIS do accept, enviando um evento: assim o cliente sabe que a sessao
            # nao vale (em vez de um handshake mudo) e nao entra em ciclo de reconexao. O detalhe
            # nao revela nada — e a mesma mensagem que as rotas HTTP devolvem.
            logger.info("Tempo real: conexao recusada (%s).", erro.detail)
            await websocket.accept()
            await websocket.send_json({"type": "auth.error", "detail": erro.detail})
            await websocket.close(code=1008)
            return

    await websocket.accept()
    chave = await gerenciador.conectar(user_id, websocket)
    try:
        while True:
            # O cliente manda "ping" de tempos em tempos: mantem a conexao viva (proxies
            # derrubam conexao ociosa) e detecta queda. Qualquer texto serve de sinal de vida.
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        gerenciador.desconectar(chave, websocket)
# 🔄 [FIM: ROTA - REALTIME]
