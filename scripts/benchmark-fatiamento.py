# 🧪 [INÍCIO: SCRIPT - BENCHMARK FATIAMENTO]
"""Benchmark do FATIAMENTO da ingestao (Fase 0 de `docs/plano-escala-importacao.md` / §T2).

Mede quanto tempo o servidor leva para GRAVAR um lote de `S` linhas (`POST /api/imports`) contra um
historico de `H` lancamentos ja existentes, e devolve a **fatia ideal**: o maior `S` cujo tempo por
parte fica abaixo do alvo. Esse valor vira a constante `FATIA_DE_INGESTAO` do backend — o
fatiamento automatico passa a usar fatias desse tamanho (a QUANTIDADE de fatias cresce com o input:
5 mil = base, 10 mil = 2x, 15 mil = 3x...).

POR QUE MEDIR AQUI: o custo da gravacao e o PRODUTO `linhas x historico` (dedup + pareamento — ver
`docs/plano-escala-importacao.md` §1/§2). Este harness reproduz a receita do §7: SQLite EM MEMORIA
(como a suite) com `TestClient`. E mais rapido que o Postgres remoto de producao, entao a fatia
medida aqui e um TETO OTIMISTA — aplique margem ao virar constante.

NAO grava nada de producao (banco em memoria, descartado ao fim). Uso:

    node scripts/python-do-venv.mjs scripts/benchmark-fatiamento.py
    node scripts/python-do-venv.mjs scripts/benchmark-fatiamento.py --historico 0,500,2000 --fatias 100,250,500 --alvo 10
"""
from __future__ import annotations

import argparse
import os
import statistics
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# Desliga tudo que atrapalha a medicao ANTES de importar o app (mesmas travas de `conftest.py`):
# sem banco real, sem worker competindo, sem auth e sem rate limit.
os.environ["SUPABASE_DB_URL"] = ""
os.environ["SUPABASE_MIGRATION_DB_URL"] = ""
os.environ.setdefault("APP_ENV", "development")
os.environ["AUTH_ENABLED"] = "false"
os.environ["IMPORT_WORKER_ENABLED"] = "false"
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["SEED_DEMO_DATA"] = "false"

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import Session, sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

from backend.app import models  # noqa: E402,F401  (registra as tabelas na metadata)
from backend.app.db import Base, get_db  # noqa: E402
from backend.app.domain.seed import SEED_CATEGORY_KEYWORDS  # noqa: E402
from backend.app.main import app as fastapi_app  # noqa: E402

WORKSPACE = "w-bench"
CONTA = "acc-bench"


# 🧪 [INÍCIO: SCRIPT - BENCHMARK FATIAMENTO - NOVO BANCO]
def _novo_banco() -> tuple[object, sessionmaker[Session]]:
    """Engine SQLite em memoria (StaticPool) + fabrica de sessao, com o schema criado."""
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    return engine, sessionmaker(bind=engine, autocommit=False, autoflush=False)
# 🧪 [FIM: SCRIPT - BENCHMARK FATIAMENTO - NOVO BANCO]


# 🧪 [INÍCIO: SCRIPT - BENCHMARK FATIAMENTO - SEMEAR]
def _semear(Session: sessionmaker[Session], historico: int, mistos: bool = False) -> None:
    """Cria workspace, conta, dicionario e `historico` lancamentos DISTINTOS do lote.

    As linhas do historico usam data em 2019 e valor/descricao proprios, para nao colidirem com o
    lote (datas em 2026) — o que se mede e o CUSTO de varrer a base, nao o casamento. Com
    `mistos=True` o historico alterna `expense`/`income`: e o que faz o PAREAMENTO ter pernas do
    tipo oposto para comparar (o caso que expoe o custo de `parear_workspace`).
    """
    db = Session()
    try:
        db.add_all(models.CategoryKeyword(**linha) for linha in SEED_CATEGORY_KEYWORDS)
        db.add(models.Workspace(id=WORKSPACE, name="Bench", type="personal"))
        db.add(models.Account(id=CONTA, workspaceId=WORKSPACE, name="Conta", balance=0))
        if historico:
            db.bulk_save_objects(
                [
                    models.Transaction(
                        id=f"hist-{i}",
                        workspaceId=WORKSPACE,
                        type=("income" if (mistos and i % 2 == 1) else "expense"),
                        description=f"Historico {i}",
                        originalDescription=f"Historico {i}",
                        amount=100.0 + i,
                        date="2019-01-01",
                        categoryId="",
                        accountId=CONTA,
                        originalAccountId=CONTA,
                        status="paid",
                        tags=[],
                        isFixed=False,
                        isRecurring=False,
                        counterparties=[],
                        categorySource="",
                        userEdited=False,
                        absorbedExternalIds=[],
                        source="ofx",
                        externalId=f"hist-{i}",
                    )
                    for i in range(historico)
                ]
            )
        db.commit()
    finally:
        db.close()
# 🧪 [FIM: SCRIPT - BENCHMARK FATIAMENTO - SEMEAR]


# 🧪 [INÍCIO: SCRIPT - BENCHMARK FATIAMENTO - MONTAR ITENS]
def _montar_itens(quantidade: int) -> list[dict[str, object]]:
    """Lote sintetico de `quantidade` linhas DISTINTAS (cada uma vira um lancamento novo)."""
    return [
        {
            "type": "expense",
            "description": f"Compra benchmark {i}",
            "amount": 50.0 + i * 0.01,
            "date": "2026-09-10",
            "accountId": CONTA,
            "status": "paid",
            "tags": [],
            "externalId": f"lote-{i}",
        }
        for i in range(quantidade)
    ]
# 🧪 [FIM: SCRIPT - BENCHMARK FATIAMENTO - MONTAR ITENS]


# 🧪 [INÍCIO: SCRIPT - BENCHMARK FATIAMENTO - MEDIR UMA PARTE]
def _medir(client: TestClient, quantidade: int) -> tuple[float, dict[str, object]]:
    """Tempo (s) de UM `POST /api/imports` com `quantidade` linhas; devolve (segundos, recibo)."""
    inicio = time.perf_counter()
    resposta = client.post(
        "/api/imports",
        json={
            "workspaceId": WORKSPACE,
            "meta": {"file": "bench.ofx", "format": "OFX"},
            "items": _montar_itens(quantidade),
        },
    )
    gasto = time.perf_counter() - inicio
    resposta.raise_for_status()
    return gasto, resposta.json()
# 🧪 [FIM: SCRIPT - BENCHMARK FATIAMENTO - MEDIR UMA PARTE]


# 🧪 [INÍCIO: SCRIPT - BENCHMARK FATIAMENTO - EXECUTAR MATRIZ]
def _executar(
    historicos: list[int], fatias: list[int], alvo: float, teto: float, repeticoes: int, mistos: bool = False
) -> dict[str, object]:
    """Roda a matriz (historico x fatia) e devolve a tabela + a fatia ideal recomendada."""
    linhas: list[dict[str, object]] = []
    for historico in historicos:
        for fatia in sorted(fatias):
            tempos: list[float] = []
            recibo: dict[str, object] = {}
            # Banco NOVO por combo: historico exato e lote comecando do zero (medicao limpa).
            engine, Session = _novo_banco()
            _semear(Session, historico, mistos)

            db = Session()

            def override_get_db() -> object:
                yield db

            fastapi_app.dependency_overrides[get_db] = override_get_db
            try:
                with TestClient(fastapi_app) as client:
                    for _ in range(repeticoes):
                        gasto, recibo = _medir(client, fatia)
                        tempos.append(gasto)
            finally:
                fastapi_app.dependency_overrides.clear()
                db.close()
                engine.dispose()

            mediana = statistics.median(tempos)
            linhas.append(
                {
                    "historico": historico,
                    "fatia": fatia,
                    "segundos": mediana,
                    "imported": int(recibo.get("imported") or 0),
                }
            )
            print(
                f"  historico={historico:>6}  fatia={fatia:>5}  "
                f"tempo={mediana:6.2f}s  importados={int(recibo.get('imported') or 0):>5}",
                flush=True,
            )
            # Fatias maiores so PIORAM dentro do mesmo historico: para ao passar do teto.
            if mediana > teto:
                print(
                    f"    (acima do teto de {teto:.0f}s — parando as fatias maiores neste historico)",
                    flush=True,
                )
                break

    return _recomendar(linhas, alvo)
# 🧪 [FIM: SCRIPT - BENCHMARK FATIAMENTO - EXECUTAR MATRIZ]


# 🧪 [INÍCIO: SCRIPT - BENCHMARK FATIAMENTO - RECOMENDAR]
def _recomendar(linhas: list[dict[str, object]], alvo: float) -> dict[str, object]:
    """Maior fatia que cabe no alvo em TODOS os historicos medidos (o pior caso manda)."""
    por_historico: dict[int, int] = {}
    for linha in linhas:
        if float(linha["segundos"]) <= alvo:
            atual = por_historico.get(int(linha["historico"]), 0)
            por_historico[int(linha["historico"])] = max(atual, int(linha["fatia"]))
    ideal = min(por_historico.values()) if por_historico else 0
    return {"alvo": alvo, "por_historico": por_historico, "fatia_ideal": ideal, "linhas": linhas}
# 🧪 [FIM: SCRIPT - BENCHMARK FATIAMENTO - RECOMENDAR]


# 🧪 [INÍCIO: SCRIPT - BENCHMARK FATIAMENTO - MAIN]
def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark do fatiamento da ingestao.")
    parser.add_argument("--historico", default="0,1000,5000", help="tamanhos de historico (CSV)")
    parser.add_argument("--fatias", default="100,250,500", help="tamanhos de fatia (CSV)")
    parser.add_argument("--alvo", type=float, default=10.0, help="tempo-alvo por parte, em segundos")
    parser.add_argument("--teto", type=float, default=25.0, help="abandona o combo acima deste tempo")
    parser.add_argument("--repeticoes", type=int, default=1, help="repeticoes por combo (usa a mediana)")
    parser.add_argument("--mistos", action="store_true", help="historico com receitas E despesas (expoe o pareamento)")
    args = parser.parse_args()

    historicos = [int(valor) for valor in args.historico.split(",") if valor.strip()]
    fatias = [int(valor) for valor in args.fatias.split(",") if valor.strip()]

    print("=" * 72)
    print("BENCHMARK DO FATIAMENTO DA INGESTAO")
    print(f"  historicos={historicos}  fatias={fatias}  alvo={args.alvo:.0f}s  teto={args.teto:.0f}s")
    print("=" * 72)

    resultado = _executar(historicos, fatias, args.alvo, args.teto, args.repeticoes, args.mistos)

    print("-" * 72)
    print("FATIA IDEAL POR HISTORICO (maior fatia que coube no alvo):")
    for historico, ideal in sorted(resultado["por_historico"].items()):
        print(f"  historico={historico:>6}  ->  fatia ideal={ideal}")
    print("-" * 72)
    print(f">>> FATIA_DE_INGESTAO RECOMENDADA (pior caso): {resultado['fatia_ideal']} linhas/parte")
# 🧪 [FIM: SCRIPT - BENCHMARK FATIAMENTO - MAIN]


if __name__ == "__main__":
    main()
# 🧪 [FIM: SCRIPT - BENCHMARK FATIAMENTO]
