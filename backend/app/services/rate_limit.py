# 🔄 [INÍCIO: SERVIÇO - RATE LIMIT]
"""Rate limiting em memoria (F6 — fecha a lacuna declarada em `backend/README.md`).

Motivo: ate aqui qualquer cliente podia disparar requisicoes sem limite — inclusive
`/api/imports*`, onde cada chamada custa deduplicacao de lote inteiro. Sem protecao, um
unico cliente (ou um laco com `retry`) monopoliza o servidor de instancia unica.

Decisao fechada no P3 (§11.5): janela deslizante **em memoria** (uma instancia hoje; a
decisao 9B troca o backend por Redis sem mudar os chamadores), chave = usuario autenticado
ou IP, limites por grupo de rota e resposta `429` com `Retry-After`. `/api/health` e
`/api/ws` ficam ISENTOS: o health e a sonda do host e o WebSocket nao passa por aqui (e um
canal, nao uma requisicao HTTP).

O limitador NAO derruba a requisicao por erro proprio: se algo falhar, ele libera.
"""
from __future__ import annotations

import hashlib
import math
import threading
import time
from collections import deque

from fastapi import Request

from ..config import settings

# Endpoints isentos: o health e a sonda do host (bloquear = host marcando o servico como
# morto) e o canal de tempo real e um upgrade de WebSocket, nao uma requisicao HTTP.
CAMINHOS_ISENTOS = ("/api/health", "/api/ws")

# Grupos de limite. O nome e so rotulo: quem manda no teto sao os campos de `config.py`.
GRUPO_IMPORTACOES = "imports"
GRUPO_ESCRITA = "escrita"
GRUPO_LEITURA = "leitura"

METODOS_DE_ESCRITA = frozenset({"POST", "PUT", "PATCH", "DELETE"})


# 🔄 [INÍCIO: SERVIÇO - RATE LIMIT - CAMINHO ISENTO]
def caminho_isento(caminho: str) -> bool:
    """Fora de `/api` (docs, raiz) ou nos caminhos explicitamente isentos."""
    if any(caminho == isento or caminho.startswith(isento + "/") for isento in CAMINHOS_ISENTOS):
        return True
    return not caminho.startswith("/api")
# 🔄 [FIM: SERVIÇO - RATE LIMIT - CAMINHO ISENTO]


# 🔄 [INÍCIO: SERVIÇO - RATE LIMIT - CLASSIFICAR]
def classificar(metodo: str, caminho: str) -> tuple[str, int] | None:
    """Grupo e teto (por minuto) de uma requisicao. `None` = isenta (nao conta)."""
    if caminho_isento(caminho):
        return None
    if caminho.startswith("/api/imports"):
        return GRUPO_IMPORTACOES, settings.rate_limit_imports_per_minute
    if metodo.upper() in METODOS_DE_ESCRITA:
        return GRUPO_ESCRITA, settings.rate_limit_writes_per_minute
    return GRUPO_LEITURA, settings.rate_limit_reads_per_minute
# 🔄 [FIM: SERVIÇO - RATE LIMIT - CLASSIFICAR]


# 🔄 [INÍCIO: SERVIÇO - RATE LIMIT - CHAVE DA REQUISICAO]
def chave_da_requisicao(request: Request) -> str:
    """Identidade para contar: usuario (dev), token (pseudonimo) ou IP.

    O middleware roda ANTES das dependencias de rota, entao `request.state.user_id` (que o
    `get_current_user` preenche) ainda nao existe. Aqui vale o header `X-User-Id` da
    autenticacao de desenvolvimento e, quando houver `Authorization`, um hash do token —
    pseudonimo de proposito: o JWT nunca entra em memoria de contagem nem em log.
    """
    usuario = (request.headers.get("x-user-id") or "").strip()
    if usuario:
        return f"user:{usuario}"

    autorizacao = (request.headers.get("authorization") or "").strip()
    if autorizacao:
        resumo = hashlib.sha256(autorizacao.encode("utf-8")).hexdigest()[:16]
        return f"token:{resumo}"

    host = request.client.host if request.client else "desconhecido"
    return f"ip:{host}"
# 🔄 [FIM: SERVIÇO - RATE LIMIT - CHAVE DA REQUISICAO]


# 🔄 [INÍCIO: SERVIÇO - RATE LIMIT - JANELA DESLIZANTE]
class _JanelaDeslizante:
    """Contagem por chave+grupo numa janela de 60 s, segura entre threads.

    O worker de importacao e endpoints `def` do FastAPI rodam numa threadpool: por isso o
    `Lock` (o middleware HTTP pode chamar de threads diferentes), e nao um simples dict.
    """

    def __init__(self) -> None:
        self._eventos: dict[tuple[str, str], deque[float]] = {}
        self._lock = threading.Lock()

    def registrar(self, chave: str, grupo: str, teto: int, agora: float) -> float | None:
        """Registra a requisicao e devolve `Retry-After` (s) se o teto ja foi atingido.

        Requisicao REJEITADA nao entra na janela: senao tentar de novo (o que o frontend
        faz com `429`) prolongaria o bloqueio para sempre.
        """
        if teto <= 0:
            return None

        limite = agora - 60.0
        with self._lock:
            fila = self._eventos.setdefault((chave, grupo), deque())
            while fila and fila[0] < limite:
                fila.popleft()

            if len(fila) >= teto:
                # Espera ate o evento mais antigo sair da janela (arredonda para cima).
                return max(1.0, math.ceil(fila[0] + 60.0 - agora))

            fila.append(agora)
            return None

    def limpar(self) -> None:
        """Zera a contagem (os testes precisam de isolamento entre casos)."""
        with self._lock:
            self._eventos.clear()


# Instancia unica do processo (mesmo espirito do `gerenciador` do tempo real).
janela = _JanelaDeslizante()
# 🔄 [FIM: SERVIÇO - RATE LIMIT - JANELA DESLIZANTE]


# 🔄 [INÍCIO: SERVIÇO - RATE LIMIT - VERIFICAR]
def verificar(request: Request) -> float | None:
    """`None` = segue; numero = `Retry-After` em segundos (a resposta deve ser `429`).

    Quando o limitador esta desligado (`RATE_LIMIT_ENABLED=false`), libera sem contar.
    """
    if not settings.rate_limit_enabled:
        return None

    classificacao = classificar(request.method, request.url.path)
    if classificacao is None:
        return None

    grupo, teto = classificacao
    return janela.registrar(chave_da_requisicao(request), grupo, teto, time.monotonic())


__all__ = [
    "CAMINHOS_ISENTOS",
    "GRUPO_ESCRITA",
    "GRUPO_IMPORTACOES",
    "GRUPO_LEITURA",
    "caminho_isento",
    "chave_da_requisicao",
    "classificar",
    "janela",
    "verificar",
]
# 🔄 [FIM: SERVIÇO - RATE LIMIT - VERIFICAR]
# 🔄 [FIM: SERVIÇO - RATE LIMIT]
