# ⚙️ [INÍCIO: DOMÍNIO - SEED]
"""Dados de demonstracao (port de `src/data/seed.ts`).

Sao inseridos apenas quando a tabela correspondente esta vazia — ou seja, o seed e
idempotente e nunca sobrescreve dados reais.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from ..registry import RESOURCES
from .dates import get_current_month
from .lancamentos import criar as criar_lancamento

SEED_WORKSPACES = [
    {"id": "w1", "name": "Pessoal", "type": "personal"},
    {"id": "w2", "name": "Empresa A", "type": "business"},
]

SEED_CATEGORIES = [
    {"id": "cat1", "name": "Moradia", "categoryKey": "moradia", "icon": "home", "color": "#6366f1", "type": "expense", "subcategories": [{"id": "sub1", "name": "Aluguel"}, {"id": "sub2", "name": "Condomínio"}, {"id": "sub3", "name": "Manutenção"}]},
    {"id": "cat2", "name": "Alimentação", "categoryKey": "alimentacao", "icon": "utensils", "color": "#f59e0b", "type": "expense", "subcategories": [{"id": "sub4", "name": "Supermercado"}, {"id": "sub5", "name": "Restaurante"}, {"id": "sub6", "name": "Delivery"}]},
    {"id": "cat3", "name": "Transporte", "categoryKey": "transporte", "icon": "car", "color": "#3b82f6", "type": "expense", "subcategories": [{"id": "sub7", "name": "Combustível"}, {"id": "sub8", "name": "Uber/99"}, {"id": "sub9", "name": "Estacionamento"}]},
    {"id": "cat4", "name": "Saúde", "categoryKey": "saude", "icon": "heart", "color": "#ef4444", "type": "expense", "subcategories": [{"id": "sub10", "name": "Plano de saúde"}, {"id": "sub11", "name": "Farmácia"}, {"id": "sub12", "name": "Consultas"}]},
    {"id": "cat5", "name": "Educação", "categoryKey": "educacao", "icon": "graduation", "color": "#8b5cf6", "type": "expense", "subcategories": [{"id": "sub13", "name": "Curso"}, {"id": "sub14", "name": "Livros"}]},
    {"id": "cat6", "name": "Lazer", "categoryKey": "lazer", "icon": "gamepad", "color": "#ec4899", "type": "expense", "subcategories": [{"id": "sub15", "name": "Streaming"}, {"id": "sub16", "name": "Cinema"}, {"id": "sub17", "name": "Viagem"}]},
    {"id": "cat7", "name": "Assinaturas", "categoryKey": "assinaturas", "icon": "repeat", "color": "#14b8a6", "type": "expense", "subcategories": [{"id": "sub18", "name": "Streaming"}, {"id": "sub19", "name": "Software"}]},
    {"id": "cat8", "name": "Salário", "categoryKey": "salario", "icon": "wallet", "color": "#22c55e", "type": "income", "subcategories": [{"id": "sub20", "name": "Salário líquido"}]},
    {"id": "cat9", "name": "Freelance", "categoryKey": "freelance", "icon": "laptop", "color": "#06b6d4", "type": "income", "subcategories": [{"id": "sub21", "name": "Projeto"}, {"id": "sub22", "name": "Consultoria"}]},
    {"id": "cat10", "name": "Investimentos", "categoryKey": "investimentos", "icon": "trendingUp", "color": "#10b981", "type": "both", "subcategories": [{"id": "sub23", "name": "Renda fixa"}, {"id": "sub24", "name": "Renda variável"}]},
    {"id": "cat11", "name": "Compras", "categoryKey": "compras", "icon": "shoppingBag", "color": "#f97316", "type": "expense", "subcategories": [{"id": "sub25", "name": "Roupas"}, {"id": "sub26", "name": "Eletrônicos"}]},
    {"id": "cat12", "name": "Impostos", "categoryKey": "impostos", "icon": "receipt", "color": "#64748b", "type": "expense", "subcategories": [{"id": "sub27", "name": "IR"}, {"id": "sub28", "name": "IPTU"}]},
    {"id": "cat13", "name": "Transferências", "categoryKey": "transferencias", "icon": "switch", "color": "#64748b", "type": "both", "subcategories": [{"id": "sub29", "name": "Entre contas próprias"}, {"id": "sub30", "name": "Carteira"}]},
]

SEED_ACCOUNTS = [
    {"id": "acc1", "workspaceId": "w1", "name": "Conta Corrente", "institution": "Nubank", "type": "checking", "balance": 8450.00, "color": "#8b5cf6", "icon": "wallet", "currency": "BRL"},
    {"id": "acc2", "workspaceId": "w1", "name": "Conta Poupança", "institution": "Inter", "type": "savings", "balance": 15200.00, "color": "#f97316", "icon": "piggyBank", "currency": "BRL"},
    {"id": "acc3", "workspaceId": "w1", "name": "Carteira", "institution": "Dinheiro", "type": "cash", "balance": 350.00, "color": "#22c55e", "icon": "banknote", "currency": "BRL"},
    {"id": "acc4", "workspaceId": "w1", "name": "Investimentos", "institution": "XP", "type": "investment", "balance": 45000.00, "color": "#06b6d4", "icon": "chartColumn", "currency": "BRL"},
]

SEED_CARDS = [
    {"id": "card1", "workspaceId": "w1", "name": "Nubank Ultravioleta", "bank": "Nubank", "brand": "Mastercard", "limit": 15000, "closingDay": 22, "dueDay": 29, "last4": "4521", "color": "#6b21a8", "accountId": "acc1"},
    {"id": "card2", "workspaceId": "w1", "name": "Inter Black", "bank": "Inter", "brand": "Mastercard", "limit": 8000, "closingDay": 15, "dueDay": 22, "last4": "8834", "color": "#f97316", "accountId": "acc2"},
]

SEED_BUDGETS = [
    {"id": "b1", "workspaceId": "w1", "categoryId": "cat2", "amount": 1200, "period": "monthly"},
    {"id": "b2", "workspaceId": "w1", "categoryId": "cat3", "amount": 400, "period": "monthly"},
    {"id": "b3", "workspaceId": "w1", "categoryId": "cat6", "amount": 300, "period": "monthly"},
    {"id": "b4", "workspaceId": "w1", "categoryId": "cat7", "amount": 150, "period": "monthly"},
    {"id": "b5", "workspaceId": "w1", "categoryId": "cat1", "amount": 3500, "period": "monthly"},
    {"id": "b6", "workspaceId": "w1", "categoryId": "cat4", "amount": 600, "period": "monthly"},
    {"id": "b7", "workspaceId": "w1", "categoryId": "cat11", "amount": 500, "period": "monthly"},
]

SEED_TRANSACTIONS = [
    {"id": "t1", "workspaceId": "w1", "type": "income", "description": "Salário", "amount": 8500, "date": "2025-01-05", "categoryId": "cat8", "accountId": "acc1", "status": "paid", "tags": ["fixo"], "isFixed": True, "isRecurring": True},
    {"id": "t2", "workspaceId": "w1", "type": "expense", "description": "Aluguel apartamento", "amount": 2200, "date": "2025-01-05", "categoryId": "cat1", "accountId": "acc1", "status": "paid", "tags": ["fixo"], "isFixed": True, "isRecurring": True},
    {"id": "t3", "workspaceId": "w1", "type": "expense", "description": "Supermercado Extra", "amount": 487.32, "date": "2025-01-08", "categoryId": "cat2", "accountId": "acc1", "status": "paid", "tags": [], "isFixed": False},
    {"id": "t4", "workspaceId": "w1", "type": "expense", "description": "Uber - Viagem centro", "amount": 23.50, "date": "2025-01-09", "categoryId": "cat3", "accountId": "acc1", "cardId": "card1", "status": "paid", "tags": [], "isFixed": False},
    {"id": "t5", "workspaceId": "w1", "type": "expense", "description": "Netflix", "amount": 55.90, "date": "2025-01-10", "categoryId": "cat7", "accountId": "acc1", "cardId": "card1", "status": "paid", "tags": ["assinatura"], "isFixed": True, "isRecurring": True},
    {"id": "t6", "workspaceId": "w1", "type": "expense", "description": "Farmácia Drogasil", "amount": 89.90, "date": "2025-01-11", "categoryId": "cat4", "accountId": "acc1", "status": "paid", "tags": [], "isFixed": False},
    {"id": "t7", "workspaceId": "w1", "type": "expense", "description": "Restaurante Sabor da Terra", "amount": 67.80, "date": "2025-01-12", "categoryId": "cat2", "accountId": "acc1", "cardId": "card1", "status": "paid", "tags": [], "isFixed": False},
    {"id": "t8", "workspaceId": "w1", "type": "income", "description": "Freelance - Projeto website", "amount": 3500, "date": "2025-01-15", "categoryId": "cat9", "accountId": "acc1", "status": "paid", "tags": ["freelance"], "isFixed": False},
    {"id": "t9", "workspaceId": "w1", "type": "expense", "description": "Condomínio", "amount": 650, "date": "2025-01-10", "categoryId": "cat1", "accountId": "acc1", "status": "paid", "tags": ["fixo"], "isFixed": True, "isRecurring": True},
    {"id": "t10", "workspaceId": "w1", "type": "expense", "description": "Plano de saúde", "amount": 450, "date": "2025-01-15", "categoryId": "cat4", "accountId": "acc1", "status": "paid", "tags": ["fixo"], "isFixed": True, "isRecurring": True},
    {"id": "t11", "workspaceId": "w1", "type": "expense", "description": "Combustível", "amount": 250, "date": "2025-01-14", "categoryId": "cat3", "accountId": "acc2", "cardId": "card2", "status": "paid", "tags": [], "isFixed": False},
    {"id": "t12", "workspaceId": "w1", "type": "expense", "description": "Curso Udemy", "amount": 27.90, "date": "2025-01-16", "categoryId": "cat5", "accountId": "acc1", "cardId": "card1", "status": "paid", "tags": ["educação"], "isFixed": False},
    {"id": "t13", "workspaceId": "w1", "type": "expense", "description": "iFood - Jantar", "amount": 45.90, "date": "2025-01-17", "categoryId": "cat2", "accountId": "acc1", "cardId": "card1", "status": "paid", "tags": ["delivery"], "isFixed": False},
    {"id": "t14", "workspaceId": "w1", "type": "expense", "description": "Spotify", "amount": 21.90, "date": "2025-01-10", "categoryId": "cat7", "accountId": "acc1", "cardId": "card1", "status": "paid", "tags": ["assinatura"], "isFixed": True, "isRecurring": True},
    {"id": "t15", "workspaceId": "w1", "type": "expense", "description": "Cinema", "amount": 80, "date": "2025-01-18", "categoryId": "cat6", "accountId": "acc2", "cardId": "card2", "status": "paid", "tags": [], "isFixed": False},
    {"id": "t16", "workspaceId": "w1", "type": "expense", "description": "Notebook Dell - Parcela 3/12", "amount": 500, "date": "2025-01-20", "categoryId": "cat11", "accountId": "acc1", "cardId": "card1", "status": "paid", "tags": ["parcelamento"], "isFixed": True, "installmentGroup": "inst1", "installmentNumber": 3, "installmentTotal": 12},
    {"id": "t17", "workspaceId": "w1", "type": "expense", "description": "Energia elétrica", "amount": 185.40, "date": "2025-01-18", "categoryId": "cat1", "accountId": "acc1", "status": "paid", "tags": ["fixo"], "isFixed": True, "isRecurring": True},
    {"id": "t18", "workspaceId": "w1", "type": "expense", "description": "Internet", "amount": 119.90, "date": "2025-01-20", "categoryId": "cat1", "accountId": "acc1", "status": "paid", "tags": ["fixo"], "isFixed": True, "isRecurring": True},
    {"id": "t19", "workspaceId": "w1", "type": "expense", "description": "Academia", "amount": 99.90, "date": "2025-01-05", "categoryId": "cat6", "accountId": "acc1", "status": "paid", "tags": ["fixo"], "isFixed": True, "isRecurring": True},
    {"id": "t20", "workspaceId": "w1", "type": "transfer", "description": "Transferência para investimentos", "amount": 2000, "date": "2025-01-20", "categoryId": "cat10", "accountId": "acc1", "toAccountId": "acc4", "status": "paid", "tags": [], "isFixed": False},
    {"id": "t21", "workspaceId": "w1", "type": "expense", "description": "Uber - Reunião", "amount": 35.20, "date": "2025-01-21", "categoryId": "cat3", "accountId": "acc1", "cardId": "card1", "status": "paid", "tags": ["trabalho"], "isFixed": False},
    {"id": "t22", "workspaceId": "w1", "type": "expense", "description": "Supermercado Pão de Açúcar", "amount": 312.45, "date": "2025-01-22", "categoryId": "cat2", "accountId": "acc2", "cardId": "card2", "status": "paid", "tags": [], "isFixed": False},
    {"id": "t23", "workspaceId": "w1", "type": "expense", "description": "Roupa - Zara", "amount": 289.90, "date": "2025-01-23", "categoryId": "cat11", "accountId": "acc1", "cardId": "card1", "status": "pending", "tags": [], "isFixed": False},
    {"id": "t24", "workspaceId": "w1", "type": "income", "description": "Dividendos ITSA4", "amount": 156.80, "date": "2025-01-25", "categoryId": "cat10", "accountId": "acc1", "status": "paid", "tags": ["investimento"], "isFixed": False},
    {"id": "t25", "workspaceId": "w1", "type": "expense", "description": "iPhone 15 - Parcela 6/10", "amount": 800, "date": "2025-01-25", "categoryId": "cat11", "accountId": "acc1", "cardId": "card1", "status": "paid", "tags": ["parcelamento"], "isFixed": True, "installmentGroup": "inst2", "installmentNumber": 6, "installmentTotal": 10},
    {"id": "t26", "workspaceId": "w1", "type": "income", "description": "Salário", "amount": 8500, "date": "2024-12-05", "categoryId": "cat8", "accountId": "acc1", "status": "paid", "tags": ["fixo"], "isFixed": True},
    {"id": "t27", "workspaceId": "w1", "type": "expense", "description": "Aluguel", "amount": 2200, "date": "2024-12-05", "categoryId": "cat1", "accountId": "acc1", "status": "paid", "tags": ["fixo"], "isFixed": True},
    {"id": "t28", "workspaceId": "w1", "type": "expense", "description": "Supermercado", "amount": 520, "date": "2024-12-10", "categoryId": "cat2", "accountId": "acc1", "status": "paid", "tags": [], "isFixed": False},
    {"id": "t29", "workspaceId": "w1", "type": "expense", "description": "Restaurante", "amount": 145, "date": "2024-12-12", "categoryId": "cat2", "accountId": "acc1", "cardId": "card1", "status": "paid", "tags": [], "isFixed": False},
    {"id": "t30", "workspaceId": "w1", "type": "expense", "description": "Uber", "amount": 89, "date": "2024-12-15", "categoryId": "cat3", "accountId": "acc1", "cardId": "card1", "status": "paid", "tags": [], "isFixed": False},
]

SEED_GOALS = [
    {"id": "g1", "workspaceId": "w1", "name": "Reserva de Emergência", "targetAmount": 30000, "currentAmount": 15200, "deadline": "2025-12-31", "accountId": "acc2", "priority": "high", "icon": "shieldCheck", "color": "#22c55e"},
    {"id": "g2", "workspaceId": "w1", "name": "Viagem Europa", "targetAmount": 20000, "currentAmount": 5800, "deadline": "2026-06-30", "priority": "medium", "icon": "globe", "color": "#3b82f6"},
    {"id": "g3", "workspaceId": "w1", "name": "Entrada Apartamento", "targetAmount": 80000, "currentAmount": 12000, "deadline": "2027-12-31", "priority": "high", "icon": "home", "color": "#8b5cf6"},
]

SEED_INVESTMENTS = [
    {"id": "inv1", "workspaceId": "w1", "name": "Tesouro Selic 2029", "type": "Tesouro", "institution": "XP", "amount": 15000, "currentValue": 15890, "date": "2024-03-15"},
    {"id": "inv2", "workspaceId": "w1", "name": "CDB Banco Inter 120%", "type": "CDB", "institution": "Inter", "amount": 10000, "currentValue": 10650, "date": "2024-06-01"},
    {"id": "inv3", "workspaceId": "w1", "name": "ITSA4", "type": "Ações", "institution": "XP", "amount": 8000, "currentValue": 9200, "date": "2024-01-10"},
    {"id": "inv4", "workspaceId": "w1", "name": "BOVA11", "type": "ETF", "institution": "XP", "amount": 5000, "currentValue": 5460, "date": "2024-04-20"},
    {"id": "inv5", "workspaceId": "w1", "name": "Bitcoin", "type": "Cripto", "institution": "Mercado Bitcoin", "amount": 7000, "currentValue": 9800, "date": "2024-02-28"},
]

SEED_NOTIFICATIONS = [
    {"id": "n1", "title": "Orçamento excedido", "message": "Você já utilizou 92% do orçamento de Alimentação.", "type": "warning", "read": False, "date": "2025-01-22"},
    {"id": "n2", "title": "Fatura próxima", "message": "Sua fatura do Nubank fecha em 3 dias.", "type": "alert", "read": False, "date": "2025-01-20"},
    {"id": "n3", "title": "Meta em progresso", "message": "Reserva de emergência: 50.7% concluída.", "type": "success", "read": True, "date": "2025-01-19"},
    {"id": "n4", "title": "Parcelamento", "message": "Notebook: parcela 3/12 paga com sucesso.", "type": "info", "read": True, "date": "2025-01-20"},
]

SEED_CLIENTS = [
    {"id": "cl1", "workspaceId": "w2", "name": "Empresa ABC Ltda", "email": "contato@abc.com", "phone": "(11) 99999-0001", "type": "pj", "document": "12.345.678/0001-90"},
    {"id": "cl2", "workspaceId": "w2", "name": "João Silva", "email": "joao@email.com", "phone": "(11) 98888-0002", "type": "pf"},
    {"id": "cl3", "workspaceId": "w2", "name": "Tech Solutions SA", "email": "financeiro@techsol.com", "phone": "(11) 97777-0003", "type": "pj", "document": "98.765.432/0001-10"},
]

SEED_RECEIVABLES = [
    {"id": "r1", "workspaceId": "w2", "clientId": "cl1", "description": "Consultoria Janeiro", "amount": 5000, "dueDate": "2025-01-30", "status": "open"},
    {"id": "r2", "workspaceId": "w2", "clientId": "cl3", "description": "Desenvolvimento App", "amount": 12000, "dueDate": "2025-02-15", "status": "open"},
    {"id": "r3", "workspaceId": "w2", "clientId": "cl2", "description": "Site institucional", "amount": 3500, "dueDate": "2025-01-20", "status": "received"},
]

SEED_INSTITUTIONS = [
    {"id": "nubank", "name": "Nubank", "logoKey": "wallet", "color": "#8b5cf6", "provider": "sandbox"},
    {"id": "inter", "name": "Inter", "logoKey": "landmark", "color": "#f97316", "provider": "sandbox"},
    {"id": "itau", "name": "Itaú", "logoKey": "landmark", "color": "#f97316", "provider": "sandbox"},
    {"id": "bradesco", "name": "Bradesco", "logoKey": "landmark", "color": "#dc2626", "provider": "sandbox"},
    {"id": "bb", "name": "Banco do Brasil", "logoKey": "landmark", "color": "#facc15", "provider": "sandbox"},
    {"id": "caixa", "name": "Caixa Econômica", "logoKey": "piggyBank", "color": "#2563eb", "provider": "sandbox"},
    {"id": "santander", "name": "Santander", "logoKey": "landmark", "color": "#dc2626", "provider": "sandbox"},
    {"id": "c6", "name": "C6 Bank", "logoKey": "creditCard", "color": "#111827", "provider": "sandbox"},
    {"id": "mercadopago", "name": "Mercado Pago", "logoKey": "dollar", "color": "#0ea5e9", "provider": "sandbox"},
    {"id": "xp", "name": "XP Investimentos", "logoKey": "chartColumn", "color": "#06b6d4", "provider": "sandbox"},
]

# ============ DICIONARIO DE PALAVRAS-CHAVE (§P12) ============
#
# Esta e a UNIAO das DUAS listas que existiam no codigo (`domain/naming.py` no servidor e
# `src/lib/categorizer.ts` no navegador), preservando a ordem original das duas — a ordem E a
# prioridade. Onde os dois lados divergiam, ficou UMA resposta:
#   - "mercado livre" -> compras (antes de "mercado" -> alimentacao);
#   - streaming (netflix, spotify...) -> assinaturas (o navegador dizia assinaturas, o servidor
#     dizia lazer);
#   - "academia" -> saude (o navegador dizia lazer).
#
# Os termos estao JA NORMALIZADOS (minusculo, sem acento, sem pontuacao), como `naming.normalizar`.
# Cada grupo e (chave da categoria, tipo, termos); o `type` limita a palavra a receita/despesa.
SEED_KEYWORD_GROUPS: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    # Receitas
    ("salario", "income", ("salario", "proventos", "folha de pagamento", "pagamento salario", "13o", "decimo terceiro")),
    ("freelance", "income", ("freelance", "consultoria", "honorario", "projeto", "prestacao de servico")),
    ("investimentos", "both", ("rendimento", "dividendo", "aplicacao", "cdb", "tesouro", "fii", "juros", "resgate")),
    # Assinaturas (streaming veio do navegador; o servidor dizia Lazer)
    ("assinaturas", "expense", ("netflix", "spotify", "amazon prime", "prime video", "disney", "hbo", "globoplay", "youtube", "icloud", "deezer", "crunchyroll", "assinatura", "google one", "microsoft", "google", "apple")),
    # Compras (o mais especifico "mercado livre" e "amazon prime" ja vieram antes)
    ("compras", "expense", ("mercado livre", "mercadolivre", "shopee", "aliexpress", "shein", "amazon", "magazine", "renner", "zara", "riachuelo", "centauro", "roupa", "eletronic", "casas bahia")),
    # Alimentacao
    ("alimentacao", "expense", ("supermercado", "mercado", "carrefour", "extra", "pao de acucar", "assai", "atacadao", "ifood", "restaurante", "lanchonete", "padaria", "rappi", "burger", "pizza", "delivery", "mcdonald", "outback")),
    # Transporte
    ("transporte", "expense", ("uber", "99app", "cabify", "posto", "ipiranga", "shell", "combustivel", "gasolina", "etanol", "estacionamento", "pedagio", "passagem", "onibus", "mecanica", "metro", "bilhete unico", "sem parar")),
    # Saude
    ("saude", "expense", ("farmacia", "drogasil", "drogaria", "laboratorio", "dentista", "hospital", "academia", "plano de saude", "unimed", "consulta", "clinica")),
    # Moradia / contas
    ("moradia", "expense", ("aluguel", "condominio", "energia", "eletrica", "agua", "internet", "enel", "cemig", "equatorial", "vivo", "claro", "gas", "manutencao", "faxina")),
    # Educacao
    ("educacao", "expense", ("curso", "escola", "faculdade", "livraria", "udemy", "alura", "mensalidade escolar", "treinamento")),
    # Lazer
    ("lazer", "expense", ("cinema", "ingresso", "show", "steam", "playstation", "viagem", "hotel", "parque", "smart fit")),
    # Impostos / tarifas
    ("impostos", "expense", ("imposto", "irrf", "receita federal", "das", "simples nacional", "tributo", "taxa", "iptu", "ipva", "tarifa")),
)


# ⚙️ [INÍCIO: DOMÍNIO - SEED - CATEGORY KEYWORD ROWS]
def category_keyword_rows() -> list[dict[str, Any]]:
    """Semente do dicionario: grupos ordenados -> linhas com `priority` (= ordem) e id estavel.

    O `id` e DETERMINISTICO (`kw_<chave>_<termo>`) para a semente ser idempotente: rodar de novo
    atualiza a mesma linha em vez de duplicar.
    """
    rows: list[dict[str, Any]] = []
    prioridade = 0
    for chave, tipo, termos in SEED_KEYWORD_GROUPS:
        for termo in termos:
            prioridade += 1
            rows.append(
                {
                    "id": f"kw_{chave}_{termo.replace(' ', '_')}"[:64],
                    "term": termo,
                    "categoryKey": chave,
                    "priority": prioridade,
                    "type": tipo,
                    "active": True,
                }
            )
    return rows


SEED_CATEGORY_KEYWORDS = category_keyword_rows()


SEED_IMPORT_JOBS = [
    {"id": "1", "file": "extrato-nubank-jan.ofx", "format": "OFX", "date": "2025-01-20", "found": 45, "imported": 42, "duplicates": 3, "errors": 0},
    {"id": "2", "file": "fatura-inter.csv", "format": "CSV", "date": "2025-01-15", "found": 28, "imported": 25, "duplicates": 2, "errors": 1},
    {"id": "3", "file": "extrato-dez.xlsx", "format": "Excel", "date": "2024-12-28", "found": 67, "imported": 67, "duplicates": 0, "errors": 0},
]

SEED_BUSINESS_ACCOUNTS = [
    {"id": "bacc1", "workspaceId": "w2", "name": "Conta PJ", "institution": "Banco do Brasil", "type": "checking", "balance": 32500, "color": "#facc15", "icon": "landmark", "currency": "BRL"},
    {"id": "bacc2", "workspaceId": "w2", "name": "Conta Digital PJ", "institution": "Nubank", "type": "digital", "balance": 18900, "color": "#8b5cf6", "icon": "wallet", "currency": "BRL"},
    {"id": "bacc3", "workspaceId": "w2", "name": "Reserva da Empresa", "institution": "Inter", "type": "savings", "balance": 25000, "color": "#f97316", "icon": "piggyBank", "currency": "BRL"},
]

SEED_BUSINESS_CARDS = [
    {"id": "bcard1", "workspaceId": "w2", "name": "BB Empresarial", "bank": "Banco do Brasil", "brand": "Visa", "limit": 20000, "closingDay": 20, "dueDay": 28, "last4": "7745", "color": "#0f172a", "accountId": "bacc1"},
]

SEED_COST_CENTERS = [
    {"id": "cc1", "workspaceId": "w2", "name": "Administrativo", "color": "#64748b", "icon": "building"},
    {"id": "cc2", "workspaceId": "w2", "name": "Marketing", "color": "#ec4899", "icon": "sparkles"},
    {"id": "cc3", "workspaceId": "w2", "name": "Comercial", "color": "#22c55e", "icon": "trendingUp"},
    {"id": "cc4", "workspaceId": "w2", "name": "Operações", "color": "#3b82f6", "icon": "settings"},
    {"id": "cc5", "workspaceId": "w2", "name": "Tecnologia", "color": "#8b5cf6", "icon": "laptop"},
    {"id": "cc6", "workspaceId": "w2", "name": "Logística", "color": "#f97316", "icon": "car"},
]
# ⚙️ [FIM: DOMÍNIO - SEED - CATEGORY KEYWORD ROWS]


# ⚙️ [INÍCIO: DOMÍNIO - SEED - BUSINESS TRANSACTIONS]
def business_transactions() -> list[dict[str, Any]]:
    """Lancamentos da Empresa A no mes corrente (mesma ideia do seed do frontend)."""
    month = get_current_month()
    return [
        {"id": "bt1", "workspaceId": "w2", "type": "income", "description": "Serviços prestados - Empresa ABC", "amount": 18000, "date": f"{month}-05", "categoryId": "cat9", "accountId": "bacc1", "status": "paid", "tags": ["faturamento"], "isFixed": False},
        {"id": "bt2", "workspaceId": "w2", "type": "income", "description": "Consultoria - Tech Solutions", "amount": 12000, "date": f"{month}-12", "categoryId": "cat9", "accountId": "bacc2", "status": "paid", "tags": ["faturamento"], "isFixed": False},
        {"id": "bt3", "workspaceId": "w2", "type": "expense", "description": "Aluguel do escritório", "amount": 3800, "date": f"{month}-05", "categoryId": "cat1", "costCenterId": "cc1", "accountId": "bacc1", "status": "paid", "tags": ["fixo"], "isFixed": True},
        {"id": "bt4", "workspaceId": "w2", "type": "expense", "description": "Pró-labore sócios", "amount": 9000, "date": f"{month}-05", "categoryId": "cat8", "costCenterId": "cc1", "accountId": "bacc1", "status": "paid", "tags": ["folha"], "isFixed": True},
        {"id": "bt5", "workspaceId": "w2", "type": "expense", "description": "Folha de pagamento", "amount": 14500, "date": f"{month}-05", "categoryId": "cat8", "costCenterId": "cc1", "accountId": "bacc1", "status": "paid", "tags": ["folha"], "isFixed": True},
        {"id": "bt6", "workspaceId": "w2", "type": "expense", "description": "Softwares e assinaturas", "amount": 890, "date": f"{month}-08", "categoryId": "cat7", "costCenterId": "cc5", "accountId": "bacc2", "cardId": "bcard1", "status": "paid", "tags": ["sistema"], "isFixed": True},
        {"id": "bt7", "workspaceId": "w2", "type": "expense", "description": "Compra de estoque", "amount": 6200, "date": f"{month}-10", "categoryId": "cat11", "costCenterId": "cc6", "accountId": "bacc1", "status": "paid", "tags": ["estoque"], "isFixed": False},
        {"id": "bt8", "workspaceId": "w2", "type": "expense", "description": "Marketing digital", "amount": 1500, "date": f"{month}-15", "categoryId": "cat11", "costCenterId": "cc2", "accountId": "bacc2", "cardId": "bcard1", "status": "paid", "tags": ["variável"], "isFixed": False},
        {"id": "bt9", "workspaceId": "w2", "type": "expense", "description": "Impostos - DAS", "amount": 980, "date": f"{month}-20", "categoryId": "cat12", "costCenterId": "cc1", "accountId": "bacc1", "status": "paid", "tags": ["fixo"], "isFixed": True},
    ]
# ⚙️ [FIM: DOMÍNIO - SEED - BUSINESS TRANSACTIONS]


# ⚙️ [INÍCIO: DOMÍNIO - SEED - DEMO SEED]
def demo_seed() -> dict[str, list[dict[str, Any]]]:
    """Mapa recurso -> registros de demonstracao (mesmos dados de `src/data/seed.ts`)."""
    return {
        "workspaces": SEED_WORKSPACES,
        "categories": SEED_CATEGORIES,
        "institutions": SEED_INSTITUTIONS,
        "accounts": [*SEED_ACCOUNTS, *SEED_BUSINESS_ACCOUNTS],
        "cards": [*SEED_CARDS, *SEED_BUSINESS_CARDS],
        "transactions": [*SEED_TRANSACTIONS, *business_transactions()],
        "budgets": SEED_BUDGETS,
        "goals": SEED_GOALS,
        "investments": SEED_INVESTMENTS,
        "notifications": SEED_NOTIFICATIONS,
        "clients": SEED_CLIENTS,
        "receivables": SEED_RECEIVABLES,
        "costCenters": SEED_COST_CENTERS,
        "categoryKeywords": SEED_CATEGORY_KEYWORDS,
        "importJobs": SEED_IMPORT_JOBS,
    }
# ⚙️ [FIM: DOMÍNIO - SEED - DEMO SEED]


# ⚙️ [INÍCIO: DOMÍNIO - SEED - CATEGORIAS PADRAO]
def categorias_padrao(user_id: str) -> list[dict[str, Any]]:
    """Categorias iniciais de receita e despesa para uma conta nova.

    Mesmo conteudo de `SEED_CATEGORIES` (nomes em pt-BR, que casam com o mapeamento das
    categorias da Pluggy em `domain/openfinance.py`). Sao um PONTO DE PARTIDA: depois de
    criadas sao categorias normais — podem ser renomeadas, ter o icone trocado ou ser
    excluidas, e nao voltam (o bootstrap so as cria no primeiro acesso).
    """
    return [{**categoria, "userId": user_id} for categoria in SEED_CATEGORIES]
# ⚙️ [FIM: DOMÍNIO - SEED - CATEGORIAS PADRAO]


# ⚙️ [INÍCIO: DOMÍNIO - SEED - PALAVRAS CHAVE PADRAO]
def palavras_chave_padrao() -> list[dict[str, Any]]:
    """Dicionario padrao de palavras-chave (global, sem dono).

    Usado pela migracao (backfill) e pelo `/bootstrap/defaults`: sao dados de REFERENCIA, como
    `institutions` — o "Excluir tudo" nao os toca e eles podem ser corrigidos sem publicar codigo.
    """
    return [dict(linha) for linha in SEED_CATEGORY_KEYWORDS]


# Conta do seed -> nome. Serve para LIGAR a meta padrao (ex.: Reserva de Emergencia -> `acc2`)
# a conta padrao de mesmo nome que existir no workspace.
CONTAS_PADRAO_POR_ID = {conta["id"]: conta["name"] for conta in SEED_ACCOUNTS}
# ⚙️ [FIM: DOMÍNIO - SEED - PALAVRAS CHAVE PADRAO]


# ⚙️ [INÍCIO: DOMÍNIO - SEED - CONTAS PADRAO]
def contas_padrao(workspace_id: str) -> list[dict[str, Any]]:
    """Contas iniciais de um workspace: mesma ESTRUTURA do seed, com saldo **zerado**.

    Diferente de `seed_database` (dados de demonstracao), isto e o PONTO DE PARTIDA que o
    botao "Restaurar padroes" recria depois de o usuario apagar tudo. So a estrutura vem
    daqui — nome, instituicao, tipo, cor e icone. O SALDO nao: quanto ha em cada conta e
    informacao do usuario e o app nunca inventa dinheiro.
    """
    return [
        {
            **{
                chave: valor
                for chave, valor in conta.items()
                if chave not in {"id", "workspaceId", "balance"}
            },
            "workspaceId": workspace_id,
            "balance": 0.0,
        }
        for conta in SEED_ACCOUNTS
    ]
# ⚙️ [FIM: DOMÍNIO - SEED - CONTAS PADRAO]


# ⚙️ [INÍCIO: DOMÍNIO - SEED - METAS PADRAO]
def metas_padrao(
    workspace_id: str,
    contas_por_nome: dict[str, str] | None = None,
) -> list[dict[str, Any]]:
    """Metas iniciais de um workspace: estrutura do seed, progresso **zerado** e sem prazo.

    Mesma ideia das contas: nome, valor-alvo, prioridade, cor e icone sao a estrutura
    inicial; quanto ja foi guardado (`currentAmount`) e do usuario. O prazo fica vazio
    porque uma data fixa no codigo nasceria vencida.

    `contas_por_nome` (nome da conta -> id) liga a meta a conta padrao correspondente,
    quando ela existe no workspace.
    """
    disponiveis = contas_por_nome or {}
    metas: list[dict[str, Any]] = []

    for meta in SEED_GOALS:
        nome_da_conta = CONTAS_PADRAO_POR_ID.get(str(meta.get("accountId") or ""))
        metas.append(
            {
                **{
                    chave: valor
                    for chave, valor in meta.items()
                    if chave
                    not in {"id", "workspaceId", "accountId", "currentAmount", "deadline"}
                },
                "workspaceId": workspace_id,
                "currentAmount": 0.0,
                "deadline": "",
                "accountId": disponiveis.get(nome_da_conta) if nome_da_conta else None,
            }
        )

    return metas
# ⚙️ [FIM: DOMÍNIO - SEED - METAS PADRAO]


# ⚙️ [INÍCIO: DOMÍNIO - SEED - EFEITO NO SALDO]
def _efeito_no_saldo(row: dict[str, Any]) -> dict[str, float]:
    """Efeito de um lançamento do seed no saldo das contas (mesma regra do `apply_effect`)."""
    if row.get("status") != "paid" or row.get("cardId"):
        return {}
    amount = float(row.get("amount") or 0)
    account_id = row.get("accountId")
    tipo = row.get("type")
    if tipo == "income":
        return {account_id: amount} if account_id else {}
    if tipo == "expense":
        return {account_id: -amount} if account_id else {}
    if tipo == "transfer":
        efeito: dict[str, float] = {}
        if account_id:
            efeito[account_id] = -amount
        if row.get("toAccountId"):
            efeito[row["toAccountId"]] = amount
        return efeito
    return {}
# ⚙️ [FIM: DOMÍNIO - SEED - EFEITO NO SALDO]


# ⚙️ [INÍCIO: DOMÍNIO - SEED - SEED DATABASE]
def seed_database(db: Session, demo: bool = True) -> dict[str, int]:
    """Semeia apenas as tabelas VAZIAS (idempotente, nao sobrescreve dados reais).

    As TRANSAÇÕES passam pelo FLUXO ÚNICO (`lancamentos.criar`): mesma classificação, construtor
    canônico e efeito no saldo das demais origens. Para o saldo do demo continuar sendo o valor
    DECLARADO, cada conta começa com o saldo de ABERTURA (`declarado - efeito das transações`) —
    assim nenhuma transação "infla" a conta, e a compra de cartão segue sem mover o caixa (§D2).
    """
    if not demo:
        return {}

    dados = demo_seed()
    inserted: dict[str, int] = {}
    for name, rows in dados.items():
        if name == "transactions":
            continue  # entram depois, pelo fluxo único (precisam das contas já gravadas)
        model = RESOURCES[name]
        if db.query(model).count() > 0:
            continue
        for row in rows:
            db.add(model(**row))
        inserted[name] = len(rows)

    transacoes = dados.get("transactions") or []
    if transacoes and db.query(RESOURCES["transactions"]).count() == 0:
        abertura: dict[str, float] = {}
        for row in transacoes:
            for account_id, delta in _efeito_no_saldo(row).items():
                abertura[account_id] = abertura.get(account_id, 0.0) + delta
        for account in db.query(RESOURCES["accounts"]).all():
            account.balance = float(account.balance or 0) - abertura.get(account.id, 0.0)
        db.flush()

        for row in transacoes:
            dados_do_lancamento = {
                chave: valor for chave, valor in row.items() if chave != "workspaceId"
            }
            # O demo já DECIDIU a categoria: não deixa a cadeia de categorização reclassificar.
            if dados_do_lancamento.get("categoryId"):
                dados_do_lancamento.setdefault("categorySource", "manual")
            criar_lancamento(
                db,
                dados_do_lancamento,
                source="manual",
                workspace_id=row.get("workspaceId"),
                aplicar_saldo=True,
            )
        inserted["transactions"] = len(transacoes)

    if inserted:
        db.commit()
    return inserted
# ⚙️ [FIM: DOMÍNIO - SEED - SEED DATABASE]


# ⚙️ [INÍCIO: DOMÍNIO - SEED - INSERT ROWS]
def insert_rows(db: Session, name: str, rows: list[dict[str, Any]]) -> int:
    """Insere registros em um recurso (usado pela migracao do localStorage)."""
    model = RESOURCES.get(name)
    if model is None:
        raise KeyError(f"Recurso desconhecido: {name}")

    valid_columns = {column.name for column in model.__table__.columns}
    count = 0
    for row in rows:
        if not isinstance(row, dict):
            continue
        payload = {key: value for key, value in row.items() if key in valid_columns}
        if not payload.get("id"):
            continue
        db.merge(model(**payload))
        count += 1
    db.commit()
    return count
# ⚙️ [FIM: DOMÍNIO - SEED - INSERT ROWS]






# ⚙️ [FIM: DOMÍNIO - SEED]
