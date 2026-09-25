# 🔄 [INÍCIO: SERVIÇO - STORAGE]
"""Object Storage do Supabase (bucket PRIVADO) para os arquivos de importacao (F1).

Por que existe: hoje o arquivo do lote vive SO na memoria da requisicao (`imports._ler_pdf`).
Aqui ele passa a ter endereco proprio, para o worker processar depois — e para permitir
reprocessar um lote antigo. O acesso e somente do SERVIDOR, com a `service_role`; o navegador
nunca recebe esta credencial (decisao 8A).

A API REST do Storage e chamada com `httpx`, que ja e dependencia do projeto: nenhum SDK novo
entra por causa disto. O modulo e SINCRONO de proposito — o worker roda em thread propria
(`asyncio.to_thread`) e o endpoint de upload o chama via `run_in_threadpool`, para nao bloquear o
loop de eventos.

Layout dentro do bucket (ex.: `imports`):

    <workspaceId>/<AAAA>/<MM>/<jobId>.<ext>          arquivo ORIGINAL
    <workspaceId>/<AAAA>/<MM>/<jobId>.itens.json     lote ja coletado (o que o worker processa)

A pasta por ano/mes evita um diretorio com milhares de objetos e facilita a limpeza por idade.
"""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any

import httpx

from ..config import settings

logger = logging.getLogger(__name__)

_TIMEOUT = httpx.Timeout(30.0, connect=10.0)


# 🔄 [INÍCIO: SERVIÇO - STORAGE - STORAGE INDISPONIVEL]
class StorageIndisponivel(RuntimeError):
    """O Storage nao esta configurado (URL/service_role/bucket ausentes)."""
# 🔄 [FIM: SERVIÇO - STORAGE - STORAGE INDISPONIVEL]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - STORAGE ERRO]
class StorageErro(RuntimeError):
    """O Storage respondeu com erro (rede, permissao ou caminho inexistente)."""
# 🔄 [FIM: SERVIÇO - STORAGE - STORAGE ERRO]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - BASE URL]
def _base_url() -> str:
    return settings.supabase_url.strip().rstrip("/") + "/storage/v1"
# 🔄 [FIM: SERVIÇO - STORAGE - BASE URL]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - CABECALHOS]
def _cabecalhos() -> dict[str, str]:
    chave = settings.supabase_service_role_key.strip()
    return {"apikey": chave, "Authorization": f"Bearer {chave}"}
# 🔄 [FIM: SERVIÇO - STORAGE - CABECALHOS]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - EXIGIR CONFIGURACAO]
def _exigir_configuracao() -> None:
    if not settings.storage_configured:
        raise StorageIndisponivel(
            "Object Storage nao configurado: defina SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e "
            "SUPABASE_STORAGE_BUCKET (ver backend/.env.example)."
        )
# 🔄 [FIM: SERVIÇO - STORAGE - EXIGIR CONFIGURACAO]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - NOVO CLIENTE]
def _novo_cliente() -> httpx.Client:
    """Cliente HTTP do Storage — PONTO UNICO de criacao (os testes trocam por um MockTransport)."""
    return httpx.Client(base_url=_base_url(), headers=_cabecalhos(), timeout=_TIMEOUT)
# 🔄 [FIM: SERVIÇO - STORAGE - NOVO CLIENTE]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - CAMINHO]
def _caminho(*partes: str) -> str:
    return "/".join(parte.strip("/") for parte in partes if parte and parte.strip("/"))
# 🔄 [FIM: SERVIÇO - STORAGE - CAMINHO]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - PASTA DO JOB]
def _pasta_do_job(workspace_id: str | None, job_id: str) -> str:
    agora = datetime.now(timezone.utc)
    return _caminho(workspace_id or "sem-workspace", f"{agora:%Y}", f"{agora:%m}", job_id)
# 🔄 [FIM: SERVIÇO - STORAGE - PASTA DO JOB]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - EXTENSAO]
def _extensao(filename: str) -> str:
    """Extensao segura do nome enviado (sem barras/espacos; `bin` quando nao houver)."""
    nome = (filename or "").strip()
    if "." not in nome:
        return "bin"
    bruta = nome.rsplit(".", 1)[-1].strip().lower()
    limpa = "".join(caractere for caractere in bruta if caractere.isalnum())
    return limpa or "bin"
# 🔄 [FIM: SERVIÇO - STORAGE - EXTENSAO]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - OBJETO URL]
def _objeto_url(caminho: str) -> str:
    return f"/object/{settings.supabase_storage_bucket.strip()}/{caminho}"
# 🔄 [FIM: SERVIÇO - STORAGE - OBJETO URL]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - SALVAR ARQUIVO]
def salvar_arquivo(conteudo: bytes, *, workspace_id: str | None, job_id: str, filename: str) -> str:
    """Grava o ARQUIVO ORIGINAL do lote e devolve o caminho DENTRO do bucket."""
    _exigir_configuracao()
    caminho = _caminho(_pasta_do_job(workspace_id, job_id), f"{job_id}.{_extensao(filename)}")
    _enviar(_objeto_url(caminho), conteudo, "application/octet-stream")
    return caminho
# 🔄 [FIM: SERVIÇO - STORAGE - SALVAR ARQUIVO]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - SALVAR PAYLOAD]
def salvar_payload(dados: dict[str, Any], *, workspace_id: str | None, job_id: str) -> str:
    """Grava o LOTE ja coletado (JSON) e devolve o caminho DENTRO do bucket."""
    _exigir_configuracao()
    caminho = _caminho(_pasta_do_job(workspace_id, job_id), f"{job_id}.itens.json")
    conteudo = json.dumps(dados, ensure_ascii=False).encode("utf-8")
    _enviar(_objeto_url(caminho), conteudo, "application/json")
    return caminho
# 🔄 [FIM: SERVIÇO - STORAGE - SALVAR PAYLOAD]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - BAIXAR ARQUIVO]
def baixar_arquivo(caminho: str) -> bytes:
    """Baixa um objeto do bucket (bytes)."""
    return _baixar(caminho)
# 🔄 [FIM: SERVIÇO - STORAGE - BAIXAR ARQUIVO]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - BAIXAR PAYLOAD]
def baixar_payload(caminho: str) -> dict[str, Any]:
    """Baixa o lote coletado (JSON) do bucket."""
    bruto = _baixar(caminho)
    try:
        dados = json.loads(bruto.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as erro:
        raise StorageErro("O lote guardado no Storage nao e um JSON valido.") from erro
    if not isinstance(dados, dict):
        raise StorageErro("O lote guardado no Storage nao tem o formato esperado.")
    return dados
# 🔄 [FIM: SERVIÇO - STORAGE - BAIXAR PAYLOAD]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - REMOVER ARQUIVO]
def remover_arquivo(caminho: str) -> None:
    """Remove um objeto (idempotente: caminho inexistente NAO e erro)."""
    if not caminho:
        return
    _exigir_configuracao()
    with _novo_cliente() as cliente:
        resposta = cliente.delete(_objeto_url(caminho))
    if resposta.status_code not in (200, 204, 404):
        raise StorageErro(f"Falha ao remover o arquivo do Storage ({resposta.status_code}).")
# 🔄 [FIM: SERVIÇO - STORAGE - REMOVER ARQUIVO]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - ENVIAR]
def _enviar(url: str, conteudo: bytes, content_type: str) -> None:
    with _novo_cliente() as cliente:
        resposta = cliente.post(
            url,
            content=conteudo,
            headers={"Content-Type": content_type, "x-upsert": "true"},
        )
    if resposta.status_code not in (200, 201):
        raise StorageErro(
            f"Falha ao gravar no Storage ({resposta.status_code}): {_detalhe(resposta)}"
        )
# 🔄 [FIM: SERVIÇO - STORAGE - ENVIAR]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - BAIXAR]
def _baixar(caminho: str) -> bytes:
    if not caminho:
        raise StorageErro("Caminho do arquivo ausente.")
    _exigir_configuracao()
    with _novo_cliente() as cliente:
        resposta = cliente.get(_objeto_url(caminho))
    if resposta.status_code == 404:
        raise StorageErro("Arquivo nao encontrado no Storage.")
    if resposta.status_code != 200:
        raise StorageErro(f"Falha ao baixar do Storage ({resposta.status_code}).")
    return resposta.content
# 🔄 [FIM: SERVIÇO - STORAGE - BAIXAR]


# 🔄 [INÍCIO: SERVIÇO - STORAGE - DETALHE]
def _detalhe(resposta: httpx.Response) -> str:
    """Mensagem do Storage, curta e sem vazar credencial (o corpo nunca vai inteiro)."""
    try:
        return str(resposta.json().get("message") or resposta.text)[:200]
    except Exception:  # noqa: BLE001 - corpo que nao e JSON cai no texto cru
        return resposta.text[:200]
# 🔄 [FIM: SERVIÇO - STORAGE - DETALHE]
# 🔄 [FIM: SERVIÇO - STORAGE]
