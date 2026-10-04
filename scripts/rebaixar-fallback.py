# 🧪 [INÍCIO: SCRIPT - REBAIXAR FALLBACK]
"""Rebaixa para SEM CATEGORIA os lancamentos de FORA que entraram no chute final ("primeira do tipo").

Historico de antes da §64: quando nada casava (regra/pergunta/palavra-chave), o app CHUTAVA a
primeira categoria do tipo e marcava `categorySource="fallback"` — o lancamento parecia categorizado
e ficava invisivel. Agora o chute deixou de existir (novos lancamentos entram sem categoria); este
script trata o PASSADO: importados/sincronizados com `fallback` voltam a ficar sem categoria, para
aparecerem no filtro "Nao categorizadas" da tela de Transacoes e o usuario ensinar uma REGRA
PERMANENTE (§45).

Preserva a decisao do usuario/sistema (`manual`/`system`) e o que ele editou (`userEdited`). Nao
mexe em saldo (categoria nao entra em saldo nem em resultado).

Uso:
    node scripts/python-do-venv.mjs scripts/rebaixar-fallback.py           # dry-run (so' mostra)
    node scripts/python-do-venv.mjs scripts/rebaixar-fallback.py --apply   # grava o rebaixamento
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.db import SessionLocal  # noqa: E402
from backend.app.domain.categorization import rebaixar_fallback_importado  # noqa: E402
from backend.app.domain.provenance import is_imported  # noqa: E402
from backend.app.models import Transaction  # noqa: E402


# 🧪 [INÍCIO: SCRIPT - REBAIXAR FALLBACK - MAIN]
def main() -> None:
    parser = argparse.ArgumentParser(
        description="Rebaixa para 'sem categoria' os lancamentos de FORA que entraram como fallback."
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Grava a mudanca (sem esta flag o script so' mostra o que faria).",
    )
    args = parser.parse_args()

    db = SessionLocal()
    if db is None:
        print("Sem banco configurado (SUPABASE_DB_URL vazio).")
        return

    try:
        # PREVIA: os candidatos sao os importados/sincronizados com `fallback`, sem edicao do usuario
        # e sem decisao manual/system — o MESMO criterio da funcao do dominio.
        candidatos = [
            linha
            for linha in db.query(Transaction)
            .filter(Transaction.categorySource == "fallback")
            .all()
            if is_imported(linha) and not linha.userEdited
        ]

        if not candidatos:
            print("Nenhum lancamento de FORA no chute final ('primeira do tipo').")
            return

        por_workspace: dict[str, int] = {}
        for linha in candidatos:
            chave = str(linha.workspaceId or "?")
            por_workspace[chave] = por_workspace.get(chave, 0) + 1

        print(f"candidatos={len(candidatos)} (importados com 'fallback', sem edicao do usuario)")
        for chave, quantidade in sorted(por_workspace.items()):
            print(f"  workspace {chave!r}: {quantidade}")
        for linha in candidatos[:10]:
            print(f"  - {linha.date} {linha.description!r} categoria={linha.categoryId!r}")
        if len(candidatos) > 10:
            print(f"  ... e mais {len(candidatos) - 10}")

        if not args.apply:
            print(
                "DRY-RUN: nada foi gravado. Rode com --apply para rebaixar os lancamentos"
                " (deixando-os visiveis no filtro 'Nao categorizadas')."
            )
            return

        rebaixados = rebaixar_fallback_importado(db)
        db.commit()
        print(f"OK: {rebaixados} lancamento(s) rebaixado(s) para 'sem categoria'.")
    finally:
        db.close()
# 🧪 [FIM: SCRIPT - REBAIXAR FALLBACK - MAIN]


if __name__ == "__main__":
    main()
# 🧪 [FIM: SCRIPT - REBAIXAR FALLBACK]
