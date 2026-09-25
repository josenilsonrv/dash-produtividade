# 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO]
"""Cliente HTTP do Mercado Pago (integracao pessoal do dono do servidor).

Fluxo de autenticacao (https://www.mercadopago.com.br/developers/pt/docs/security/oauth/creation):

    POST /oauth/token {client_id, client_secret, grant_type: client_credentials}
                     -> {access_token}   (vale 6 horas, SEM interacao do usuario)

O fluxo `client_credentials` acessa os PROPRIAOS recursos: e o que permite a integracao
pessoal funcionar sem OAuth e sem callback. Alternativamente, `MERCADOPAGO_ACCESS_TOKEN`
aceita o token de acesso do painel (dispensa a troca de credenciais).

As credenciais ficam SOMENTE aqui, no servidor. O navegador nunca as ve: ele apenas pede a
sincronizacao ao backend.

O token fica em memoria e e renovado antes de expirar — emitir um novo a cada chamada seria
desperdicio (e o Mercado Pago tem limite de uso por aplicacao).
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from ..config import settings

# O token de `client_credentials` vale 6 horas; renovamos com folga.
VALIDADE_TOKEN = timedelta(hours=6)
MARGEM_DE_RENOVACAO = timedelta(minutes=5)
# Tamanho de pagina da busca de movimentacoes (o Mercado Pago aceita ate 50).
TAMANHO_DA_PAGINA = 50


# 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - MERCADO PAGO ERROR]
class MercadoPagoError(RuntimeError):
    """Erro do Mercado Pago com mensagem ja pronta para mostrar ao usuario.

    `status` guarda o codigo HTTP quando a falha veio de uma RESPOSTA (nao de rede). Existe
    porque o tratamento MUDA por codigo: um `404` ao buscar um pagamento notificado significa
    "esse pagamento nao e acessivel por este token" — nao e erro nosso e o Mercado Pago nao
    deve reenviar. Comparar pela MENSAGEM seria fragil (ela e texto de interface).
    """

    def __init__(self, mensagem: str, status: int | None = None) -> None:
        super().__init__(mensagem)
        self.status = status


@dataclass
# 🔄 [FIM: SERVIÇO - MERCADOPAGO - MERCADO PAGO ERROR]
# 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - ULTIMO AVISO]
class UltimoAviso:
    """Ultimo aviso ACEITO do webhook — o diagnostico do TEMPO REAL.

    Fica em memoria, como as conexoes do canal (`services/realtime`): e telemetria de PROCESSO,
    nao dado do usuario. Existe para responder "o webhook esta chegando?" sem depender do painel
    do Mercado Pago — quem mostra e o `/api/mercadopago/status` (dono) e o
    `/api/admin/mercadopago-check` (operador). Zera quando o processo reinicia.
    """

    em: str = ""
    resultado: str = ""


ultimo_aviso = UltimoAviso()
# 🔄 [FIM: SERVIÇO - MERCADOPAGO - ULTIMO AVISO]


# 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - REGISTRAR AVISO]
def registrar_aviso(resultado: str) -> None:
    """Guarda o instante e o resultado do ultimo aviso do webhook."""
    ultimo_aviso.em = datetime.now(timezone.utc).isoformat()
    ultimo_aviso.resultado = resultado


@dataclass
# 🔄 [FIM: SERVIÇO - MERCADOPAGO - REGISTRAR AVISO]
# 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - TOKEN]
class _Token:
    valor: str
    expira_em: datetime
# 🔄 [FIM: SERVIÇO - MERCADOPAGO - TOKEN]


# 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - MERCADO PAGO CLIENT]
class MercadoPagoClient:
    def __init__(
        self,
        base_url: str,
        client_id: str = "",
        client_secret: str = "",
        access_token: str = "",
        timeout: float = 15.0,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._client_id = client_id.strip()
        self._client_secret = client_secret.strip()
        self._static_token = access_token.strip()
        self._timeout = timeout
        self._token: _Token | None = None

    # ============ infraestrutura ============

    def _mensagem_de_erro(self, resposta: httpx.Response) -> str:
        try:
            corpo = resposta.json()
        except ValueError:
            corpo = {}
        if resposta.status_code in (401, 403):
            return "O Mercado Pago recusou as credenciais ou nao autorizou o acesso a conta."
        if resposta.status_code == 404:
            return "Recurso nao encontrado no Mercado Pago."
        if resposta.status_code == 429:
            return "Muitas chamadas ao Mercado Pago. Aguarde alguns minutos e tente de novo."
        detalhe = corpo.get("message") or corpo.get("error") or ""
        return str(detalhe) or f"Erro {resposta.status_code} no Mercado Pago."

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
                    headers={
                        "Authorization": f"Bearer {token}",
                        "Content-Type": "application/json",
                    },
                    json=json,
                    params=params,
                )
        except httpx.HTTPError as erro:
            raise MercadoPagoError(f"Nao foi possivel falar com o Mercado Pago: {erro}") from erro

        if resposta.status_code >= 400:
            raise MercadoPagoError(
                self._mensagem_de_erro(resposta), status=resposta.status_code
            )
        if not resposta.content:
            return None
        try:
            return resposta.json()
        except ValueError as erro:
            # Corpo que nao e JSON (pagina de erro de proxy, por exemplo) nao pode virar
            # excecao crua: ela sairia como 500 e o navegador so mostraria "Failed to fetch".
            raise MercadoPagoError("O Mercado Pago devolveu uma resposta inesperada.") from erro

    def _emitir_token(self) -> _Token:
        """Troca client_id/client_secret por um access token (grant `client_credentials`)."""
        try:
            with httpx.Client(timeout=self._timeout) as cliente:
                resposta = cliente.post(
                    f"{self._base_url}/oauth/token",
                    headers={"Content-Type": "application/json"},
                    json={
                        "client_id": self._client_id,
                        "client_secret": self._client_secret,
                        "grant_type": "client_credentials",
                    },
                )
        except httpx.HTTPError as erro:
            raise MercadoPagoError(f"Nao foi possivel falar com o Mercado Pago: {erro}") from erro

        if resposta.status_code >= 400:
            raise MercadoPagoError(
                self._mensagem_de_erro(resposta), status=resposta.status_code
            )
        try:
            dados = resposta.json() if resposta.content else {}
        except ValueError as erro:
            raise MercadoPagoError("O Mercado Pago devolveu uma resposta inesperada.") from erro

        valor = str((dados or {}).get("access_token") or "")
        if not valor:
            raise MercadoPagoError("O Mercado Pago nao devolveu o access token.")
        return _Token(
            valor=valor,
            expira_em=datetime.now(timezone.utc) + VALIDADE_TOKEN - MARGEM_DE_RENOVACAO,
        )

    def access_token(self) -> str:
        """Token de acesso valido (estatico do painel ou emitido por `client_credentials`)."""
        if self._static_token:
            return self._static_token

        agora = datetime.now(timezone.utc)
        if self._token and self._token.expira_em > agora:
            return self._token.valor

        if not (self._client_id and self._client_secret):
            raise MercadoPagoError(
                "MERCADOPAGO_CLIENT_ID/MERCADOPAGO_CLIENT_SECRET (ou MERCADOPAGO_ACCESS_TOKEN) "
                "nao configurados no backend/.env."
            )

        token = self._emitir_token()
        self._token = token
        return token.valor

    # ============ dados ============

    def get_user(self) -> dict[str, Any]:
        """Perfil do dono do token — de onde sai o `id` usado nas demais rotas."""
        return self._pedir("GET", "/users/me", token=self.access_token()) or {}

    def list_payments(
        self,
        user_id: str,
        begin_date: str | None = None,
        end_date: str | None = None,
        limite_paginas: int = 10,
    ) -> list[dict[str, Any]]:
        """Pagamentos da conta, paginando por `offset`.

        Usamos `/v1/payments/search` (e nao o endpoint de CONTA): os endpoints
        `/users/{id}/mercadopago_account/*` sao recusados para a maioria das aplicacoes,
        enquanto este responde com o token de producao.

        As datas vao no formato ISO completo com fuso (`formato_data`) — a API recusa
        `YYYY-MM-DD` com "Invalid date parameter". Os limites podem vir como DIA (`2026-08-15`)
        ou como INSTANTE (`2026-08-15T14:30:00-03:00`), o que permite a busca curta
        ("ultima hora").
        """
        todos: list[dict[str, Any]] = []
        offset = 0
        for _ in range(limite_paginas):
            params: dict[str, Any] = {
                "sort": "date_created",
                "criteria": "desc",
                "offset": offset,
                "limit": TAMANHO_DA_PAGINA,
            }
            if begin_date and end_date:
                params["range"] = "date_created"
                params["begin_date"] = formato_data(begin_date)
                params["end_date"] = formato_data(end_date, fim_do_dia=True)

            dados = (
                self._pedir(
                    "GET",
                    "/v1/payments/search",
                    token=self.access_token(),
                    params=params,
                )
                or {}
            )
            if not isinstance(dados, dict):
                # Corpo inesperado (lista/string): nao e paginacao de pagamentos. Sem esta guarda,
                # `dados.get` estourava com AttributeError e o sync respondia 500.
                break

            resultados = list(dados.get("results") or [])
            todos.extend(resultados)
            if len(resultados) < TAMANHO_DA_PAGINA:
                break
            offset += TAMANHO_DA_PAGINA
        return todos

    def get_payment(self, payment_id: str) -> dict[str, Any]:
        """Detalhe de UM pagamento.

        Necessario porque o `payments/search` as vezes omite `payer_id`/`collector` (os 4 Pix
        recebidos do diagnostico, por exemplo). O detalhe traz os ids que dizem a direcao.
        """
        return self._pedir("GET", f"/v1/payments/{payment_id}", token=self.access_token()) or {}

    def probe(self, caminho: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        """Chamada GET crua, **so para diagnostico**: diz o que a API aceitou e os campos.

        Existe porque os endpoints de conta do Mercado Pago variam de permissao: sem isto,
        so saberiamos "recusou", sem saber qual alternativa funciona. Nunca devolve valor de
        dado financeiro — apenas contagem e nomes de campos.
        """
        try:
            dados = self._pedir("GET", caminho, token=self.access_token(), params=params)
        except MercadoPagoError as erro:
            return {"ok": False, "erro": str(erro)}

        if isinstance(dados, dict):
            resultados = dados.get("results")
            if isinstance(resultados, list):
                campos = sorted(resultados[0].keys()) if resultados else []
                return {"ok": True, "itens": len(resultados), "campos": campos}
            return {"ok": True, "campos": sorted(dados.keys())}
        if isinstance(dados, list):
            return {"ok": True, "itens": len(dados), "campos": sorted(dados[0].keys()) if dados else []}
        return {"ok": True}
# 🔄 [FIM: SERVIÇO - MERCADOPAGO - MERCADO PAGO CLIENT]


# 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - FORMATO DATA]
def formato_data(valor: str, fim_do_dia: bool = False) -> str:
    """Data ISO do Mercado Pago para os filtros de busca de pagamentos.

    A API recusa `2026-08-15` ("Invalid date parameter"): o formato aceito e ISO completo com
    **milissegundos** e fuso, ex.: `2026-08-15T00:00:00.000-03:00`. O site e o Brasil (MLB), dai
    o offset fixo `-03:00`.

    Aceita tambem um valor JA com hora — e o que permite a janela de "ultima hora" (o inicio do
    dia seria grosseiro demais para conferir um Pix recem-caido). Nesse caso o instante e
    **normalizado**: `isoformat()` do Python gera MICROssegundos, e a API recusa com
    "Params Error: Invalid date parameter".
    """
    texto = (valor or "").strip()
    if not texto:
        return texto
    if len(texto) > 10:
        return _instante_com_milissegundos(texto)
    hora = "23:59:59.999" if fim_do_dia else "00:00:00.000"
    return f"{texto}T{hora}-03:00"
# 🔄 [FIM: SERVIÇO - MERCADOPAGO - FORMATO DATA]


# 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - INSTANTE COM MILISSEGUNDOS]
def _instante_com_milissegundos(texto: str) -> str:
    """Normaliza um ISO para `YYYY-MM-DDTHH:MM:SS.mmm±HH:MM` — o formato que a API aceita.

    Corta os microssegundos para 3 casas e devolve o fuso com dois-pontos. Fuso ausente cai no
    `-03:00` (o site e o Brasil/MLB). Texto imprevisivel passa como veio: o erro do Mercado Pago
    sera mais claro do que um formato inventado aqui.
    """
    try:
        instante = datetime.fromisoformat(texto)
    except ValueError:
        return texto
    fuso = instante.strftime("%z")
    fuso = f"{fuso[:3]}:{fuso[3:]}" if len(fuso) == 5 else "-03:00"
    return f"{instante:%Y-%m-%dT%H:%M:%S}.{instante.microsecond // 1000:03d}{fuso}"
# 🔄 [FIM: SERVIÇO - MERCADOPAGO - INSTANTE COM MILISSEGUNDOS]


# 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - MERCADOPAGO CLIENT]
def mercadopago_client() -> MercadoPagoClient:
    """Cliente configurado pelo ambiente. Levanta se nao houver como autenticar."""
    if not settings.mercadopago_configured:
        raise MercadoPagoError(
            "MERCADOPAGO_CLIENT_ID/MERCADOPAGO_CLIENT_SECRET (ou MERCADOPAGO_ACCESS_TOKEN) "
            "nao configurados no backend/.env."
        )
    return MercadoPagoClient(
        settings.mercadopago_api_url,
        client_id=settings.mercadopago_client_id,
        client_secret=settings.mercadopago_client_secret,
        access_token=settings.mercadopago_access_token,
    )
# 🔄 [FIM: SERVIÇO - MERCADOPAGO - MERCADOPAGO CLIENT]
# 🔄 [FIM: SERVIÇO - MERCADOPAGO]
