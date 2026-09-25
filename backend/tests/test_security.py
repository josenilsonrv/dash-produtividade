# 🧪 [INÍCIO: TESTE - SECURITY]
"""Testes das travas de seguranca (S0).

Cobre o que a auditoria apontou como brecha real:

1. `/api/admin/seed` era escrita anonima em qualquer tabela — agora exige chave de operador.
2. `/api/admin/import-all` e `/api/admin/reset` aceitavam chamada **sem dono** (e o
   `import-all` faz `merge` por chave primaria, ou seja, sobrescrevia linha alheia).
3. Em producao a API subia com `AUTH_ENABLED=false` (todo mundo le/escreve, e o header
   `X-User-Id` permite impersonar qualquer usuario).
4. `ALGORITHMS` aceitava HS256 num fluxo baseado em JWKS (algorithm confusion).
5. `/api/health` publicava detalhe de infraestrutura.
"""
from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient
from jwt import PyJWKClientConnectionError, PyJWKClientError

from backend.app import security
from backend.app.config import env_summary, settings, validate_runtime_settings
from backend.app.main import app as fastapi_app
from backend.app.security import ALGORITHMS

INSECURE = {"app_env": "production", "auth_enabled": False, "admin_api_key": ""}


# ============ Configuracao de producao ============


# 🧪 [INÍCIO: TESTE - TEST PRODUCAO RECUSA SUBIR SEM AUTH E SEM CH]
def test_producao_recusa_subir_sem_auth_e_sem_chave(monkeypatch: pytest.MonkeyPatch) -> None:
    for key, value in INSECURE.items():
        monkeypatch.setattr(settings, key, value)

    with pytest.raises(RuntimeError) as erro:
        validate_runtime_settings()

    assert "AUTH_ENABLED" in str(erro.value)
    assert "ADMIN_API_KEY" in str(erro.value)
# 🧪 [FIM: TESTE - TEST PRODUCAO RECUSA SUBIR SEM AUTH E SEM CH]


# 🧪 [INÍCIO: TESTE - TEST PRODUCAO ACEITA CONFIGURACAO SEGURA]
def test_producao_aceita_configuracao_segura(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "auth_enabled", True)
    monkeypatch.setattr(settings, "admin_api_key", "chave-de-operador")

    validate_runtime_settings()  # nao levanta
# 🧪 [FIM: TESTE - TEST PRODUCAO ACEITA CONFIGURACAO SEGURA]


# 🧪 [INÍCIO: TESTE - TEST PRODUCAO SEM STORAGE NAO DERRUBA O BOOT]
def test_producao_sem_storage_nao_derruba_o_boot(monkeypatch: pytest.MonkeyPatch) -> None:
    """Storage e OPCIONAL: sem ele a API **sobe** e a fila fica DESLIGADA.

    Regressao do deploy preso: antes, faltar `SUPABASE_SERVICE_ROLE_KEY` fazia
    `validate_runtime_settings` levantar e o Render terminava em
    "Application startup failed. Exiting." — o backend ficou semanas servindo uma versao
    antiga e nenhuma correcao chegava ao ar.
    """
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "auth_enabled", True)
    monkeypatch.setattr(settings, "admin_api_key", "chave-de-operador")
    monkeypatch.setattr(settings, "import_worker_enabled", True)
    monkeypatch.setattr(settings, "supabase_url", "https://projeto.supabase.co")
    monkeypatch.setattr(settings, "supabase_service_role_key", "")
    monkeypatch.setattr(settings, "supabase_storage_bucket", "")

    validate_runtime_settings()  # NAO levanta

    assert settings.storage_configured is False
    assert settings.fila_de_importacao_ativa is False
# 🧪 [FIM: TESTE - TEST PRODUCAO SEM STORAGE NAO DERRUBA O BOOT]


# 🧪 [INÍCIO: TESTE - TEST COM STORAGE A FILA FICA ATIVA]
def test_com_storage_a_fila_fica_ativa(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "import_worker_enabled", True)
    monkeypatch.setattr(settings, "supabase_url", "https://projeto.supabase.co")
    monkeypatch.setattr(settings, "supabase_service_role_key", "segredo")
    monkeypatch.setattr(settings, "supabase_storage_bucket", "imports")

    assert settings.fila_de_importacao_ativa is True
# 🧪 [FIM: TESTE - TEST COM STORAGE A FILA FICA ATIVA]


# 🧪 [INÍCIO: TESTE - TEST DESLIGAR A FILA NO AMBIENTE DESATIVA O ]
def test_desligar_a_fila_no_ambiente_desativa_o_worker(monkeypatch: pytest.MonkeyPatch) -> None:
    """`IMPORT_WORKER_ENABLED=false` continua vencendo, mesmo com o Storage configurado."""
    monkeypatch.setattr(settings, "import_worker_enabled", False)
    monkeypatch.setattr(settings, "supabase_url", "https://projeto.supabase.co")
    monkeypatch.setattr(settings, "supabase_service_role_key", "segredo")
    monkeypatch.setattr(settings, "supabase_storage_bucket", "imports")

    assert settings.fila_de_importacao_ativa is False
# 🧪 [FIM: TESTE - TEST DESLIGAR A FILA NO AMBIENTE DESATIVA O ]


# 🧪 [INÍCIO: TESTE - TEST DESENVOLVIMENTO LIBERA CONFIGURACAO DE ]
def test_desenvolvimento_libera_configuracao_de_conveniencia(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Fora de producao, auth desligada continua valida (fluxo local e testes)."""
    for key, value in INSECURE.items():
        monkeypatch.setattr(settings, key, "development" if key == "app_env" else value)

    validate_runtime_settings()  # nao levanta
# 🧪 [FIM: TESTE - TEST DESENVOLVIMENTO LIBERA CONFIGURACAO DE ]


# 🧪 [INÍCIO: TESTE - TEST STARTUP RECUSA SUBIR COM CONFIGURACAO I]
def test_startup_recusa_subir_com_configuracao_insegura(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A guarda esta ligada no `lifespan`, nao so disponivel como funcao."""
    for key, value in INSECURE.items():
        monkeypatch.setattr(settings, key, value)

    with pytest.raises(RuntimeError):
        with TestClient(fastapi_app):
            pass


# ============ Chave de operador no /admin/seed ============
# 🧪 [FIM: TESTE - TEST STARTUP RECUSA SUBIR COM CONFIGURACAO I]


# 🧪 [INÍCIO: TESTE - TEST SEED EXIGE CHAVE DE OPERADOR QUANDO CON]
def test_seed_exige_chave_de_operador_quando_configurada(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "admin_api_key", "chave-de-operador")

    sem_chave = client.post("/api/admin/seed", json={"demo": True})
    assert sem_chave.status_code == 401, sem_chave.text

    chave_errada = client.post(
        "/api/admin/seed", json={"demo": True}, headers={"X-Admin-Key": "outra"}
    )
    assert chave_errada.status_code == 401, chave_errada.text

    assert client.get("/api/transactions").json() == []  # nada foi semeado

    com_chave = client.post(
        "/api/admin/seed", json={"demo": True}, headers={"X-Admin-Key": "chave-de-operador"}
    )
    assert com_chave.status_code == 200, com_chave.text
    assert com_chave.json()["transactions"] > 0
# 🧪 [FIM: TESTE - TEST SEED EXIGE CHAVE DE OPERADOR QUANDO CON]


# 🧪 [INÍCIO: TESTE - TEST SEED CONTINUA LIBERADO SEM CHAVE FORA D]
def test_seed_continua_liberado_sem_chave_fora_de_producao(client: TestClient) -> None:
    """Desenvolvimento: `ADMIN_API_KEY` vazia nao bloqueia o seed (conveniencia local)."""
    response = client.post("/api/admin/seed", json={"demo": True})
    assert response.status_code == 200, response.text


# ============ Chamada anonima em producao ============
# 🧪 [FIM: TESTE - TEST SEED CONTINUA LIBERADO SEM CHAVE FORA D]


# 🧪 [INÍCIO: TESTE - TEST IMPORT ALL RECUSA ANONIMO EM PRODUCAO]
def test_import_all_recusa_anonimo_em_producao(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "app_env", "production")

    response = client.post("/api/admin/import-all", json={"workspaces": [{"id": "w1"}]})
    assert response.status_code == 401, response.text
# 🧪 [FIM: TESTE - TEST IMPORT ALL RECUSA ANONIMO EM PRODUCAO]


# 🧪 [INÍCIO: TESTE - TEST RESET RECUSA ANONIMO EM PRODUCAO]
def test_reset_recusa_anonimo_em_producao(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "app_env", "production")
    client.post("/api/accounts", json={"id": "acc1", "workspaceId": "w1", "name": "Conta"})

    response = client.post("/api/admin/reset")
    assert response.status_code == 401, response.text
    assert client.get("/api/accounts").json() != []  # os dados continuam la


# ============ Escopo de posse no import-all ============
# 🧪 [FIM: TESTE - TEST RESET RECUSA ANONIMO EM PRODUCAO]


# 🧪 [INÍCIO: TESTE - TEST IMPORT ALL NAO SOBRESCREVE WORKSPACE DE]
def test_import_all_nao_sobrescreve_workspace_de_outro_usuario(client: TestClient) -> None:
    client.post(
        "/api/workspaces",
        json={"id": "wB", "name": "Do B", "type": "personal"},
        headers={"X-User-Id": "user-b"},
    )

    imported = client.post(
        "/api/admin/import-all",
        json={"workspaces": [{"id": "wB", "name": "Invadido", "userId": "user-a"}]},
        headers={"X-User-Id": "user-a"},
    ).json()

    assert imported == {"workspaces": 0}
    do_b = client.get("/api/workspaces", headers={"X-User-Id": "user-b"}).json()
    assert [w["name"] for w in do_b] == ["Do B"]
    assert client.get("/api/workspaces", headers={"X-User-Id": "user-a"}).json() == []
# 🧪 [FIM: TESTE - TEST IMPORT ALL NAO SOBRESCREVE WORKSPACE DE]


# 🧪 [INÍCIO: TESTE - TEST IMPORT ALL NAO ACEITA LANCAMENTO EM WOR]
def test_import_all_nao_aceita_lancamento_em_workspace_alheio(client: TestClient) -> None:
    client.post(
        "/api/workspaces",
        json={"id": "wB", "name": "Do B", "type": "personal"},
        headers={"X-User-Id": "user-b"},
    )

    imported = client.post(
        "/api/admin/import-all",
        json={
            "transactions": [
                {
                    "id": "tInvasora",
                    "workspaceId": "wB",
                    "type": "income",
                    "description": "Injetada",
                    "amount": 999,
                    "date": "2025-01-01",
                    "status": "paid",
                }
            ]
        },
        headers={"X-User-Id": "user-a"},
    ).json()

    assert imported == {"transactions": 0}
    assert client.get("/api/transactions", headers={"X-User-Id": "user-b"}).json() == []
# 🧪 [FIM: TESTE - TEST IMPORT ALL NAO ACEITA LANCAMENTO EM WOR]


# 🧪 [INÍCIO: TESTE - TEST IMPORT ALL ADOTA WORKSPACE SEM DONO]
def test_import_all_adota_workspace_sem_dono(client: TestClient) -> None:
    """Migracao do `localStorage`: o workspace que veio sem dono passa a ser do usuario.

    Sem esta regra, o primeiro import de quem ja usava o app nao teria workspace nenhum
    e todo o resto do backup seria recusado pelo filtro de posse.
    """
    client.post("/api/workspaces", json={"id": "wAntigo", "name": "Antigo", "type": "personal"})

    imported = client.post(
        "/api/admin/import-all",
        json={"workspaces": [{"id": "wAntigo", "name": "Antigo", "type": "personal"}]},
        headers={"X-User-Id": "user-a"},
    ).json()

    assert imported == {"workspaces": 1}
    meus = client.get("/api/workspaces", headers={"X-User-Id": "user-a"}).json()
    assert [w["id"] for w in meus] == ["wAntigo"]
# 🧪 [FIM: TESTE - TEST IMPORT ALL ADOTA WORKSPACE SEM DONO]


# 🧪 [INÍCIO: TESTE - TEST IMPORT ALL ACEITA FILHOS DE WORKSPACE R]
def test_import_all_aceita_filhos_de_workspace_recem_adotado(client: TestClient) -> None:
    """O workspace entra primeiro, entao os recursos filhos passam no filtro de posse."""
    client.post("/api/workspaces", json={"id": "wAntigo", "name": "Antigo", "type": "personal"})

    imported = client.post(
        "/api/admin/import-all",
        json={
            "workspaces": [{"id": "wAntigo", "name": "Antigo", "type": "personal"}],
            "accounts": [{"id": "accA", "workspaceId": "wAntigo", "name": "Conta", "balance": 10}],
        },
        headers={"X-User-Id": "user-a"},
    ).json()

    assert imported == {"workspaces": 1, "accounts": 1}
    contas = client.get("/api/accounts", headers={"X-User-Id": "user-a"}).json()
    assert [c["id"] for c in contas] == ["accA"]


# ============ Infraestrutura exposta ============
# 🧪 [FIM: TESTE - TEST IMPORT ALL ACEITA FILHOS DE WORKSPACE R]


# 🧪 [INÍCIO: TESTE - TEST HEALTH OMITE DETALHE DE INFRAESTRUTURA ]
def test_health_omite_detalhe_de_infraestrutura_em_producao(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Em producao nao vaza banco/contagem de recursos — mas diz o NOME do que falta."""
    monkeypatch.setattr(settings, "app_env", "production")

    body = client.get("/api/health").json()

    assert "database" not in body
    assert "authEnabled" not in body
    assert "resources" not in body
    assert body["status"] in {"ok", "degradado"}
# 🧪 [FIM: TESTE - TEST HEALTH OMITE DETALHE DE INFRAESTRUTURA ]


# 🧪 [INÍCIO: TESTE - TEST HEALTH DIZ QUAIS CONFIGURACOES FALTAM]
def test_health_diz_quais_configuracoes_faltam(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Diagnostico acionavel: nomes das variaveis vazias, nunca os valores."""
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "supabase_db_url", "")
    monkeypatch.setattr(settings, "supabase_url", "")
    monkeypatch.setattr(settings, "pluggy_client_id", "")
    monkeypatch.setattr(settings, "pluggy_client_secret", "")

    faltando = client.get("/api/health").json()["missing"]

    assert "SUPABASE_DB_URL" in faltando
    assert "SUPABASE_URL" in faltando
    assert "PLUGGY_CLIENT_ID/PLUGGY_CLIENT_SECRET" in faltando
    assert all(isinstance(item, str) and ":" not in item for item in faltando)
# 🧪 [FIM: TESTE - TEST HEALTH DIZ QUAIS CONFIGURACOES FALTAM]


# 🧪 [INÍCIO: TESTE - TEST HEALTH EXPLICA O VINCULO COM O PAINEL]
def test_health_explica_o_vinculo_com_o_painel(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Quando algo falta, o corpo diz desde quando o processo subiu e quantas variaveis ve.

    E isso que separa "valor errado" de "variavel nao vinculada a este servico".
    """
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "supabase_db_url", "")

    corpo = client.get("/api/health").json()

    assert "boot" in corpo
    assert set(corpo["envSeen"]) == {"SUPABASE_", "PLUGGY_", "MERCADOPAGO_"}
    assert all(isinstance(quantidade, int) for quantidade in corpo["envSeen"].values())
# 🧪 [FIM: TESTE - TEST HEALTH EXPLICA O VINCULO COM O PAINEL]


# 🧪 [INÍCIO: TESTE - TEST ENV SUMMARY CONTA POR PREFIXO SEM REVEL]
def test_env_summary_conta_por_prefixo_sem_revelar_valores(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("SUPABASE_ALGO_DO_TESTE", "valor-secreto")
    monkeypatch.setenv("PLUGGY_OUTRO_DO_TESTE", "valor-secreto")

    resumo = env_summary()

    assert resumo["SUPABASE_"] >= 1
    assert resumo["PLUGGY_"] >= 1
    assert "valor-secreto" not in str(resumo)
# 🧪 [FIM: TESTE - TEST ENV SUMMARY CONTA POR PREFIXO SEM REVEL]


# 🧪 [INÍCIO: TESTE - TEST HEALTH NAO LISTA O QUE ESTA CONFIGURADO]
def test_health_nao_lista_o_que_esta_configurado(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "supabase_db_url", "postgresql://usuario:senha@host:6543/postgres")
    monkeypatch.setattr(settings, "supabase_url", "https://exemplo.supabase.co")

    faltando = settings.missing_required_settings()

    assert "SUPABASE_DB_URL" not in faltando
    assert "SUPABASE_URL" not in faltando
# 🧪 [FIM: TESTE - TEST HEALTH NAO LISTA O QUE ESTA CONFIGURADO]


# 🧪 [INÍCIO: TESTE - TEST HEALTH DETALHA FORA DE PRODUCAO]
def test_health_detalha_fora_de_producao(client: TestClient) -> None:
    body = client.get("/api/health").json()

    assert {"status", "database", "authEnabled", "resources"} <= set(body)
# 🧪 [FIM: TESTE - TEST HEALTH DETALHA FORA DE PRODUCAO]


# 🧪 [INÍCIO: TESTE - TEST CABECALHOS DE SEGURANCA ESTAO PRESENTES]
def test_cabecalhos_de_seguranca_estao_presentes(client: TestClient) -> None:
    """Segunda linha de defesa do navegador: sem iframe, sem "farejar" tipo."""
    resposta = client.get("/api/health")

    assert resposta.headers["X-Content-Type-Options"] == "nosniff"
    assert resposta.headers["X-Frame-Options"] == "DENY"
    assert resposta.headers["Referrer-Policy"] == "no-referrer"
    assert "Permissions-Policy" in resposta.headers
# 🧪 [FIM: TESTE - TEST CABECALHOS DE SEGURANCA ESTAO PRESENTES]


# 🧪 [INÍCIO: TESTE - TEST HSTS SOMENTE EM PRODUCAO]
def test_hsts_somente_em_producao(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """HSTS só faz sentido atrás de HTTPS; em desenvolvimento ele atrapalharia o localhost."""
    assert "Strict-Transport-Security" not in client.get("/api/health").headers

    monkeypatch.setattr(settings, "app_env", "production")

    assert "Strict-Transport-Security" in client.get("/api/health").headers
# 🧪 [FIM: TESTE - TEST HSTS SOMENTE EM PRODUCAO]


# 🧪 [INÍCIO: TESTE - TEST DOCUMENTACAO FICA DISPONIVEL EM DESENVO]
def test_documentacao_fica_disponivel_em_desenvolvimento(client: TestClient) -> None:
    """Em produção `/docs` é desligado no import do `main` (docs_url=None)."""
    assert client.get("/docs").status_code == 200
    assert client.get("/openapi.json").status_code == 200
# 🧪 [FIM: TESTE - TEST DOCUMENTACAO FICA DISPONIVEL EM DESENVO]


# 🧪 [INÍCIO: TESTE - TEST ALGORITMOS DE TOKEN NAO ACEITAM HMAC]
def test_algoritmos_de_token_nao_aceitam_hmac() -> None:
    """HS256 num fluxo JWKS permitiria forjar token com a chave publica."""
    assert "HS256" not in ALGORITHMS
    assert ALGORITHMS == ["RS256", "ES256"]



# ============ Restricao por e-mail: o app e de dono unico ============
# 🧪 [FIM: TESTE - TEST ALGORITMOS DE TOKEN NAO ACEITAM HMAC]


# 🧪 [INÍCIO: TESTE - AUTENTICAR COMO]
def _autenticar_como(
    monkeypatch: pytest.MonkeyPatch, claims: dict[str, str], emails_permitidos: str
) -> None:
    """Forja um token VALIDO com os `claims` dados (a assinatura e testada na `decode_token`)."""
    monkeypatch.setattr(settings, "auth_enabled", True)
    monkeypatch.setattr(settings, "allowed_emails", emails_permitidos)
    monkeypatch.setattr(security, "decode_token", lambda _token: claims)
# 🧪 [FIM: TESTE - AUTENTICAR COMO]


# 🧪 [INÍCIO: TESTE - TEST EMAIL FORA DA LISTA E RECUSADO]
def test_email_fora_da_lista_e_recusado(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Token valido nao e o mesmo que conta autorizada: qualquer conta do projeto emite token."""
    _autenticar_como(monkeypatch, {"sub": "u-estranho", "email": "estranho@exemplo.com"}, "eu@exemplo.com")

    resposta = client.get("/api/workspaces", headers={"Authorization": "Bearer forjado"})

    assert resposta.status_code == 403
# 🧪 [FIM: TESTE - TEST EMAIL FORA DA LISTA E RECUSADO]


# 🧪 [INÍCIO: TESTE - TEST EMAIL DA LISTA PASSA]
def test_email_da_lista_passa(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _autenticar_como(monkeypatch, {"sub": "u-eu", "email": "eu@exemplo.com"}, "eu@exemplo.com")

    resposta = client.get("/api/workspaces", headers={"Authorization": "Bearer forjado"})

    assert resposta.status_code == 200
# 🧪 [FIM: TESTE - TEST EMAIL DA LISTA PASSA]


# 🧪 [INÍCIO: TESTE - TEST LISTA VAZIA NAO RESTRINGE]
def test_lista_vazia_nao_restringe(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Sem lista o comportamento e o de antes: desenvolvimento e testes seguem livres."""
    _autenticar_como(monkeypatch, {"sub": "u-x", "email": "qualquer@exemplo.com"}, "")

    assert client.get("/api/workspaces", headers={"Authorization": "Bearer x"}).status_code == 200
# 🧪 [FIM: TESTE - TEST LISTA VAZIA NAO RESTRINGE]


# 🧪 [INÍCIO: TESTE - TEST COMPARACAO DE EMAIL IGNORA MAIUSCULAS]
def test_comparacao_de_email_ignora_maiusculas(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """O dominio do e-mail nao diferencia maiusculas, e o provedor devolve como quer."""
    _autenticar_como(monkeypatch, {"sub": "u-eu", "email": "EU@exemplo.COM"}, " eu@Exemplo.com ")

    assert client.get("/api/workspaces", headers={"Authorization": "Bearer x"}).status_code == 200
# 🧪 [FIM: TESTE - TEST COMPARACAO DE EMAIL IGNORA MAIUSCULAS]


# 🧪 [INÍCIO: TESTE - TEST TOKEN SEM EMAIL E RECUSADO QUANDO HA LI]
def test_token_sem_email_e_recusado_quando_ha_lista(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Negar por padrao: sem `email` no token nao ha como saber se e o dono."""
    _autenticar_como(monkeypatch, {"sub": "u-sem-email"}, "eu@exemplo.com")

    assert client.get("/api/workspaces", headers={"Authorization": "Bearer x"}).status_code == 403
# 🧪 [FIM: TESTE - TEST TOKEN SEM EMAIL E RECUSADO QUANDO HA LI]


# 🧪 [INÍCIO: TESTE - TEST CONTA NAO AUTORIZADA NAO REIVINDICA O A]
def test_conta_nao_autorizada_nao_reivindica_o_acervo_sem_dono(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """O cenario que a lista existe para impedir.

    Sem a checagem, alguem que criasse uma conta no projeto chamaria `/api/bootstrap` e o
    acervo sem dono (dados antigos e de demonstracao) passaria a ser dele.
    """
    client.post("/api/workspaces", json={"id": "wSemDono", "name": "Sem dono", "type": "personal"})
    _autenticar_como(monkeypatch, {"sub": "u-estranho", "email": "estranho@exemplo.com"}, "eu@exemplo.com")

    resposta = client.post("/api/bootstrap", headers={"Authorization": "Bearer forjado"})

    assert resposta.status_code == 403

    # Com a autenticacao desligada (caminho de desenvolvimento) a lista nao filtra por dono:
    # o registro continua sem dono, ou seja, o bootstrap nao o transferiu para ninguem.
    monkeypatch.setattr(settings, "auth_enabled", False)
    restantes = client.get("/api/workspaces").json()
    assert [w["id"] for w in restantes] == ["wSemDono"]
    assert restantes[0]["userId"] is None


# ============ Validacao do token: instabilidade x token invalido ============
# 🧪 [FIM: TESTE - TEST CONTA NAO AUTORIZADA NAO REIVINDICA O A]


# 🧪 [INÍCIO: TESTE - TEST JWKS INDISPONIVEL VIRA 503 E NAO 401]
def test_jwks_indisponivel_vira_503_e_nao_401(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Falha ao BUSCAR o JWKS (rede/Cloudflare, ex.: HTTP 525) nao e token invalido.

    Se virasse 401, o app trataria como sessao quebrada e nao tentaria de novo (o retry do
    frontend so repete em >= 500). Com 503 a oscilacao passa despercebida.
    """
    monkeypatch.setattr(settings, "auth_enabled", True)
    monkeypatch.setattr(settings, "allowed_emails", "eu@exemplo.com")

    class ClienteSemRede:
        def get_signing_key_from_jwt(self, _token: str) -> object:
            raise PyJWKClientConnectionError("HTTP Error 525")

    monkeypatch.setattr(security, "_jwks_client", lambda: ClienteSemRede())

    resposta = client.get("/api/workspaces", headers={"Authorization": "Bearer x"})

    assert resposta.status_code == 503, resposta.text
# 🧪 [FIM: TESTE - TEST JWKS INDISPONIVEL VIRA 503 E NAO 401]


# 🧪 [INÍCIO: TESTE - TEST TOKEN ASSINADO COM CHAVE DESCONHECIDA C]
def test_token_assinado_com_chave_desconhecida_continua_401(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Erro de VALIDACAO (nao de rede) segue sendo 401 — o app nao deve repetir."""
    monkeypatch.setattr(settings, "auth_enabled", True)
    monkeypatch.setattr(settings, "allowed_emails", "eu@exemplo.com")

    class ClienteComChaveErrada:
        def get_signing_key_from_jwt(self, _token: str) -> object:
            raise PyJWKClientError("Unable to find a signing key that matches")

    monkeypatch.setattr(security, "_jwks_client", lambda: ClienteComChaveErrada())

    resposta = client.get("/api/workspaces", headers={"Authorization": "Bearer x"})

    assert resposta.status_code == 401, resposta.text


# ============ Diagnostico da Pluggy (dono unico) ============
# 🧪 [FIM: TESTE - TEST TOKEN ASSINADO COM CHAVE DESCONHECIDA C]


# 🧪 [INÍCIO: TESTE - TEST PLUGGY CHECK EXIGE CHAVE E NAO VAZA TOK]
def test_pluggy_check_exige_chave_e_nao_vaza_token(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """O relatorio so sai para quem tem a chave de operador — e nunca devolve o token."""
    monkeypatch.setattr(settings, "admin_api_key", "segredo-operador")

    sem_chave = client.get("/api/admin/pluggy-check")
    assert sem_chave.status_code == 401, sem_chave.text

    from backend.app.routers import admin

    class ClienteFalso:
        def api_key(self) -> str:
            return "chave-interna-nao-pode-vazar"

        def create_connect_token(
            self,
            client_user_id: str,
            webhook_url: str | None = None,
            item_id: str | None = None,
            oauth_redirect_uri: str | None = None,
        ) -> str:
            return "token-secreto-nao-pode-vazar"

        def get_item(self, item_id: str) -> dict[str, object]:
            return {
                "id": item_id,
                "status": "LOGIN_ERROR",
                "executionStatus": "ERROR",
                "connector": {"name": "Banco Teste"},
                "error": {"code": "OAuthError", "message": "callback falhou"},
            }

    monkeypatch.setattr(admin, "pluggy_client", lambda: ClienteFalso())
    monkeypatch.setattr(
        admin,
        "_chamada_de_auth",
        lambda *_args: {"status": 401, "corpo": "credencial recusada"},
    )

    resposta = client.get(
        "/api/admin/pluggy-check?itemId=item-que-falhou",
        headers={"X-Admin-Key": "segredo-operador"},
    )

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["autenticacao"] == "ok"
    assert corpo["connectToken"] == "ok"
    assert corpo["authCall"]["status"] == 401  # o cru, para o operador ver o motivo
    # O item inspecionado mostra o motivo real de uma conexão que falhou no fim do fluxo.
    assert corpo["item"]["status"] == "LOGIN_ERROR"
    assert corpo["item"]["connectorName"] == "Banco Teste"
    assert corpo["item"]["error"]["code"] == "OAuthError"
    serializado = json.dumps(corpo)
    assert "token-secreto" not in serializado
    assert "chave-interna" not in serializado
    # A impressao digital permite comparar com o ambiente local sem expor o valor.
    assert corpo["clientSecret"]["tamanho"] >= 0
    assert "hash" in corpo["clientSecret"]
    if settings.pluggy_client_secret:
        assert settings.pluggy_client_secret not in serializado
# 🧪 [FIM: TESTE - TEST PLUGGY CHECK EXIGE CHAVE E NAO VAZA TOK]
# 🧪 [FIM: TESTE - SECURITY]
