# 🚀 [INÍCIO: BACKEND - SECURITY]
"""Autenticacao via Supabase Auth (JWT) e escopo por usuario.

- Quando `AUTH_ENABLED=true`, o FastAPI valida o `Authorization: Bearer <jwt>` usando
  o JWKS publico do projeto Supabase (assinaturas RS256/ES256) e extrai o `sub`.
- Quando `AUTH_ENABLED=false` (desenvolvimento local), o usuario pode ser informado
  pelo header `X-User-Id` — util para testar multiusuario sem o Auth ligado. Isso
  **so existe fora de producao**: `validate_runtime_settings` recusa subir com
  `APP_ENV=production` e `AUTH_ENABLED=false`.
"""
from __future__ import annotations

import secrets
from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated

import jwt
from fastapi import Depends, Header, HTTPException, Request, status
from jwt import PyJWKClient, PyJWKClientConnectionError
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .models import Workspace

# Somente algoritmos ASSIMETRICOS. O fluxo e baseado em JWKS (chave publica), entao
# aceitar HS256 abriria "algorithm confusion" — o atacante assinaria um token usando a
# chave publica (conhecida) como segredo HMAC. O Supabase usa RS256/ES256.
ALGORITHMS = ["RS256", "ES256"]


@lru_cache(maxsize=1)
# 🚀 [INÍCIO: BACKEND - SECURITY - JWKS CLIENT]
def _jwks_client() -> PyJWKClient:
    if not settings.supabase_url:
        raise HTTPException(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            "SUPABASE_URL nao configurada para validar o token.",
        )
    url = f"{settings.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
    # Timeout curto: o default de 30 s ja e metade do que o navegador tolera antes de
    # desistir, e uma oscilacao do Cloudflare (HTTP 525) travaria a requisicao inteira.
    return PyJWKClient(url, timeout=10)
# 🚀 [FIM: BACKEND - SECURITY - JWKS CLIENT]


# 🚀 [INÍCIO: BACKEND - SECURITY - DECODE TOKEN]
def decode_token(token: str) -> dict:
    """Decodifica e valida o JWT do Supabase Auth (assinatura, emissor, publico e exp)."""
    try:
        signing_key = _jwks_client().get_signing_key_from_jwt(token).key
    except PyJWKClientConnectionError as exc:
        # Nao conseguimos buscar o JWKS (rede/Cloudflare, ex.: HTTP 525). Isso NAO e token
        # invalido: responder 401 faria o app tratar como sessao quebrada e nao tentar de
        # novo. Com 503 o frontend repete (`src/lib/retry.ts` repete >= 500) e o usuario
        # nem percebe a oscilacao.
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Nao foi possivel validar a sessao agora (JWKS do Supabase indisponivel). "
            "Tente de novo.",
        ) from exc
    except HTTPException:
        raise
    except Exception as exc:  # chave desconhecida, token malformado...
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, f"Token invalido: {exc}") from exc

    try:
        return jwt.decode(
            token,
            signing_key,
            algorithms=ALGORITHMS,
            audience="authenticated",
            issuer=f"{settings.supabase_url.rstrip('/')}/auth/v1",
        )
    except Exception as exc:  # token invalido/expirado
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, f"Token invalido: {exc}") from exc


@dataclass(frozen=True)
# 🚀 [FIM: BACKEND - SECURITY - DECODE TOKEN]
# 🚀 [INÍCIO: BACKEND - SECURITY - CURRENT USER]
class CurrentUser:
    """Identidade do usuario autenticado, com o nome de exibicao quando houver.

    `name` vem dos claims do provedor de login (o Google manda `user_metadata.full_name`) e
    existe para nomear o workspace criado no primeiro acesso — a pessoa pode renomear depois.
    Pode vir vazio (ex.: login por e-mail/senha sem nome cadastrado).
    """

    id: str
    email: str
    name: str
# 🚀 [FIM: BACKEND - SECURITY - CURRENT USER]


# 🚀 [INÍCIO: BACKEND - SECURITY - NOME DO USUARIO]
def _nome_do_usuario(claims: dict) -> str:
    """Nome de exibicao a partir dos claims do provedor.

    Mesma ordem que o frontend usa (`AuthContext.toAuthUser`): `full_name`, depois `name`.
    Diferente dele, NAO cai no e-mail: quem decide o texto final do workspace e o chamador.
    """
    meta = claims.get("user_metadata")
    if isinstance(meta, dict):
        nome = meta.get("full_name") or meta.get("name")
        if nome:
            return str(nome).strip()
    return ""
# 🚀 [FIM: BACKEND - SECURITY - NOME DO USUARIO]


# 🚀 [INÍCIO: BACKEND - SECURITY - IDENTIDADE]
def _identidade(claims: dict) -> CurrentUser:
    """Identidade a partir dos claims JA validados (mesmas regras em HTTP e WebSocket)."""
    subject = claims.get("sub")
    if not subject:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token sem `sub`.")

    # Ultima linha de defesa do app de dono unico. O token acima e VALIDO (assinatura e
    # emissor conferidos), mas valido nao e o mesmo que autorizado: qualquer conta do
    # projeto emite token. Sem esta checagem, alguem que criasse uma conta pela API do
    # Supabase chamaria `/api/bootstrap` e levaria para si o acervo sem dono.
    if not settings.is_email_allowed(claims.get("email")):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Conta nao autorizada neste servidor.",
        )

    return CurrentUser(
        id=str(subject),
        email=str(claims.get("email") or ""),
        name=_nome_do_usuario(claims),
    )
# 🚀 [FIM: BACKEND - SECURITY - IDENTIDADE]


# 🚀 [INÍCIO: BACKEND - SECURITY - USER FROM TOKEN]
def user_from_token(token: str) -> CurrentUser:
    """Identidade a partir do JWT cru — usado pelo WebSocket.

    O navegador NAO consegue definir o header `Authorization` em `new WebSocket`, entao o
    token chega pela query string. As regras sao exatamente as mesmas do HTTP: assinatura,
    emissor e a lista de e-mails autorizados (`ALLOWED_EMAILS`).
    """
    if not token.strip():
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token ausente.")
    return _identidade(decode_token(token.strip()))
# 🚀 [FIM: BACKEND - SECURITY - USER FROM TOKEN]


# 🚀 [INÍCIO: BACKEND - SECURITY - GET CURRENT USER]
def get_current_user(
    request: Request,
    authorization: Annotated[str | None, Header()] = None,
    x_user_id: Annotated[str | None, Header()] = None,
    x_user_name: Annotated[str | None, Header()] = None,
) -> CurrentUser | None:
    """Dependencia do FastAPI: devolve a identidade do usuario autenticado (ou None).

    E a fonte unica da validacao: `get_current_user_id` deriva daqui, entao o JWT e validado
    UMA vez por requisicao (o FastAPI cacheia a dependencia por requisicao).
    """
    usuario: CurrentUser | None
    if not settings.auth_enabled:
        usuario = (
            CurrentUser(id=x_user_id, email="", name=(x_user_name or "").strip())
            if x_user_id
            else None
        )
    else:
        if not authorization or not authorization.lower().startswith("bearer "):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Header Authorization ausente.")
        usuario = _identidade(decode_token(authorization.split(" ", 1)[1].strip()))

    # Deixa a identidade no `request.state`: o middleware de tempo real roda FORA das
    # dependencias e precisa saber para QUEM avisar quando uma escrita acontece.
    request.state.user_id = usuario.id if usuario else None
    return usuario
# 🚀 [FIM: BACKEND - SECURITY - GET CURRENT USER]


# 🚀 [INÍCIO: BACKEND - SECURITY - GET CURRENT USER ID]
def get_current_user_id(
    user: CurrentUser | None = Depends(get_current_user),
) -> str | None:
    """Dependencia do FastAPI: devolve o id do usuario autenticado (ou None)."""
    return user.id if user else None
# 🚀 [FIM: BACKEND - SECURITY - GET CURRENT USER ID]


# 🚀 [INÍCIO: BACKEND - SECURITY - USER ID OR ANONYMOUS]
def user_id_or_anonymous(user_id: str | None) -> str | None:
    """Exige usuario autenticado quando a app roda em producao.

    Em desenvolvimento o anonimo continua valido (conveniencia local e testes), mas em
    producao as rotas destrutivas/importadoras (`/api/admin/reset`, `/api/admin/import-all`)
    nunca aceitam chamada sem dono.
    """
    if user_id is None and settings.is_production:
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            "Autenticacao obrigatoria: esta rota nao aceita chamada anonima em producao.",
        )
    return user_id
# 🚀 [FIM: BACKEND - SECURITY - USER ID OR ANONYMOUS]


# 🚀 [INÍCIO: BACKEND - SECURITY - REQUIRE OPERATOR KEY]
def require_operator_key(x_admin_key: Annotated[str | None, Header()] = None) -> None:
    """Exige a chave de operador (`X-Admin-Key`) nas rotas de infraestrutura.

    - `ADMIN_API_KEY` vazia: liberado **apenas fora de producao** (fluxo local/testes).
    - Definida: a chave confere por comparacao de tempo constante e
      `ADMIN_API_KEY` ausente em producao e erro (o boot ja recusa subir).
    """
    expected = settings.admin_api_key.strip()
    if not expected:
        if settings.is_production:
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                "ADMIN_API_KEY nao configurada neste servidor.",
            )
        return

    provided = (x_admin_key or "").strip()
    if not provided or not secrets.compare_digest(provided, expected):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Chave de operador ausente ou invalida.")
# 🚀 [FIM: BACKEND - SECURITY - REQUIRE OPERATOR KEY]


# 🚀 [INÍCIO: BACKEND - SECURITY - OWNED WORKSPACE IDS]
def owned_workspace_ids(db: Session, user_id: str) -> list[str]:
    """Ids dos workspaces pertencentes ao usuario autenticado."""
    rows = db.execute(select(Workspace.id).where(Workspace.userId == user_id)).scalars().all()
    return list(rows)
# 🚀 [FIM: BACKEND - SECURITY - OWNED WORKSPACE IDS]
# 🚀 [FIM: BACKEND - SECURITY]
