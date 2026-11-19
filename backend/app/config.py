# 🚀 [INÍCIO: BACKEND - CONFIG]
"""Configuracao do backend, lida de `backend/.env` (veja `.env.example`)."""
from __future__ import annotations

import logging
import os
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent

logger = logging.getLogger(__name__)

# Parametros que so valem para drivers libpq/psycopg2. O painel do Supabase entrega a
# string do pooler com `?pgbouncer=true`, mas o psycopg3 NAO conhece essa opcao e a
# conexao falha com "invalid connection option". No psycopg3 o equivalente e
# `prepare_threshold=None`, ja configurado em `db.py`.
LIBPQ_ONLY_PARAMS = {"pgbouncer"}


# 🚀 [INÍCIO: BACKEND - CONFIG - STRIP LIBPQ ONLY PARAMS]
def _strip_libpq_only_params(url: str) -> str:
    """Remove da URL os parametros que apenas o libpq entende."""
    partes = urlsplit(url)
    if not partes.query:
        return url

    original = parse_qsl(partes.query, keep_blank_values=True)
    filtrados = [(k, v) for k, v in original if k.lower() not in LIBPQ_ONLY_PARAMS]
    if len(filtrados) == len(original):
        return url

    return urlunsplit(partes._replace(query=urlencode(filtrados)))
# 🚀 [FIM: BACKEND - CONFIG - STRIP LIBPQ ONLY PARAMS]


# 🚀 [INÍCIO: BACKEND - CONFIG - NORMALIZE DB URL]
def _normalize_db_url(url: str) -> str:
    """Ajusta a URL do painel do Supabase para o driver usado pelo backend.

    - Aceita `postgres://` (formato antigo) e `postgresql://` (atual).
    - Garante o driver `postgresql+psycopg://` (psycopg3).
    - Descarta parametros que so o libpq entende (veja `LIBPQ_ONLY_PARAMS`).
    """
    url = url.strip()
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql://", 1)
    if url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg://", 1)
    return _strip_libpq_only_params(url)
# 🚀 [FIM: BACKEND - CONFIG - NORMALIZE DB URL]


# 🚀 [INÍCIO: BACKEND - CONFIG - ENV SUMMARY]
def env_summary() -> dict[str, int]:
    """Quantas variaveis de cada grupo o processo enxerga (contagens, nunca valores).

    Serve para separar "valor errado" de "variavel nao chegou": se o processo ve
    `SUPABASE_`: 0, o painel nao injetou nada nesse servico — o problema esta no vinculo
    entre o painel e o processo, nao no conteudo. Se ve 3, as variaveis chegaram e o que
    falta e valor. Nomes e valores nunca aparecem, apenas a contagem por prefixo.
    """
    grupos = ("SUPABASE_", "PLUGGY_", "MERCADOPAGO_")
    contagem = {prefixo: 0 for prefixo in grupos}
    for nome in os.environ:
        maiusculo = nome.upper()
        for prefixo in grupos:
            if maiusculo.startswith(prefixo):
                contagem[prefixo] += 1
    return contagem
# 🚀 [FIM: BACKEND - CONFIG - ENV SUMMARY]


# 🚀 [INÍCIO: BACKEND - CONFIG - SETTINGS]
class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    @model_validator(mode="before")
    @classmethod
    def _valor_vazio_e_nao_definido(cls, dados: Any) -> Any:
        """Trata valor VAZIO como "nao definido" (volta ao default).

        Uma variavel criada sem valor no painel do host (ex.: `PLUGGY_INCLUDE_SANDBOX=`)
        quebraria a validacao do booleano e a API **nao subiria** — o deploy ficaria
        reiniciando sem nunca ficar saudavel. Aqui o campo cai no default em vez de derrubar
        o boot.

        Nao usamos `env_ignore_empty` porque ele descarta o valor vazio ANTES do merge com o
        arquivo `.env`, e a suite de testes depende justamente de uma variavel vazia
        sobrescrever o `.env` de quem roda (isolamento).
        """
        if isinstance(dados, dict):
            return {chave: valor for chave, valor in dados.items() if valor != ""}
        return dados

    # Supabase
    supabase_db_url: str = ""
    # Conexao DIRETA/session pooler (porta 5432) usada apenas pelas migracoes do Alembic:
    # DDL no transaction pooler (6543) nao e confiavel. Se vazia, cai na `supabase_db_url`.
    supabase_migration_db_url: str = ""
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    # Object Storage (F1): bucket PRIVADO onde o arquivo ORIGINAL do lote fica guardado — e de
    # onde o worker o recupera depois. Acesso SO pelo servidor, com a `service_role` (nunca no
    # frontend). Default `imports`; crie o bucket no painel do Supabase se usar outro nome.
    supabase_storage_bucket: str = "imports"

    # ============ Web Push (lembretes das metas) ============
    # Chaves VAPID do Web Push. Sem elas a funcao fica DESLIGADA (a tela mostra "indisponivel") e
    # nada quebra: e integracao OPCIONAL, como a fila de importacao. O PAR de chaves fica SOMENTE
    # no servidor; o navegador recebe apenas a publica (`GET /api/push/key`). Gere com
    # `py_vapid`/`pywebpush` (ver docs/operacao.md) e configure nas variaveis do Render.
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    # Contato do emissor exigido pelo protocolo (mailto: ou URL).
    vapid_subject: str = "mailto:contato@fincontrol.app"

    # Pluggy (Open Finance). A documentacao chama estas chaves de "extremely sensitive":
    # ficam SOMENTE no servidor. O navegador recebe apenas o connect token, que tem escopo
    # minimo (GET /items/:id e /accounts?itemId) e expira em 30 minutos.
    pluggy_client_id: str = ""
    pluggy_client_secret: str = ""
    pluggy_api_url: str = "https://api.pluggy.ai"
    # Webhook (opcional): a Pluggy chama de volta quando um item muda. A URL e montada por
    # nos no connect token, com o segredo na query — porque o endpoint e PUBLICO e a Pluggy
    # nao assina o corpo por padrao.
    pluggy_webhook_url: str = ""
    pluggy_webhook_secret: str = ""
    # URI de retorno do fluxo OAuth de alguns conectores. A Pluggy EXIGE esse campo no
    # connect token para conseguir fechar/redirecionar a janela depois da confirmação no app
    # do banco (sem ele, o widget trava com erro apos a aprovacao). Precisa ser HTTPS ou um
    # deep link — a Pluggy recusa http e localhost.
    pluggy_oauth_redirect_uri: str = ""
    # Liga os conectores de TESTE (Sandbox) mesmo em producao, para validar a integracao
    # ponta a ponta sem abrir mao do `APP_ENV=production` (que e quem protege o resto).
    # `None` (padrao) = comportamento historico: ligado fora de producao, desligado em producao.
    pluggy_include_sandbox: bool | None = None
    # Forca o popup do OAuth a abrir no NAVEGADOR do sistema, em vez de dentro do iframe do
    # widget. Alguns provedores (ex.: Mercado Pago) recusam ser emoldurados, e o fluxo morre
    # com "There was a connection error". Ligado por padrao porque so afeta conectores OAuth
    # (nos demais nada muda); `PLUGGY_FORCE_OAUTH_BROWSER=false` volta ao comportamento antigo.
    pluggy_force_oauth_in_browser: bool = True

    # ============ Mercado Pago (integracao PESSOAL, nao comercial) ============
    # Recurso privado do dono deste servidor. A versao comercializada sai com
    # `MERCADOPAGO_ENABLED` ausente/false: ai nem o card aparece na tela e nem os
    # endpoints respondem. As credenciais ficam SOMENTE aqui, no servidor — o navegador
    # nunca as ve.
    mercadopago_enabled: bool = False
    mercadopago_client_id: str = ""
    mercadopago_client_secret: str = ""
    # Token de acesso do painel (opcional). Preenchido, dispensa o fluxo client_credentials.
    mercadopago_access_token: str = ""
    # Base da API (nao mude, exceto se o Mercado Pago anunciar outro endereco).
    mercadopago_api_url: str = "https://api.mercadopago.com"
    # Janela (em dias, a partir de hoje) da busca de movimentacoes.
    mercadopago_begin_days: int = 90
    # Segredo do webhook (opcional). A URL e montada por nos e registrada no painel do MP:
    #   https://<api>/api/mercadopago/webhook?secret=<SEGREDO>
    mercadopago_webhook_secret: str = ""
    # Dono(s) da funcao. `OWNER_USER_IDS` casa o `sub` do Supabase (estavel, recomendado em
    # producao); `OWNER_EMAILS` e a conveniencia. Vazio em producao = NINGUEM usa (negar por
    # padrao), para a versao comercializada nunca expor a funcao por esquecimento.
    mercadopago_owner_user_ids: str = ""
    mercadopago_owner_emails: str = ""

    # ============ Fila de importacao (F1) ============
    # O lote grande sai de dentro da requisicao: vira um job com estado, consumido por um worker
    # no MESMO processo (decisao 9A — cabe no plano gratuito, sem infra extra). Desligar o
    # consumidor e o que os testes fazem para o loop nao competir com o `TestClient`.
    import_worker_enabled: bool = True
    # Espera entre ciclos do worker, em ms. Processar UM job por ciclo e proposital: o objetivo
    # nao e escoar fila, e tirar o trabalho pesado de dentro da requisicao sem derrubar a API.
    import_worker_interval_ms: int = 2000
    # Teto do arquivo aceito no upload ASSINCRONO, validado ANTES de ler o arquivo inteiro (F6.2):
    # o excedente nunca e materializado em memoria.
    max_import_bytes: int = 25 * 1024 * 1024

    # ============ Rate limiting (F6) ============
    # Janela deslizante EM MEMORIA (uma instancia hoje; com mais de uma, o mesmo modulo troca o
    # backend por Redis sem mudar chamadores — decisao 9B). Ligado por padrao; a suite de testes
    # desliga (`RATE_LIMIT_ENABLED=false`) porque dispara centenas de requisicoes seguidas.
    rate_limit_enabled: bool = True
    # Limites por minuto, por grupo de rota (decisao fechada no P3 §11.5). `/api/imports*` e o
    # mais restrito: cada chamada custa a deduplicacao do lote inteiro. `0` desliga um grupo.
    rate_limit_imports_per_minute: int = 10
    rate_limit_writes_per_minute: int = 120
    rate_limit_reads_per_minute: int = 600

    # ============ Observabilidade (F5) ============
    # DSN do Sentry (backend). VAZIO = Sentry desligado (o boot continua normal): a chave nao e
    # versionada. `SENTRY_DSN` e usada no `services/observability.py`, que integra com o handler
    # de erro nao tratado — sempre com `before_send` passando por `logs.sem_segredo`, para nunca
    # enviar conninfo/JWT.
    sentry_dsn: str = ""
    # Amostragem de performance BAIXA de proposito: o objetivo e enxergar erro e lentidao sem
    # estourar a cota do plano gratuito.
    sentry_traces_sample_rate: float = 0.1

    # App
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    # Dominios que a API aceita no header Host (separados por virgula). Vazio = aceita
    # qualquer um (comodo em desenvolvimento). Em producao, aponte para o dominio real:
    # sem isso, um Host forjado poderia enganar quem monta links absolutos.
    allowed_hosts: str = ""
    app_env: str = "development"
    auth_enabled: bool = False
    seed_demo_data: bool = False
    # Chave de operador das rotas de infraestrutura (`X-Admin-Key`). Obrigatoria em producao.
    admin_api_key: str = ""
    # E-mails autorizados a usar a API (separados por virgula). Vazio = qualquer conta do
    # projeto. O app e de dono unico: preencher isto e a ultima linha de defesa, e vale
    # mesmo que o cadastro do Supabase esteja aberto e alguem consiga criar uma conta —
    # sem a lista, essa conta chamaria `/api/bootstrap` e levaria para si o acervo sem dono.
    allowed_emails: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        """Origens liberadas para o navegador (separadas por virgula).

        A barra no fim e descartada: o cabecalho `Origin` que o navegador envia tem sempre
        a forma `esquema://host[:port]`, **sem** caminho. Ou seja, `https://site.com/`
        configurado no painel nunca casaria com o `https://site.com` que chega — foi o que
        deixou o primeiro deploy do site sem conseguir falar com a API.
        """
        origens: list[str] = []
        for bruto in self.cors_origins.split(","):
            origem = bruto.strip()
            if "://" in origem:
                esquema, _, resto = origem.partition("://")
                if resto:
                    origem = f"{esquema}://{resto.rstrip('/')}"
            if origem:
                origens.append(origem)
        return origens

    @property
    def allowed_hosts_list(self) -> list[str]:
        """Dominios aceitos no header Host (vazio = sem restricao)."""
        return [host.strip() for host in self.allowed_hosts.split(",") if host.strip()]

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() in {"production", "prod"}

    @property
    def allowed_email_list(self) -> list[str]:
        """E-mails autorizados, em minusculas (a parte do dominio nao diferencia maiusculas)."""
        return [email.strip().lower() for email in self.allowed_emails.split(",") if email.strip()]

    def is_email_allowed(self, email: str | None) -> bool:
        """`True` se a conta pode usar a API.

        Lista vazia = sem restricao (desenvolvimento). Com a lista preenchida, um token sem
        `email` tambem e recusado: negar por padrao e o comportamento seguro, e a app so
        oferece login por e-mail/senha, Google e Apple — todos com e-mail verificado.
        """
        permitidos = self.allowed_email_list
        if not permitidos:
            return True
        if not email:
            return False
        return email.strip().lower() in permitidos

    @property
    def pluggy_configured(self) -> bool:
        """`True` quando as duas chaves da Pluggy estao preenchidas."""
        return bool(self.pluggy_client_id.strip() and self.pluggy_client_secret.strip())

    # ============ Object Storage + fila de importacao (F1) ============

    @property
    def storage_configured(self) -> bool:
        """`True` quando ha como falar com o Storage (URL + service_role + bucket).

        O bucket e PRIVADO e a credencial e a `service_role`: por isso o servidor exige as tres
        coisas antes de aceitar um upload ou de subir o worker em producao.
        """
        return bool(
            self.supabase_url.strip()
            and self.supabase_service_role_key.strip()
            and self.supabase_storage_bucket.strip()
        )

    @property
    def push_configured(self) -> bool:
        """`True` quando as chaves VAPID estao preenchidas (Web Push ligado).

        Sem elas, `services/push.py` nao envia nada e `GET /api/push/key` responde 503 — a tela
        mostra "indisponivel". E uma integracao OPCIONAL: nao derruba o boot.
        """
        return bool(self.vapid_public_key.strip() and self.vapid_private_key.strip())

    @property
    def fila_de_importacao_ativa(self) -> bool:
        """O worker da fila deve RODAR neste processo?

        Precisa das DUAS coisas: a feature ligada (`IMPORT_WORKER_ENABLED`) **e** o Storage
        configurado — o worker guarda o arquivo original do lote no bucket.

        Sem Storage a fila fica **desligada com aviso**, em vez de derrubar a API inteira: a fila
        e uma OTIMIZACAO para lotes grandes, e um app sem ela continua importando (pelo caminho
        sincrono, com teto maior). Antes, faltar `SUPABASE_SERVICE_ROLE_KEY` fazia o deploy
        inteiro falhar no startup — o backend ficou servindo uma versao antiga por isso.
        """
        return self.import_worker_enabled and self.storage_configured

    # ============ Mercado Pago (integracao pessoal) ============

    @property
    def mercadopago_configured(self) -> bool:
        """`True` quando ha como autenticar no Mercado Pago.

        Vale o token estatico do painel OU o par `client_id`/`client_secret` (fluxo
        `client_credentials`, que acessa os proprios recursos sem interacao do usuario).
        """
        if self.mercadopago_access_token.strip():
            return True
        return bool(
            self.mercadopago_client_id.strip() and self.mercadopago_client_secret.strip()
        )

    @property
    def mercadopago_ready(self) -> bool:
        """A funcao esta LIGADA e configurada? (nao diz nada sobre QUEM pode usar)."""
        return self.mercadopago_enabled and self.mercadopago_configured

    @property
    def mercadopago_owner_user_id_list(self) -> list[str]:
        """Ids de usuario (o `sub` do Supabase) autorizados a usar a funcao."""
        return [valor.strip() for valor in self.mercadopago_owner_user_ids.split(",") if valor.strip()]

    @property
    def mercadopago_owner_email_list(self) -> list[str]:
        """E-mails autorizados (minusculos: a parte do dominio nao diferencia maiusculas)."""
        return [valor.strip().lower() for valor in self.mercadopago_owner_emails.split(",") if valor.strip()]

    def is_mercadopago_owner(self, user_id: str | None, email: str | None) -> bool:
        """`True` se ESTA identidade pode usar a integracao pessoal do Mercado Pago.

        Camadas (todas precisam valer):

        - a funcao precisa estar ligada E configurada (`mercadopago_ready`);
        - a identidade precisa casar por `user_id` OU `email` com um dono configurado.

        Dono vazio em producao = **ninguem** (negar por padrao): a versao comercializada
        nunca expoe a funcao por esquecimento. Fora de producao, dono vazio libera —
        conveniencia local, no mesmo espirito de `require_operator_key`.
        """
        if not self.mercadopago_ready:
            return False

        ids = self.mercadopago_owner_user_id_list
        emails = self.mercadopago_owner_email_list
        if not ids and not emails:
            return not self.is_production

        if user_id and user_id in ids:
            return True
        if email and email.strip().lower() in emails:
            return True
        return False

    @property
    def oauth_redirect_uri(self) -> str:
        """URI de retorno do OAuth aceita pela Pluggy (HTTPS ou deep link).

        Prefere `PLUGGY_OAUTH_REDIRECT_URI`; sem ela, usa a primeira origem HTTPS do CORS —
        que em producao e o proprio site (`https://...pages.dev`). Devolve vazio quando nao ha
        nenhuma (ex.: desenvolvimento em localhost, que a Pluggy recusaria): ai o campo
        simplesmente nao vai no connect token.
        """
        explicito = self.pluggy_oauth_redirect_uri.strip()
        if explicito:
            return explicito
        for origem in self.cors_origin_list:
            if origem.startswith("https://"):
                return origem
        return ""

    @property
    def include_sandbox(self) -> bool:
        """Os conectores de TESTE (Sandbox) aparecem no widget?

        Padrao historico: ligados fora de producao (a Pluggy diz que o Sandbox "nao e para uso
        em producao") e desligados em producao. `PLUGGY_INCLUDE_SANDBOX` permite abrir a
        excecao explicitamente — util para validar a integracao ponta a ponta em producao
        sem mexer no `APP_ENV`.
        """
        if self.pluggy_include_sandbox is not None:
            return self.pluggy_include_sandbox
        return not self.is_production

    def missing_required_settings(self) -> list[str]:
        """Nomes das configuracoes obrigatorias que estao VAZIAS (nunca os valores).

        Existe para o `/api/health` responder algo acionavel: "degradado" sozinho nao diz
        se falta a URL do banco, a do projeto ou as chaves da Pluggy. Nomes de variavel nao
        sao segredo (estao documentados), e o valor nunca aparece.
        """
        faltando: list[str] = []
        if not self.supabase_db_url.strip():
            faltando.append("SUPABASE_DB_URL")
        if not self.supabase_url.strip():
            faltando.append("SUPABASE_URL")
        if not self.admin_api_key.strip():
            faltando.append("ADMIN_API_KEY")
        if self.is_production and not self.allowed_email_list:
            faltando.append("ALLOWED_EMAILS")
        if not self.pluggy_configured:
            faltando.append("PLUGGY_CLIENT_ID/PLUGGY_CLIENT_SECRET")
        if self.mercadopago_enabled and not self.mercadopago_configured:
            faltando.append("MERCADOPAGO_CLIENT_ID/MERCADOPAGO_CLIENT_SECRET")
        if self.is_production and self.import_worker_enabled and not self.storage_configured:
            faltando.append("SUPABASE_STORAGE_BUCKET/SUPABASE_SERVICE_ROLE_KEY")
        return faltando

    @property
    def database_url(self) -> str:
        """URL da app (pooler 6543) com o driver psycopg3 garantido."""
        return _normalize_db_url(self.supabase_db_url)

    @property
    def migration_database_url(self) -> str:
        """URL das MIGRACOES (Alembic): conexao direta (5432), que aceita DDL.

        Cai na URL da app quando a especifica nao esta configurada — o que serve para
        bancos locais/SQLite.
        """
        return _normalize_db_url(self.supabase_migration_db_url or self.supabase_db_url)


settings = Settings()
# 🚀 [FIM: BACKEND - CONFIG - SETTINGS]


# 🚀 [INÍCIO: BACKEND - CONFIG - VALIDATE RUNTIME SETTINGS]
def validate_runtime_settings() -> None:
    """Recusa subir com configuracao insegura quando `APP_ENV=production`.

    Em producao o backend guarda dado financeiro real, entao duas coisas nao podem
    faltar: autenticacao ligada (sem ela qualquer um le e escreve tudo, e o header
    `X-User-Id` permite se passar por qualquer usuario) e a chave de operador que
    protege as rotas de infraestrutura (`/api/admin/seed`).

    Levanta `RuntimeError` — chamado no startup (`main.py`), de proposito: e melhor a
    API nao subir do que subir aberta.
    """
    if not settings.is_production:
        return

    problems: list[str] = []
    if not settings.auth_enabled:
        problems.append(
            "AUTH_ENABLED precisa ser 'true' em producao (sem isso as rotas ficam abertas "
            "e o header X-User-Id permite impersonar qualquer usuario)."
        )
    if not settings.admin_api_key.strip():
        problems.append("ADMIN_API_KEY precisa estar definida em producao.")

    if problems:
        raise RuntimeError("Configuracao insegura para producao: " + " ".join(problems))

    # A fila de importacao precisa do Storage (o worker guarda o arquivo do lote no bucket). Ela
    # NAO derruba mais o boot: sem Storage o worker fica DESLIGADO (`fila_de_importacao_ativa`) com
    # este aviso, e os lotes grandes usam o caminho SINCRONO (teto maior em `api.ts`).
    #
    # Por que nao bloquear: e uma integracao OPCIONAL. Recusar subir por causa dela deixou o
    # backend preso numa versao antiga — todo deploy terminava em "Application startup failed.
    # Exiting." e as correcoes nunca chegavam ao ar.
    if settings.import_worker_enabled and not settings.storage_configured:
        logger.warning(
            "Fila de importacao DESLIGADA: SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY/"
            "SUPABASE_STORAGE_BUCKET nao configurados. Lotes grandes vao pelo caminho sincrono."
        )
# 🚀 [FIM: BACKEND - CONFIG - VALIDATE RUNTIME SETTINGS]
# 🚀 [FIM: BACKEND - CONFIG]
