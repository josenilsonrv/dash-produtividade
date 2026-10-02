// 🎨 [INÍCIO: PÁGINA - CREDITCARDS]
import { Fragment, useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useApp } from '../context/AppContext.tsx';
import { Card } from '../components/ui/Card.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { CardFormModal } from '../components/forms/CardFormModal.tsx';
import { CreditCardSummary } from '../components/cards/CreditCardSummary.tsx';
import { CreditCardExpandedPanel } from '../components/cards/CreditCardExpandedPanel.tsx';
import { currentStatementForCard, openCardAmount } from '../lib/creditCardStatements.ts';
import { useConsultaFatiada } from '../services/queries.ts';
import type { CreditCard, Transaction } from '../types/index.ts';

/** Cartões por linha no desktop (mesma proporção de antes). */
const CARDS_PER_ROW = 2;

// 🎨 [INÍCIO: PÁGINA - CREDITCARDS - CARD DETAIL]
/**
 * Cartão em um TILE: a fatura e o limite são derivados só das transações DAQUELE cartão.
 *
 * Cada tile lê a própria FATIA (`GET /api/transactions?cardId=...`, §T3) em vez de a página inteira
 * hidratar a coleção de transações — o mesmo motor (`creditCardStatements`) recebe a fatia do cartão.
 */
const CardTile: React.FC<{
  card: CreditCard;
  expanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}> = ({ card, expanded, onToggle, onEdit, onDelete }) => {
  const { cardStatementPayments } = useApp();
  const { dados } = useConsultaFatiada<Transaction[]>('transactions', { cardId: card.id });
  const doCartao = dados ?? [];
  const statement = currentStatementForCard(card, doCartao, cardStatementPayments);
  const limitUsed = openCardAmount(card, doCartao, cardStatementPayments);

  return (
    <CreditCardSummary
      card={card}
      statement={statement}
      limitUsed={limitUsed}
      expanded={expanded}
      onToggle={onToggle}
      onEdit={onEdit}
      onDelete={onDelete}
    />
  );
};

/**
 * Central de cartões: o grid continua compacto e cada cartão abre seus detalhes
 * INLINE (sem rota, sem modal, sem recarregar) — §1/§2 do spec de cartões.
 */
// 🎨 [FIM: PÁGINA - CREDITCARDS - CARD DETAIL]
// 🎨 [INÍCIO: PÁGINA - CREDITCARDS - CREDIT CARDS PAGE]
export const CreditCardsPage: React.FC = () => {
  const { cards, deleteCard } = useApp();
  const [editing, setEditing] = useState<CreditCard | null>(null);
  const [toDelete, setToDelete] = useState<CreditCard | null>(null);
  // 🎨 [INÍCIO: PÁGINA - CREDITCARDS - JANELA DO CELULAR]
  /*
   * A página é DONA da janela do celular (`mobileEntryLabel`) e a FECHA ao salvar/cancelar. Sem
   * isto o layout usaria o estado INTERNO e a janela continuaria aberta depois do cadastro.
   */
  const [entradaAberta, setEntradaAberta] = useState(false);
  // 🎨 [FIM: PÁGINA - CREDITCARDS - JANELA DO CELULAR]

  // 🎨 [INÍCIO: PÁGINA - CREDITCARDS - PAINEL DO CADASTRO]
  /*
   * O formulário do cartão (criar E editar) vive no PAINEL ao lado (`CardFormModal` em modo `panel`):
   * não há mais modal do cadastro da própria seção. `versaoDoCadastro` REMONTA o painel a cada
   * save/cancelar — é o que devolve o formulário ao estado limpo.
   */
  const [versaoDoCadastro, setVersaoDoCadastro] = useState(0);

  /** Fecha a janela do celular, encerra a edição e devolve o painel ao formulário limpo. */
  const fecharCadastro = () => {
    setEditing(null);
    // 🎨 [INÍCIO: PÁGINA - CREDITCARDS - FECHAMENTO DA JANELA]
    setEntradaAberta(false);
    // 🎨 [FIM: PÁGINA - CREDITCARDS - FECHAMENTO DA JANELA]
    setVersaoDoCadastro((v) => v + 1);
  };
  // 🎨 [FIM: PÁGINA - CREDITCARDS - PAINEL DO CADASTRO]
  // Um cartão expandido por vez. Para permitir vários, basta trocar por Set<string>.
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Grid em linhas de 2 — a fatura/limite de cada cartão é lida no próprio tile (fatia por `cardId`).
  const rows = useMemo(() => {
    const chunks: CreditCard[][] = [];
    for (let i = 0; i < cards.length; i += CARDS_PER_ROW) {
      chunks.push(cards.slice(i, i + CARDS_PER_ROW));
    }
    return chunks;
  }, [cards]);

  return (
    <OperationalPageLayout
      title="Cartões de Crédito"
      description={`${cards.length} cartões cadastrados`}
      mobileEntryLabel={editing ? 'Editar cartão' : 'Novo cartão'}
      mobileEntryOpen={editing ? true : entradaAberta}
      onMobileEntryOpenChange={(aberto) => {
        setEntradaAberta(aberto);
        if (!aberto) { setEditing(null); setVersaoDoCadastro((v) => v + 1); }
      }}
      aside={
        /*
         * Cadastro da seção AO LADO (padrão de Despesas): o MESMO formulário cria e edita — o modal
         * deixou de existir. `key` remonta o painel a cada save/cancelar para limpar os campos.
         */
        <CardFormModal
          key={versaoDoCadastro}
          variant="panel"
          isOpen
          onClose={fecharCadastro}
          editing={editing}
        />
      }
    >
      <div className="space-y-6">

      {cards.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon="creditCard"
            title="Nenhum cartão cadastrado"
            description="Use o formulário ao lado para cadastrar um cartão e acompanhar faturas, limites e parcelamentos."
          />
        </Card>
      ) : (
        <div className="space-y-6">
          {rows.map((row, rowIndex) => {
            const expanded = expandedId ? row.find((c) => c.id === expandedId) ?? null : null;
            return (
              <Fragment key={rowIndex}>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {row.map((card) => (
                    <CardTile
                      key={card.id}
                      card={card}
                      expanded={expandedId === card.id}
                      onToggle={() => setExpandedId((prev) => (prev === card.id ? null : card.id))}
                      onEdit={() => setEditing(card)}
                      onDelete={() => setToDelete(card)}
                    />
                  ))}
                </div>

                <AnimatePresence>
                  {expanded && (
                    <CreditCardExpandedPanel
                      key={expanded.id}
                      card={expanded}
                      onCollapse={() => setExpandedId(null)}
                    />
                  )}
                </AnimatePresence>
              </Fragment>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir cartão"
        message={toDelete ? `Excluir o cartão "${toDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteCard(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
      </div>
    </OperationalPageLayout>
  );
};
// 🎨 [FIM: PÁGINA - CREDITCARDS - CREDIT CARDS PAGE]
// 🎨 [FIM: PÁGINA - CREDITCARDS]
