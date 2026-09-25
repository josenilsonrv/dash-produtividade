# 🧪 [INÍCIO: TESTE - ENV_EXAMPLE]
"""Guarda mecânica: os arquivos `.env.example` NÃO podem conter credencial de verdade.

Motivo real: as chaves da Pluggy foram coladas no `backend/.env.example` (que é versionado)
em vez do `backend/.env` (ignorado), e um `git add -A` seguinte as levou para o histórico. O
histórico foi reescrito e as chaves rotacionadas, mas a lição vira teste: valor preenchido em
chave sensível de um `.example` **quebra a suíte**, em vez de depender de alguém notar.

Regra: em `.env.example`, chave sensível só pode estar VAZIA ou ser placeholder (`<...>`).
"""
from __future__ import annotations

from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parent.parent.parent

ARQUIVOS = [
    RAIZ / "backend" / ".env.example",
    RAIZ / ".env.example",
    RAIZ / ".env.smoke",
]

# Chave sensível: nome com estas palavras (fora as URLs, que não são segredo).
MARCADORES = ("KEY", "SECRET", "TOKEN", "PASSWORD", "SENHA", "CLIENT_ID")


# 🧪 [INÍCIO: TESTE - E SENSIVEL]
def _e_sensivel(nome: str) -> bool:
    return any(marcador in nome.upper() for marcador in MARCADORES)
# 🧪 [FIM: TESTE - E SENSIVEL]


# 🧪 [INÍCIO: TESTE - E PLACEHOLDER]
def _e_placeholder(valor: str) -> bool:
    if not valor:
        return True
    return valor.startswith("<") or "SEGREDO" in valor.upper() or "SEU_" in valor.upper()


@pytest.mark.parametrize("arquivo", ARQUIVOS, ids=lambda item: item.name)
# 🧪 [FIM: TESTE - E PLACEHOLDER]
# 🧪 [INÍCIO: TESTE - TEST ENV EXAMPLE NAO TEM CREDENCIAL PREENCHI]
def test_env_example_nao_tem_credencial_preenchida(arquivo: Path) -> None:
    if not arquivo.exists():
        pytest.skip(f"{arquivo.name} nao existe")

    problemas: list[str] = []
    for numero, linha in enumerate(arquivo.read_text(encoding="utf-8-sig").splitlines(), 1):
        limpa = linha.strip()
        if not limpa or limpa.startswith("#") or "=" not in limpa:
            continue
        nome, _, valor = limpa.partition("=")
        nome = nome.strip()
        if _e_sensivel(nome) and not _e_placeholder(valor.strip()):
            problemas.append(f"linha {numero}: {nome} tem valor preenchido")

    assert not problemas, (
        "Segredo em arquivo VERSIONADO (deve ir para o .env, que é ignorado):\n  "
        + "\n  ".join(problemas)
    )
# 🧪 [FIM: TESTE - TEST ENV EXAMPLE NAO TEM CREDENCIAL PREENCHI]
# 🧪 [FIM: TESTE - ENV_EXAMPLE]
