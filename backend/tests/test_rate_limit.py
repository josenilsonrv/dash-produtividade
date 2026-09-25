# 🧪 [INÍCIO: TESTE - RATE_LIMIT]
"""F6 — rate limiting: teto por grupo de rota, `429` + `Retry-After` e isencoes.

O que `docs/prompt-p3-arquitetura-lacunas.md` exige nesta fase:

- estourar o limite devolve `429` com `Retry-After`;
- a suite de testes nao sofre `429` (o limitador fica DESLIGADO no `conftest.py`);
- `/api/health` e `/api/ws` sao isentos.

Cada teste LIGA o limitador de proposito e usa tetos baixos (`monkeypatch`), porque na suite
ele esta desligado. A janela e global do processo: o `reset_da_janela` zera entre casos.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from backend.app.config import settings
from backend.app.services import rate_limit

USUARIO = {"X-User-Id": "u1"}


@pytest.fixture(autouse=True)
# 🧪 [INÍCIO: TESTE - RESET DA JANELA]
def reset_da_janela() -> None:
    """Contagens sao globais: zera antes e depois de cada teste deste arquivo."""
    rate_limit.janela.limpar()
    yield
    rate_limit.janela.limpar()
# 🧪 [FIM: TESTE - RESET DA JANELA]


# 🧪 [INÍCIO: TESTE - LIGAR]
def _ligar(monkeypatch: pytest.MonkeyPatch, **limites: int) -> None:
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    for nome, valor in limites.items():
        monkeypatch.setattr(settings, nome, valor)


# ============ estouro devolve 429 com Retry-After ============
# 🧪 [FIM: TESTE - LIGAR]


# 🧪 [INÍCIO: TESTE - TEST ESTOURAR O LIMITE DE LEITURA DEVOLVE 42]
def test_estourar_o_limite_de_leitura_devolve_429_com_retry_after(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _ligar(monkeypatch, rate_limit_reads_per_minute=2)

    assert client.get("/api/categories", headers=USUARIO).status_code == 200
    assert client.get("/api/categories", headers=USUARIO).status_code == 200

    bloqueada = client.get("/api/categories", headers=USUARIO)
    assert bloqueada.status_code == 429, bloqueada.text
    assert int(bloqueada.headers["Retry-After"]) >= 1
# 🧪 [FIM: TESTE - TEST ESTOURAR O LIMITE DE LEITURA DEVOLVE 42]


# 🧪 [INÍCIO: TESTE - TEST ESTOURAR O LIMITE DE IMPORTACAO EM UMA ]
def test_estourar_o_limite_de_importacao_em_uma_janela_menor(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`/api/imports*` tem teto proprio, mais restrito que a leitura."""
    _ligar(monkeypatch, rate_limit_imports_per_minute=1, rate_limit_reads_per_minute=600)

    # Qualquer resposta serve de "primeira": o que importa e a SEGUNDA chamada na janela.
    primeira = client.post("/api/imports", json={}, headers=USUARIO)
    assert primeira.status_code != 429, primeira.text

    bloqueada = client.post("/api/imports", json={}, headers=USUARIO)
    assert bloqueada.status_code == 429, bloqueada.text
    assert int(bloqueada.headers["Retry-After"]) >= 1
# 🧪 [FIM: TESTE - TEST ESTOURAR O LIMITE DE IMPORTACAO EM UMA ]


# 🧪 [INÍCIO: TESTE - TEST ESCRITAS CONTAM NO GRUPO DE ESCRITA]
def test_escritas_contam_no_grupo_de_escrita(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _ligar(monkeypatch, rate_limit_writes_per_minute=1, rate_limit_reads_per_minute=600)

    assert (
        client.post("/api/categories", json={"id": "c1", "name": "Casa", "type": "expense"}, headers=USUARIO).status_code
        == 201
    )

    bloqueada = client.post(
        "/api/categories", json={"id": "c2", "name": "Lazer", "type": "expense"}, headers=USUARIO
    )
    assert bloqueada.status_code == 429, bloqueada.text
# 🧪 [FIM: TESTE - TEST ESCRITAS CONTAM NO GRUPO DE ESCRITA]


# 🧪 [INÍCIO: TESTE - TEST REQUISICAO REJEITADA NAO ESTENDE O BLOQ]
def test_requisicao_rejeitada_nao_estende_o_bloqueio(monkeypatch: pytest.MonkeyPatch) -> None:
    """Tentar de novo nao empurra a janela: o `Retry-After` nao cresce a cada tentativa."""
    _ligar(monkeypatch, rate_limit_reads_per_minute=1)

    base = 1_000.0
    assert rate_limit.janela.registrar("ip:teste", "leitura", 1, base) is None

    primeira = rate_limit.janela.registrar("ip:teste", "leitura", 1, base + 1)
    segunda = rate_limit.janela.registrar("ip:teste", "leitura", 1, base + 2)

    assert primeira is not None and segunda is not None
    # O evento registrado nao mudou (as rejeicoes nao entram na fila).
    assert segunda <= primeira


# ============ isencoes ============
# 🧪 [FIM: TESTE - TEST REQUISICAO REJEITADA NAO ESTENDE O BLOQ]


# 🧪 [INÍCIO: TESTE - TEST HEALTH NAO E LIMITADO]
def test_health_nao_e_limitado(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _ligar(monkeypatch, rate_limit_reads_per_minute=1)

    for _ in range(5):
        assert client.get("/api/health").status_code == 200
# 🧪 [FIM: TESTE - TEST HEALTH NAO E LIMITADO]


# 🧪 [INÍCIO: TESTE - TEST WS E HEALTH SAO OS CAMINHOS ISENTOS]
def test_ws_e_health_sao_os_caminhos_isentos() -> None:
    assert rate_limit.caminho_isento("/api/health") is True
    assert rate_limit.caminho_isento("/api/ws") is True
    assert rate_limit.caminho_isento("/docs") is True  # fora de /api
    assert rate_limit.caminho_isento("/api/categories") is False


# ============ classificacao e chave (regras puras) ============
# 🧪 [FIM: TESTE - TEST WS E HEALTH SAO OS CAMINHOS ISENTOS]


# 🧪 [INÍCIO: TESTE - TEST CLASSIFICAR POR GRUPO]
def test_classificar_por_grupo() -> None:
    assert rate_limit.classificar("GET", "/api/imports/upload") == (
        rate_limit.GRUPO_IMPORTACOES,
        settings.rate_limit_imports_per_minute,
    )
    assert rate_limit.classificar("POST", "/api/transactions")[0] == rate_limit.GRUPO_ESCRITA
    assert rate_limit.classificar("GET", "/api/transactions")[0] == rate_limit.GRUPO_LEITURA
    assert rate_limit.classificar("GET", "/api/health") is None
# 🧪 [FIM: TESTE - TEST CLASSIFICAR POR GRUPO]


# 🧪 [INÍCIO: TESTE - TEST CHAVE DA REQUISICAO PRIORIZA USUARIO E ]
def test_chave_da_requisicao_prioriza_usuario_e_pseudonimiza_o_token() -> None:
    class _Cliente:
        host = "10.0.0.1"

    class _Pedido:
        def __init__(self, headers: dict[str, str]) -> None:
            self.headers = headers
            self.client = _Cliente()

    assert rate_limit.chave_da_requisicao(_Pedido({"x-user-id": "u1"})) == "user:u1"

    chave = rate_limit.chave_da_requisicao(_Pedido({"authorization": "Bearer segredo.jwt"}))
    assert chave.startswith("token:")
    assert "segredo" not in chave

    assert rate_limit.chave_da_requisicao(_Pedido({})) == "ip:10.0.0.1"
# 🧪 [FIM: TESTE - TEST CHAVE DA REQUISICAO PRIORIZA USUARIO E ]
# 🧪 [FIM: TESTE - RATE_LIMIT]
