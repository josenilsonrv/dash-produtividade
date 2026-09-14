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
from functools import lru_cache
from typing import Annotated

import jwt
from fastapi import Header, HTTPException, status
from jwt import PyJWKClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .models import Workspace

# Somente algoritmos ASSIMETRICOS. O fluxo e baseado em JWKS (chave publica), entao
# aceitar HS256 abriria "algorithm confusion" — o atacante assinaria um token usando a
# chave publica (conhecida) como segredo HMAC. O Supabase usa RS256/ES256.
ALGORITHMS = ["RS256", "ES256"]


@lru_cache(maxsize=1)
def _jwks_client() -> PyJWKClient:
    if not settings.supabase_url:
        raise HTTPException(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            "SUPABASE_URL nao configurada para validar o token.",
        )
    url = f"{settings.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
    return PyJWKClient(url)


def decode_token(token: str) -> dict:
    """Decodifica e valida o JWT do Supabase Auth (assinatura, emissor, publico e exp)."""
    try:
        signing_key = _jwks_client().get_signing_key_from_jwt(token).key
        return jwt.decode(
            token,
            signing_key,
            algorithms=ALGORITHMS,
            audience="authenticated",
            issuer=f"{settings.supabase_url.rstrip('/')}/auth/v1",
        )
    except HTTPException:
        raise
    except Exception as exc:  # token invalido/expirado
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, f"Token invalido: {exc}") from exc


def get_current_user_id(
    authorization: Annotated[str | None, Header()] = None,
    x_user_id: Annotated[str | None, Header()] = None,
) -> str | None:
    """Dependencia do FastAPI: devolve o id do usuario autenticado (ou None)."""
    if not settings.auth_enabled:
        return x_user_id

    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Header Authorization ausente.")

    claims = decode_token(authorization.split(" ", 1)[1].strip())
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

    return str(subject)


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


def owned_workspace_ids(db: Session, user_id: str) -> list[str]:
    """Ids dos workspaces pertencentes ao usuario autenticado."""
    rows = db.execute(select(Workspace.id).where(Workspace.userId == user_id)).scalars().all()
    return list(rows)
