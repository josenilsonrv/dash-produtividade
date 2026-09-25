# 🔄 [INÍCIO: SERVIÇO - PLUGGY]
"""Cliente HTTP da Pluggy (Open Finance).

Fluxo de autenticacao (https://docs.pluggy.ai/docs/authentication):

    POST /auth          {clientId, clientSecret} -> {apiKey}      (vale 2 horas)
    POST /connect_token (com a apiKey)           -> {accessToken} (vale 30 minutos)
    GET  /items, /accounts, /v2/transactions     (com a apiKey)

As credenciais (clientId/clientSecret) sao "extremely sensitive" segundo a propria
documentacao e ficam SOMENTE aqui, no servidor. O navegador recebe apenas o connect token,
que tem escopo minimo — a Pluggy rejeita com 403 quem tentar ler produtos com ele.

A apiKey fica em memoria e e renovada antes de expirar: gerar uma nova a cada chamada seria
desperdicio (e a Pluggy tem limites de uso por cliente).
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from ..config import settings

VALIDADE_API_KEY = timedelta(hours=2)
MARGEM_DE_RENOVACAO = timedelta(minutes=5)


# 🔄 [INÍCIO: SERVIÇO - PLUGGY - PLUGGY ERROR]
class PluggyError(RuntimeError):
    """Erro da Pluggy com mensagem ja pronta para mostrar ao usuario."""


@dataclass
# 🔄 [FIM: SERVIÇO - PLUGGY - PLUGGY ERROR]
# 🔄 [INÍCIO: SERVIÇO - PLUGGY - API KEY]
class _ApiKey:
    valor: str
    expira_em: datetime
# 🔄 [FIM: SERVIÇO - PLUGGY - API KEY]


# 🔄 [INÍCIO: SERVIÇO - PLUGGY - PLUGGY CLIENT]
class PluggyClient:
    def __init__(
        self,
        client_id: str,
        client_secret: str,
        base_url: str,
        timeout: float = 15.0,
    ) -> None:
        self._client_id = client_id
        self._client_secret = client_secret
        self._base_url = base_url.rstrip("/")
        self._timeout = timeout
        self._api_key: _ApiKey | None = None

    # ============ infraestrutura ============

    def _mensagem_de_erro(self, resposta: httpx.Response) -> str:
        try:
            corpo = resposta.json()
        except ValueError:
            corpo = {}
        if resposta.status_code in (401, 403):
            return "Credenciais da Pluggy invalidas, expiradas ou sem permissao."
        if resposta.status_code == 404:
            return "Item nao encontrado na Pluggy."
        detalhe = corpo.get("message") or corpo.get("codeDescription") or ""
        return str(detalhe) or f"Erro {resposta.status_code} na Pluggy."

    def _pedir(
        self,
        metodo: str,
        caminho: str,
        *,
        token: str,
        json: dict[str, Any] | None = None,
        params: dict[str, Any] | None = None,
    ) -> Any:
        try:
            with httpx.Client(timeout=self._timeout) as cliente:
                resposta = cliente.request(
                    metodo,
                    f"{self._base_url}{caminho}",
                    headers={"X-API-KEY": token, "Content-Type": "application/json"},
                    json=json,
                    params=params,
                )
        except httpx.HTTPError as erro:
            raise PluggyError(f"Nao foi possivel falar com a Pluggy: {erro}") from erro

        if resposta.status_code >= 400:
            raise PluggyError(self._mensagem_de_erro(resposta))
        if not resposta.content:
            return None
        try:
            return resposta.json()
        except ValueError as erro:
            # Corpo que nao e JSON (pagina de erro de proxy, por exemplo) nao pode virar
            # excecao crua: ela sairia como 500 e o navegador so mostraria "Failed to fetch".
            raise PluggyError("A Pluggy devolveu uma resposta inesperada.") from erro

    # ============ autenticacao ============

    def api_key(self) -> str:
        """Chave de API, reaproveitada enquanto valida (a Pluggy a emite por 2 horas)."""
        agora = datetime.now(timezone.utc)
        if self._api_key and self._api_key.expira_em > agora:
            return self._api_key.valor

        try:
            with httpx.Client(timeout=self._timeout) as cliente:
                resposta = cliente.post(
                    f"{self._base_url}/auth",
                    json={"clientId": self._client_id, "clientSecret": self._client_secret},
                )
        except httpx.HTTPError as erro:
            raise PluggyError(f"Nao foi possivel falar com a Pluggy: {erro}") from erro

        if resposta.status_code >= 400:
            raise PluggyError(self._mensagem_de_erro(resposta))

        try:
            corpo = resposta.json()
        except ValueError as erro:
            raise PluggyError("A Pluggy devolveu uma resposta inesperada no login.") from erro

        chave = str(corpo.get("apiKey") or "")
        if not chave:
            raise PluggyError("A Pluggy nao devolveu a chave de API.")

        self._api_key = _ApiKey(chave, agora + VALIDADE_API_KEY - MARGEM_DE_RENOVACAO)
        return chave

    def create_connect_token(
        self,
        client_user_id: str,
        webhook_url: str | None = None,
        item_id: str | None = None,
        oauth_redirect_uri: str | None = None,
    ) -> str:
        """Token do widget (vale 30 min, um por conexao), vinculado ao NOSSO usuario.

        `clientUserId` e o que liga o item da Pluggy ao usuario daqui, e `avoidDuplicates`
        evita criar um item repetido se a mesma conta for conectada duas vezes.

        `oauthRedirectUri` e exigido pelos conectores que usam OAuth: e para onde a Pluggy
        devolve o usuario (ou fecha a janela) depois da aprovacao no app do banco. Sem ele o
        widget fica preso no fim do fluxo, com erro.
        """
        opcoes: dict[str, Any] = {"clientUserId": client_user_id, "avoidDuplicates": True}
        if webhook_url:
            opcoes["webhookUrl"] = webhook_url
        if oauth_redirect_uri:
            opcoes["oauthRedirectUri"] = oauth_redirect_uri

        corpo: dict[str, Any] = {"options": opcoes}
        if item_id:
            corpo["itemId"] = item_id

        dados = self._pedir("POST", "/connect_token", token=self.api_key(), json=corpo)
        token = str((dados or {}).get("accessToken") or "")
        if not token:
            raise PluggyError("A Pluggy nao devolveu o connect token.")
        return token

    # ============ dados ============

    def get_item(self, item_id: str) -> dict[str, Any]:
        return self._pedir("GET", f"/items/{item_id}", token=self.api_key()) or {}

    def update_item(self, item_id: str, **campos: Any) -> dict[str, Any]:
        """Atualiza campos do ITEM na Pluggy (ex.: `webhookUrl`).

        O `webhookUrl` do connect token vale para itens **novos**: um item criado antes de
        `PLUGGY_WEBHOOK_URL` existir nao recebe aviso nenhum, e a tela so descobre que ele ficou
        pronto/expirou quando alguem sincroniza. Este PATCH liga o retorno num item que ja existe.
        """
        return self._pedir("PATCH", f"/items/{item_id}", token=self.api_key(), json=campos) or {}

    def list_accounts(self, item_id: str) -> list[dict[str, Any]]:
        dados = self._pedir("GET", "/accounts", token=self.api_key(), params={"itemId": item_id})
        return list((dados or {}).get("results") or [])

    def list_transactions(
        self, account_id: str, limite_paginas: int = 10
    ) -> list[dict[str, Any]]:
        """Todas as transacoes da conta, paginando por CURSOR (endpoint `v2`).

        O antigo `GET /transactions` (com `page`/`pageSize`) foi **descontinuado** pela Pluggy
        e responde `410 ENDPOINT_DEPRECATED` ("Use GET /v2/transactions with cursor pagination
        instead."). O `v2` nao aceita `pageSize`/`limit`: a pagina seguinte vem no campo
        `next` da resposta, que e o cursor a enviar de volta.
        """
        todas: list[dict[str, Any]] = []
        cursor: str | None = None
        for _ in range(limite_paginas):
            params: dict[str, Any] = {"accountId": account_id}
            if cursor:
                params["cursor"] = cursor
            dados = self._pedir(
                "GET", "/v2/transactions", token=self.api_key(), params=params
            ) or {}
            todas.extend(dados.get("results") or [])
            cursor = str(dados.get("next") or "") or None
            if not cursor:
                break
        return todas

    def delete_item(self, item_id: str) -> None:
        self._pedir("DELETE", f"/items/{item_id}", token=self.api_key())
# 🔄 [FIM: SERVIÇO - PLUGGY - PLUGGY CLIENT]


# 🔄 [INÍCIO: SERVIÇO - PLUGGY - PLUGGY CLIENT]
def pluggy_client() -> PluggyClient:
    """Cliente configurado pelo ambiente. Levanta se as chaves faltarem."""
    if not settings.pluggy_configured:
        raise PluggyError(
            "PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET nao configurados no backend/.env."
        )
    return PluggyClient(
        settings.pluggy_client_id.strip(),
        settings.pluggy_client_secret.strip(),
        settings.pluggy_api_url,
    )
# 🔄 [FIM: SERVIÇO - PLUGGY - PLUGGY CLIENT]
# 🔄 [FIM: SERVIÇO - PLUGGY]
