# 🧪 [INÍCIO: TESTE - IMPORT_QUEUE]
"""F1 — Storage + fila + worker: a importacao grande sai de dentro da requisicao.

Cobre o que `docs/prompt-p3-arquitetura-lacunas.md` exige na fase F1:

- o upload responde SEM processar (grava no Storage e enfileira);
- o worker roda o MESMO fluxo (`ingest.ingerir_lote`) e fecha o recibo com o id reservado;
- a mesma carga enfileirada duas vezes NAO duplica lancamento (dedup por `externalId`/hash);
- falha reagenda com backoff e, esgotadas as tentativas, marca o recibo como `failed`;
- o Storage recusa operacao sem configuracao e grava no caminho do workspace.

O Storage e trocado por um dicionario em memoria: a suite nao sai para a rede. A fila e drenada
explicitamente (o worker do `lifespan` fica desligado nos testes — ver `conftest.py`).
"""
from __future__ import annotations

import json
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.config import settings
from backend.app.models import ImportJob, ImportQueue, Transaction
from backend.app.services import import_worker, storage


# 🧪 [INÍCIO: TESTE - CONFIGURAR STORAGE]
def _configurar_storage(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "supabase_url", "https://fake.supabase.co")
    monkeypatch.setattr(settings, "supabase_service_role_key", "service-role-de-teste")
    monkeypatch.setattr(settings, "supabase_storage_bucket", "imports")
# 🧪 [FIM: TESTE - CONFIGURAR STORAGE]


# 🧪 [INÍCIO: TESTE - FAKES DE STORAGE]
def _fakes_de_storage(monkeypatch: pytest.MonkeyPatch) -> dict[str, bytes]:
    """Storage em memoria (o teste nao sai para a rede). Devolve os objetos gravados."""
    objetos: dict[str, bytes] = {}

    def salvar_arquivo(conteudo: bytes, *, workspace_id, job_id, filename) -> str:
        extensao = filename.rsplit(".", 1)[-1] if "." in filename else "bin"
        caminho = f"{workspace_id or 'sem-workspace'}/2026/09/{job_id}.{extensao}"
        objetos[caminho] = conteudo
        return caminho

    def salvar_payload(dados: dict[str, Any], *, workspace_id, job_id) -> str:
        caminho = f"{workspace_id or 'sem-workspace'}/2026/09/{job_id}.itens.json"
        objetos[caminho] = json.dumps(dados).encode("utf-8")
        return caminho

    def baixar_payload(caminho: str) -> dict[str, Any]:
        return json.loads(objetos[caminho].decode("utf-8"))

    monkeypatch.setattr(storage, "salvar_arquivo", salvar_arquivo)
    monkeypatch.setattr(storage, "salvar_payload", salvar_payload)
    monkeypatch.setattr(storage, "baixar_payload", baixar_payload)
    return objetos
# 🧪 [FIM: TESTE - FAKES DE STORAGE]


# 🧪 [INÍCIO: TESTE - ITEM]
def _item(external_id: str = "x1", descricao: str = "Mercado") -> dict[str, Any]:
    return {
        "type": "expense",
        "description": descricao,
        "amount": 200.0,
        "date": "2026-09-10",
        "accountId": "acc1",
        "status": "paid",
        "tags": [],
        "externalId": external_id,
    }
# 🧪 [FIM: TESTE - ITEM]


# 🧪 [INÍCIO: TESTE - UPLOAD]
def _upload(client: TestClient, items: list[dict[str, Any]]) -> dict[str, Any]:
    resposta = client.post(
        "/api/imports/upload",
        data={"workspaceId": "w1", "format": "OFX", "items": json.dumps(items)},
        files={"file": ("extrato.ofx", b"OFXHEADER:100", "text/plain")},
    )
    assert resposta.status_code == 202, resposta.text
    return resposta.json()


# ============ Storage (baixo nivel) ============
# 🧪 [FIM: TESTE - UPLOAD]


# 🧪 [INÍCIO: TESTE - TEST SALVAR ARQUIVO USA O CAMINHO DO WORKSPA]
def test_salvar_arquivo_usa_o_caminho_do_workspace(monkeypatch: pytest.MonkeyPatch) -> None:
    """O caminho DENTRO do bucket e hierarquico e a credencial vai no header, nao na URL."""
    _configurar_storage(monkeypatch)
    capturado: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        capturado["url"] = str(request.url)
        capturado["authorization"] = request.headers.get("authorization")
        capturado["conteudo"] = request.content
        return httpx.Response(200, json={})

    monkeypatch.setattr(
        storage,
        "_novo_cliente",
        lambda: httpx.Client(
            transport=httpx.MockTransport(handler),
            base_url="https://fake.supabase.co/storage/v1",
            headers=storage._cabecalhos(),
        ),
    )

    caminho = storage.salvar_arquivo(
        b"OFXHEADER", workspace_id="w1", job_id="job1", filename="extrato.ofx"
    )

    assert caminho.startswith("w1/")
    assert caminho.endswith("job1.ofx")
    assert capturado["url"] == f"https://fake.supabase.co/storage/v1/object/imports/{caminho}"
    assert capturado["authorization"] == "Bearer service-role-de-teste"
    assert capturado["conteudo"] == b"OFXHEADER"
# 🧪 [FIM: TESTE - TEST SALVAR ARQUIVO USA O CAMINHO DO WORKSPA]


# 🧪 [INÍCIO: TESTE - TEST STORAGE SEM CONFIGURACAO E RECUSADO]
def test_storage_sem_configuracao_e_recusado(monkeypatch: pytest.MonkeyPatch) -> None:
    """Sem URL/service_role/bucket o erro e explicito (vira 503 no endpoint), nunca um 500."""
    monkeypatch.setattr(settings, "supabase_url", "")
    monkeypatch.setattr(settings, "supabase_service_role_key", "")

    with pytest.raises(storage.StorageIndisponivel):
        storage.salvar_arquivo(b"x", workspace_id=None, job_id="j", filename="a.ofx")


# ============ Upload (o que a requisicao NAO faz) ============
# 🧪 [FIM: TESTE - TEST STORAGE SEM CONFIGURACAO E RECUSADO]


# 🧪 [INÍCIO: TESTE - TEST UPLOAD ENFILEIRA E RESPONDE PENDENTE]
def test_upload_enfileira_e_responde_pendente(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """O upload grava o arquivo e enfileira — sem criar lancamento nem recibo."""
    _fakes_de_storage(monkeypatch)

    corpo = _upload(client, [_item()])

    assert corpo["status"] == "pending"
    # NADA foi processado: sem recibo e sem lancamento, mas a fila TEM o job.
    assert db_session.get(ImportJob, corpo["jobId"]) is None
    fila = db_session.execute(select(ImportQueue)).scalars().all()
    assert len(fila) == 1
    assert fila[0].jobId == corpo["jobId"]
    assert fila[0].status == "pending"
    assert fila[0].workspaceId == "w1"
    assert db_session.execute(select(Transaction)).scalars().all() == []

    # A tela consegue acompanhar ANTES de o worker rodar (estado vem da fila).
    status = client.get(f"/api/imports/{corpo['jobId']}/status")
    assert status.status_code == 200
    assert status.json()["status"] == "pending"
# 🧪 [FIM: TESTE - TEST UPLOAD ENFILEIRA E RESPONDE PENDENTE]


# 🧪 [INÍCIO: TESTE - TEST UPLOAD RECUSA ARQUIVO ACIMA DO LIMITE]
def test_upload_recusa_arquivo_acima_do_limite(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`MAX_IMPORT_BYTES` corta o excesso ANTES de materializar/gravar o arquivo (F6.2)."""
    objetos = _fakes_de_storage(monkeypatch)
    monkeypatch.setattr(settings, "max_import_bytes", 10)

    resposta = client.post(
        "/api/imports/upload",
        data={"workspaceId": "w1", "format": "OFX", "items": json.dumps([_item()])},
        files={"file": ("extrato.ofx", b"x" * 50, "text/plain")},
    )

    assert resposta.status_code == 413, resposta.text
    assert objetos == {}  # nada foi gravado no Storage
    assert db_session.execute(select(ImportQueue)).scalars().all() == []
# 🧪 [FIM: TESTE - TEST UPLOAD RECUSA ARQUIVO ACIMA DO LIMITE]


# 🧪 [INÍCIO: TESTE - TEST UPLOAD EXIGE DESTINO]
def test_upload_exige_destino(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Sem conta (`accountId`) nem cartao (`cardId`) o lote nao teria onde entrar: 422."""
    _fakes_de_storage(monkeypatch)
    sem_destino = {"type": "expense", "description": "x", "amount": 1.0, "date": "2026-09-10"}

    resposta = client.post(
        "/api/imports/upload",
        data={"workspaceId": "w1", "format": "OFX", "items": json.dumps([sem_destino])},
        files={"file": ("extrato.ofx", b"OFXHEADER", "text/plain")},
    )

    assert resposta.status_code == 422, resposta.text
    assert db_session.execute(select(ImportQueue)).scalars().all() == []
# 🧪 [FIM: TESTE - TEST UPLOAD EXIGE DESTINO]


# 🧪 [INÍCIO: TESTE - TEST UPLOAD SEM STORAGE CONFIGURADO RESPONDE]
def test_upload_sem_storage_configurado_responde_503(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Sem Storage a API diz 503 com a causa — nunca um 500 generico, e nada fica na fila."""
    monkeypatch.setattr(settings, "supabase_url", "")
    monkeypatch.setattr(settings, "supabase_service_role_key", "")

    resposta = client.post(
        "/api/imports/upload",
        data={"workspaceId": "w1", "format": "OFX", "items": json.dumps([_item()])},
        files={"file": ("extrato.ofx", b"OFXHEADER", "text/plain")},
    )

    assert resposta.status_code == 503, resposta.text
    assert db_session.execute(select(ImportQueue)).scalars().all() == []


# ============ Worker (o que ele faz, e o que ele NAO duplica) ============
# 🧪 [FIM: TESTE - TEST UPLOAD SEM STORAGE CONFIGURADO RESPONDE]


# 🧪 [INÍCIO: TESTE - PREPARAR UPLOAD]
def _preparar_upload(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
    items: list[dict[str, Any]],
) -> ImportQueue:
    """Conta + upload + devolve a linha da fila que o worker vai consumir."""
    _fakes_de_storage(monkeypatch)
    criada = client.post(
        "/api/accounts",
        json={"id": "acc1", "workspaceId": "w1", "name": "Conta", "balance": 0},
    )
    assert criada.status_code == 201, criada.text
    _upload(client, items)
    return db_session.execute(select(ImportQueue)).scalars().one()
# 🧪 [FIM: TESTE - PREPARAR UPLOAD]


# 🧪 [INÍCIO: TESTE - TEST WORKER PROCESSA O LOTE E FECHA O RECIBO]
def test_worker_processa_o_lote_e_fecha_o_recibo(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """O recibo nasce com o MESMO id reservado no upload e guarda o caminho do arquivo original."""
    item = _preparar_upload(client, db_session, monkeypatch, [_item()])
    job_id = item.jobId

    import_worker.processar_item(db_session, item)

    job = db_session.get(ImportJob, job_id)
    assert job is not None
    assert job.status == "completed"
    assert job.imported == 1
    assert job.storagePath  # arquivo ORIGINAL guardado para reprocessar
    assert db_session.get(ImportQueue, item.id).status == "completed"

    criadas = db_session.execute(select(Transaction)).scalars().all()
    assert len(criadas) == 1
    assert criadas[0].importJobId == job_id

    # O `/status` agora responde pelo RECIBO (com os numeros do lote).
    status = client.get(f"/api/imports/{job_id}/status").json()
    assert status["status"] == "completed"
    assert status["imported"] == 1
# 🧪 [FIM: TESTE - TEST WORKER PROCESSA O LOTE E FECHA O RECIBO]


# 🧪 [INÍCIO: TESTE - TEST WORKER NAO DUPLICA A MESMA CARGA]
def test_worker_nao_duplica_a_mesma_carga(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A MESMA carga em dois jobs (ex.: reenvio) NAO duplica lancamento — dedup por `externalId`."""
    _fakes_de_storage(monkeypatch)
    client.post(
        "/api/accounts", json={"id": "acc1", "workspaceId": "w1", "name": "Conta", "balance": 0}
    )

    primeiro = client.post(
        "/api/imports/upload",
        data={"workspaceId": "w1", "format": "OFX", "items": json.dumps([_item()])},
        files={"file": ("extrato.ofx", b"OFXHEADER", "text/plain")},
    ).json()
    segundo = client.post(
        "/api/imports/upload",
        data={"workspaceId": "w1", "format": "OFX", "items": json.dumps([_item()])},
        files={"file": ("copia.ofx", b"OFXHEADER", "text/plain")},
    ).json()
    assert primeiro["jobId"] != segundo["jobId"]

    for linha in db_session.execute(select(ImportQueue)).scalars().all():
        import_worker.processar_item(db_session, linha)

    criadas = db_session.execute(select(Transaction)).scalars().all()
    assert len(criadas) == 1, "a mesma carga entrou duas vezes"

    segundo_recibo = db_session.get(ImportJob, segundo["jobId"])
    assert segundo_recibo is not None
    assert segundo_recibo.imported == 0
    assert segundo_recibo.duplicates == 1
# 🧪 [FIM: TESTE - TEST WORKER NAO DUPLICA A MESMA CARGA]


# 🧪 [INÍCIO: TESTE - TEST WORKER REAGENDA E MARCA FALHA APOS ESGO]
def test_worker_reagenda_e_marca_falha_apos_esgotar(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Falha nao perde o job: reagenda com backoff e, no limite, marca o recibo como `failed`."""
    item = _preparar_upload(client, db_session, monkeypatch, [_item()])
    job_id = item.jobId

    def falhar(caminho: str) -> dict[str, Any]:
        raise storage.StorageErro("Storage indisponivel no teste")

    monkeypatch.setattr(storage, "baixar_payload", falhar)

    for _ in range(import_worker.TENTATIVAS_MAXIMAS):
        import_worker.processar_item(db_session, item)
        db_session.refresh(item)
        if item.status == import_worker.STATUS_PENDENTE:
            # O backoff empurra `availableAt` para o futuro; no teste, ja esta na hora de novo.
            item.availableAt = "2000-01-01T00:00:00+00:00"
            db_session.commit()

    assert item.status == import_worker.STATUS_FALHOU
    assert item.attempts == import_worker.TENTATIVAS_MAXIMAS

    job = db_session.get(ImportJob, job_id)
    assert job is not None
    assert job.status == "failed"
    assert job.error and "indisponivel" in job.error
    # Um lote que falhou nao pode ter criado lancamento.
    assert db_session.execute(select(Transaction)).scalars().all() == []
# 🧪 [FIM: TESTE - TEST WORKER REAGENDA E MARCA FALHA APOS ESGO]
# 🧪 [FIM: TESTE - IMPORT_QUEUE]
