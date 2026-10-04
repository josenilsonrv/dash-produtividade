# 🧪 [INÍCIO: TESTE - REIMPORTACAO ARQUIVO]
"""Trava de reimportacao: desfazer um lote de ARQUIVO (PDF, OFX...) NAO pode impedir
que o usuario reimporte o MESMO extrato.

A memoria de "desfeitos" (`ignoredMovements`, `kind=undone`) existe para a SINCRONIZACAO
do provedor (Mercado Pago / Open Finance) nao recriar o que o usuario apagou. Para ARQUIVO,
quem reenvia o extrato e' o proprio usuario — logo a reimportacao tem de funcionar SEMPRE.

Estes testes travam esse contrato (o defeito relatado: "desfiz o PDF e nao consigo
importar de novo").
"""
from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.models import Account, IgnoredMovement


# 🧪 [INÍCIO: TESTE - REIMPORTACAO ARQUIVO - CONTA]
def _conta(db: Session) -> None:
    db.add(
        Account(
            id="acc1",
            workspaceId="w1",
            name="Conta",
            type="checking",
            balance=1000.0,
            balanceSource="app",
            currency="BRL",
        )
    )
    db.commit()
# 🧪 [FIM: TESTE - REIMPORTACAO ARQUIVO - CONTA]


# 🧪 [INÍCIO: TESTE - REIMPORTACAO ARQUIVO - IMPORTAR]
def _importar(
    client: TestClient, formato: str, *, external_id: str | None = None
) -> dict[str, Any]:
    """Importa um lote de uma unica linha pelo caminho de ARQUIVO (sync)."""
    item: dict[str, Any] = {
        "type": "expense",
        "description": "Mercado",
        "amount": 200.0,
        "date": "2026-09-10",
        "accountId": "acc1",
        "status": "paid",
        "tags": [],
    }
    if external_id:
        item["externalId"] = external_id
    resposta = client.post(
        "/api/imports",
        json={
            "workspaceId": "w1",
            "meta": {"file": f"extrato.{formato.lower()}", "format": formato},
            "items": [item],
        },
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()
# 🧪 [FIM: TESTE - REIMPORTACAO ARQUIVO - IMPORTAR]


# 🧪 [INÍCIO: TESTE - REIMPORTAR PDF APOS UNDO E PERMITIDO]
def test_reimportar_pdf_apos_undo_e_permitido(client: TestClient, db_session: Session) -> None:
    """Importar PDF -> Desfazer -> reimportar o MESMO extrato: importa de novo (sem trava)."""
    _conta(db_session)

    primeiro = _importar(client, "PDF")
    assert primeiro["imported"] == 1

    assert client.post(f"/api/imports/{primeiro['id']}/undo").json()["removed"] == 1

    segundo = _importar(client, "PDF")
    assert segundo["imported"] == 1
    assert segundo["duplicates"] == 0
# 🧪 [FIM: TESTE - REIMPORTAR PDF APOS UNDO E PERMITIDO]


# 🧪 [INÍCIO: TESTE - UNDO DE ARQUIVO NAO TRAVA A REIMPORTACAO]
def test_undo_de_arquivo_com_external_id_nao_trava_a_reimportacao(
    client: TestClient, db_session: Session
) -> None:
    """Mesmo gravando o `undone` (caso do OFX, com identidade externa), a reimportacao
    de ARQUIVO continua funcionando — a trava e' so' da sincronizacao do provedor."""
    _conta(db_session)

    primeiro = _importar(client, "OFX", external_id="FIT-1")
    assert primeiro["imported"] == 1

    assert client.post(f"/api/imports/{primeiro['id']}/undo").json()["removed"] == 1
    # O Desfazer registrou a memoria (para o provedor nao recriar)...
    registrado = (
        db_session.query(IgnoredMovement).filter_by(externalId="FIT-1", kind="undone").count()
    )
    assert registrado == 1

    # ...mas o ARQUIVO reimporta o MESMO extrato, mesmo com o `undone` gravado.
    segundo = _importar(client, "OFX", external_id="FIT-1")
    assert segundo["imported"] == 1
    assert segundo["duplicates"] == 0
# 🧪 [FIM: TESTE - UNDO DE ARQUIVO NAO TRAVA A REIMPORTACAO]
# 🧪 [FIM: TESTE - REIMPORTACAO ARQUIVO]
