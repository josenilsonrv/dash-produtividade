// 🎨 [INÍCIO: PÁGINA - CREDITCARDS]
import { Fragment, useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Icon } from '../lib/icons.tsx';
import { CardFormModal } from '../components/forms/CardFormModal.tsx';
import { CreditCardSummary } from '../components/cards/CreditCardSummary.tsx';
import { CreditCardExpandedPanel } from '../components/cards/CreditCardExpandedPanel.tsx';
import { currentStatementForCard, openCardAmount } from '../lib/creditCardStatements.ts';
import type { CardStatement } from '../lib/creditCardStatements.ts';
import type { CreditCard } from '../types/index.ts';

/** Cartões por linha no desktop (mesma proporção de antes). */
const CARDS_PER_ROW = 2;

// 🎨 [INÍCIO: PÁGINA - CREDITCARDSPAGE - CARD DETAIL]
interface CardDetail {
  card: CreditCard;
  statement: CardStatement;
  limitUsed: number;
}

/**
 * Central de cartões: o grid continua compacto e cada cartão abre seus detalhes
 * INLINE (sem rota, sem modal, sem recarregar) — §1/§2 do spec de cartões.
 */
// 🎨 [FIM: PÁGINA - CREDITCARDSPAGE - CARD DETAIL]
// 🎨 [INÍCIO: PÁGINA - CREDITCARDSPAGE - CREDIT CARDS PAGE]
export const CreditCardsPage: React.FC = () => {
  const { cards, transactions, cardStatementPayments, deleteCard } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CreditCard | null>(null);
  const [toDelete, setToDelete] = useState<CreditCard | null>(null);
  // Um cartão expandido por vez. Para permitir vários, basta trocar por Set<string>.
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const details = useMemo<CardDetail[]>(
    () =>
      cards.map((card) => ({
        card,
        statement: currentStatementForCard(card, transactions, cardStatementPayments),
        limitUsed: openCardAmount(card, transactions, cardStatementPayments),
      })),
    [cards, transactions, cardStatementPayments],
  );

  const rows = useMemo(() => {
    const chunks: CardDetail[][] = [];
    for (let i = 0; i < details.length; i += CARDS_PER_ROW) {
      chunks.push(details.slice(i, i + CARDS_PER_ROW));
    }
    return chunks;
  }, [details]);

  return (
    <div className="space-y-6">
      {/*
       * Cabecalho responsivo (como nas demais secoes): no celular o titulo fica sozinho e o botao
       * de "Novo" desce para a propria linha, com a MESMA classe dos outros botoes de secao.
       */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Cartões de Crédito</h1>
          <p className="text-gray-500 dark:text-gray-400">{cards.length} cartões cadastrados</p>
        </div>
        <Button size="sm" className="w-full sm:w-auto" onClick={() => { setEditing(null); setModalOpen(true); }}>
          <Icon name="add" size={16} /> Novo Cartão
        </Button>
      </div>

      {cards.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon="creditCard"
            title="Nenhum cartão cadastrado"
            description="Cadastre um cartão para acompanhar faturas, limites e parcelamentos."
            action={
              <Button onClick={() => { setEditing(null); setModalOpen(true); }}>
                <Icon name="add" size={16} /> Novo Cartão
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="space-y-6">
          {rows.map((row, rowIndex) => {
            const expanded = expandedId ? row.find((item) => item.card.id === expandedId) ?? null : null;
            return (
              <Fragment key={rowIndex}>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {row.map(({ card, statement, limitUsed }) => (
                    <CreditCardSummary
                      key={card.id}
                      card={card}
                      statement={statement}
                      limitUsed={limitUsed}
                      expanded={expandedId === card.id}
                      onToggle={() => setExpandedId((prev) => (prev === card.id ? null : card.id))}
                      onEdit={() => { setEditing(card); setModalOpen(true); }}
                      onDelete={() => setToDelete(card)}
                    />
                  ))}
                </div>

                <AnimatePresence>
                  {expanded && (
                    <CreditCardExpandedPanel
                      key={expanded.card.id}
                      card={expanded.card}
                      onCollapse={() => setExpandedId(null)}
                    />
                  )}
                </AnimatePresence>
              </Fragment>
            );
          })}
        </div>
      )}

      <CardFormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} editing={editing} />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir cartão"
        message={toDelete ? `Excluir o cartão "${toDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteCard(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
};
// 🎨 [FIM: PÁGINA - CREDITCARDSPAGE - CREDIT CARDS PAGE]
// 🎨 [FIM: PÁGINA - CREDITCARDS]
