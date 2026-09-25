# 🧪 [INÍCIO: TESTE - CONFIG]
"""Testes da normalizacao da URL do banco (`config._normalize_db_url`).

Cobrem as duas armadilhas reais ao colar a string do painel do Supabase:

1. O painel entrega a conexao do pooler com `?pgbouncer=true`, que e opcao do
   libpq/psycopg2 — o psycopg3 rejeita ("invalid connection option") e o backend
   derrubava a conexao da app (a das migracoes, sem esse parametro, funcionava).
2. O esquema vem como `postgresql://` (ou `postgres://`, nos projetos antigos) e o
   backend precisa do driver explicito `postgresql+psycopg://`.

E, pela mesma familia de problemas, a leitura de `CORS_ORIGINS`: a barra no fim de uma
origem no painel nunca casa com o `Origin` que o navegador envia.
"""
from __future__ import annotations

import pytest

from backend.app.config import _normalize_db_url, _strip_libpq_only_params, settings

BASE = "postgresql://postgres.ref:S3nh4%40f0rte@aws-0-sa-east-1.pooler.supabase.com"


# 🧪 [INÍCIO: TESTE - TEST ADICIONA O DRIVER PSYCOPG3]
def test_adiciona_o_driver_psycopg3() -> None:
    assert _normalize_db_url(f"{BASE}:6543/postgres").startswith(
        "postgresql+psycopg://postgres.ref"
    )
# 🧪 [FIM: TESTE - TEST ADICIONA O DRIVER PSYCOPG3]


# 🧪 [INÍCIO: TESTE - TEST ACEITA O ESQUEMA ANTIGO POSTGRES]
def test_aceita_o_esquema_antigo_postgres() -> None:
    url = _normalize_db_url("postgres://postgres.ref:senha@host:5432/postgres")
    assert url.startswith("postgresql+psycopg://")
# 🧪 [FIM: TESTE - TEST ACEITA O ESQUEMA ANTIGO POSTGRES]


# 🧪 [INÍCIO: TESTE - TEST REMOVE O PARAMETRO PGBOUNCER DO PAINEL]
def test_remove_o_parametro_pgbouncer_do_painel() -> None:
    url = _normalize_db_url(f"{BASE}:6543/postgres?pgbouncer=true")

    assert "pgbouncer" not in url
    assert url.endswith(":6543/postgres")
# 🧪 [FIM: TESTE - TEST REMOVE O PARAMETRO PGBOUNCER DO PAINEL]


# 🧪 [INÍCIO: TESTE - TEST PRESERVA PARAMETROS UTEIS AO PSYCOPG3]
def test_preserva_parametros_uteis_ao_psycopg3() -> None:
    url = _normalize_db_url(f"{BASE}:6543/postgres?sslmode=require")

    assert url.endswith("?sslmode=require")
# 🧪 [FIM: TESTE - TEST PRESERVA PARAMETROS UTEIS AO PSYCOPG3]


# 🧪 [INÍCIO: TESTE - TEST MANTEM A SENHA CODIFICADA INTACTA]
def test_mantem_a_senha_codificada_intacta() -> None:
    url = _normalize_db_url(f"{BASE}:6543/postgres?pgbouncer=true")

    assert "S3nh4%40f0rte" in url
# 🧪 [FIM: TESTE - TEST MANTEM A SENHA CODIFICADA INTACTA]


# 🧪 [INÍCIO: TESTE - TEST URL SEM QUERY NAO E ALTERADA]
def test_url_sem_query_nao_e_alterada() -> None:
    url = f"{BASE}:5432/postgres"

    assert _strip_libpq_only_params(url) == url
# 🧪 [FIM: TESTE - TEST URL SEM QUERY NAO E ALTERADA]


# 🧪 [INÍCIO: TESTE - TEST REMOVE PGBOUNCER ENTRE OUTROS PARAMETRO]
def test_remove_pgbouncer_entre_outros_parametros() -> None:
    url = _normalize_db_url(f"{BASE}:6543/postgres?pgbouncer=true&sslmode=require")

    assert "pgbouncer" not in url
    assert "sslmode=require" in url
# 🧪 [FIM: TESTE - TEST REMOVE PGBOUNCER ENTRE OUTROS PARAMETRO]


# 🧪 [INÍCIO: TESTE - TEST CORS DESCARTA A BARRA FINAL]
def test_cors_descarta_a_barra_final(monkeypatch: pytest.MonkeyPatch) -> None:
    """O `Origin` do navegador nunca traz caminho, entao uma barra no fim nunca casaria.

    Foi o que deixou o primeiro deploy do site sem falar com a API: o valor salvo no painel
    era `https://site.com/` e o navegador envia `https://site.com`.
    """
    monkeypatch.setattr(settings, "cors_origins", "https://site.com/, http://localhost:5173")

    assert settings.cors_origin_list == ["https://site.com", "http://localhost:5173"]
# 🧪 [FIM: TESTE - TEST CORS DESCARTA A BARRA FINAL]


# 🧪 [INÍCIO: TESTE - TEST CORS ACEITA LISTA COM ESPACOS]
def test_cors_aceita_lista_com_espacos(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "cors_origins", " https://a.com ,https://b.com ")

    assert settings.cors_origin_list == ["https://a.com", "https://b.com"]
# 🧪 [FIM: TESTE - TEST CORS ACEITA LISTA COM ESPACOS]


# 🧪 [INÍCIO: TESTE - TEST CORS IGNORA ENTRADAS VAZIAS]
def test_cors_ignora_entradas_vazias(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "cors_origins", "https://a.com,,")

    assert settings.cors_origin_list == ["https://a.com"]
# 🧪 [FIM: TESTE - TEST CORS IGNORA ENTRADAS VAZIAS]


# 🧪 [INÍCIO: TESTE - TEST CORS MANTEM PORTA E ESQUEMA]
def test_cors_mantem_porta_e_esquema(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "cors_origins", "http://127.0.0.1:5173/")

    assert settings.cors_origin_list == ["http://127.0.0.1:5173"]
# 🧪 [FIM: TESTE - TEST CORS MANTEM PORTA E ESQUEMA]


# 🧪 [INÍCIO: TESTE - TEST ALLOWED EMAILS NORMALIZA ESPACOS E MAIU]
def test_allowed_emails_normaliza_espacos_e_maiusculas(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "allowed_emails", " Eu@Exemplo.com , outro@exemplo.com ")

    assert settings.allowed_email_list == ["eu@exemplo.com", "outro@exemplo.com"]
    assert settings.is_email_allowed("EU@exemplo.COM")
# 🧪 [FIM: TESTE - TEST ALLOWED EMAILS NORMALIZA ESPACOS E MAIU]


# 🧪 [INÍCIO: TESTE - TEST LISTA DE EMAILS VAZIA LIBERA QUALQUER C]
def test_lista_de_emails_vazia_libera_qualquer_conta(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "allowed_emails", "")

    assert settings.is_email_allowed("qualquer@exemplo.com")
    assert settings.is_email_allowed(None)
# 🧪 [FIM: TESTE - TEST LISTA DE EMAILS VAZIA LIBERA QUALQUER C]


# 🧪 [INÍCIO: TESTE - TEST PRODUCAO SEM LISTA DE EMAILS AVISA NO D]
def test_producao_sem_lista_de_emails_avisa_no_diagnostico(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A lista e recomendada em producao; o `/api/health` a aponta enquanto estiver vazia."""
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "allowed_emails", "")
    assert "ALLOWED_EMAILS" in settings.missing_required_settings()

    monkeypatch.setattr(settings, "allowed_emails", "eu@exemplo.com")
    assert "ALLOWED_EMAILS" not in settings.missing_required_settings()
# 🧪 [FIM: TESTE - TEST PRODUCAO SEM LISTA DE EMAILS AVISA NO D]


# 🧪 [INÍCIO: TESTE - TEST DESENVOLVIMENTO NAO COBRA A LISTA DE EM]
def test_desenvolvimento_nao_cobra_a_lista_de_emails(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "app_env", "development")
    monkeypatch.setattr(settings, "allowed_emails", "")

    assert "ALLOWED_EMAILS" not in settings.missing_required_settings()


# ============ Retorno do OAuth da Pluggy ============
# 🧪 [FIM: TESTE - TEST DESENVOLVIMENTO NAO COBRA A LISTA DE EM]


# 🧪 [INÍCIO: TESTE - TEST OAUTH REDIRECT URI USA A ORIGEM HTTPS D]
def test_oauth_redirect_uri_usa_a_origem_https_do_cors(monkeypatch: pytest.MonkeyPatch) -> None:
    """Sem configuracao explicita, vale o site publicado — nunca o localhost do dev.

    A Pluggy recusa `http`/`localhost`: se mandassemos a origem de desenvolvimento, a criacao
    do connect token falharia.
    """
    monkeypatch.setattr(settings, "pluggy_oauth_redirect_uri", "")
    monkeypatch.setattr(
        settings, "cors_origins", "http://localhost:5173,https://meu-site.pages.dev"
    )

    assert settings.oauth_redirect_uri == "https://meu-site.pages.dev"
# 🧪 [FIM: TESTE - TEST OAUTH REDIRECT URI USA A ORIGEM HTTPS D]


# 🧪 [INÍCIO: TESTE - TEST OAUTH REDIRECT URI EXPLICITO TEM PRIORI]
def test_oauth_redirect_uri_explicito_tem_prioridade(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "pluggy_oauth_redirect_uri", "myapp://retorno")
    monkeypatch.setattr(settings, "cors_origins", "https://meu-site.pages.dev")

    assert settings.oauth_redirect_uri == "myapp://retorno"
# 🧪 [FIM: TESTE - TEST OAUTH REDIRECT URI EXPLICITO TEM PRIORI]


# 🧪 [INÍCIO: TESTE - TEST OAUTH REDIRECT URI FICA VAZIO SEM HTTPS]
def test_oauth_redirect_uri_fica_vazio_sem_https(monkeypatch: pytest.MonkeyPatch) -> None:
    """Só localhost (desenvolvimento): melhor omitir o campo do que enviar algo que a Pluggy recusa."""
    monkeypatch.setattr(settings, "pluggy_oauth_redirect_uri", "")
    monkeypatch.setattr(settings, "cors_origins", "http://localhost:5173,http://127.0.0.1:5173")

    assert settings.oauth_redirect_uri == ""
# 🧪 [FIM: TESTE - TEST OAUTH REDIRECT URI FICA VAZIO SEM HTTPS]


# 🧪 [INÍCIO: TESTE - TEST VARIAVEL VAZIA DE BOOLEANO NAO DERRUBA ]
def test_variavel_vazia_de_booleano_nao_derruba_o_boot(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criar uma variavel sem valor no painel (ex.: `PLUGGY_INCLUDE_SANDBOX=`) nao pode matar a API.

    Sem `env_ignore_empty`, o valor vazio quebra a validacao do booleano e o servico sobe
    reiniciando em loop sem nunca ficar saudavel.
    """
    monkeypatch.setenv("PLUGGY_INCLUDE_SANDBOX", "")

    from backend.app.config import Settings

    assert Settings().pluggy_include_sandbox is None


# ============ Conectores de teste (Sandbox) ============
# 🧪 [FIM: TESTE - TEST VARIAVEL VAZIA DE BOOLEANO NAO DERRUBA ]


# 🧪 [INÍCIO: TESTE - TEST SANDBOX LIGADO FORA DE PRODUCAO]
def test_sandbox_ligado_fora_de_producao(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "app_env", "development")
    monkeypatch.setattr(settings, "pluggy_include_sandbox", None)

    assert settings.include_sandbox is True
# 🧪 [FIM: TESTE - TEST SANDBOX LIGADO FORA DE PRODUCAO]


# 🧪 [INÍCIO: TESTE - TEST SANDBOX DESLIGADO EM PRODUCAO]
def test_sandbox_desligado_em_producao(monkeypatch: pytest.MonkeyPatch) -> None:
    """A Pluggy diz que o Sandbox nao e para uso em producao: fora de desenvolvimento, fora."""
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "pluggy_include_sandbox", None)

    assert settings.include_sandbox is False
# 🧪 [FIM: TESTE - TEST SANDBOX DESLIGADO EM PRODUCAO]


# 🧪 [INÍCIO: TESTE - TEST SANDBOX PODE SER LIGADO EM PRODUCAO EXP]
def test_sandbox_pode_ser_ligado_em_producao_explicitamente(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Validar a integracao ponta a ponta em producao sem rebaixar o `APP_ENV`."""
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "pluggy_include_sandbox", True)

    assert settings.include_sandbox is True
# 🧪 [FIM: TESTE - TEST SANDBOX PODE SER LIGADO EM PRODUCAO EXP]
# 🧪 [FIM: TESTE - CONFIG]
