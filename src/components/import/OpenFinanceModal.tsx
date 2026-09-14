import { useEffect, useState } from 'react';
import { Modal } from '../ui/Modal.tsx';
import { Button } from '../ui/Button.tsx';
import { Field, Select } from '../ui/Field.tsx';
import { Icon } from '../../lib/icons.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { useApp } from '../../context/AppContext.tsx';
import {
  buildConnection, createConsent, delay, listConnections, listInstitutions,
  mockAccount, mockTransactions, patchConnection, removeConnection, saveConnection,
} from '../../services/openFinance.ts';
import { formatDate, todayISO } from '../../lib/format.ts';
import type { Institution, ImportJob, OpenFinanceConnection, OpenFinanceScope } from '../../types/index.ts';

export interface OpenFinanceModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type Step = 'select' | 'consent' | 'connecting' | 'done';

const SCOPES: { value: OpenFinanceScope; label: string }[] = [
  { value: 'accounts', label: 'Saldos e contas' },
  { value: 'transactions', label: 'Transações' },
  { value: 'cards', label: 'Cartões' },
];

export const OpenFinanceModal: React.FC<OpenFinanceModalProps> = ({ isOpen, onClose }) => {
  const { addAccount, importTransactions, pushToast } = useApp();
  const [step, setStep] = useState<Step>('select');
  const [institutionId, setInstitutionId] = useState('');
  const [scopes, setScopes] = useState<OpenFinanceScope[]>(['accounts', 'transactions']);
  const [connections, setConnections] = useState<OpenFinanceConnection[]>([]);
  const [result, setResult] = useState<ImportJob | null>(null);
  const [toRevoke, setToRevoke] = useState<OpenFinanceConnection | null>(null);

  const institutions: Institution[] = listInstitutions();
  const institution = institutions.find((i) => i.id === institutionId) ?? null;

  useEffect(() => {
    if (!isOpen) return;
    setStep('select');
    setInstitutionId('');
    setResult(null);
    setConnections(listConnections());
  }, [isOpen]);

  const toggleScope = (scope: OpenFinanceScope) => {
    setScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]));
  };

  const handleConnect = async () => {
    if (!institution) return;
    setStep('connecting');
    const consent = createConsent(institution.id);
    await delay(1200);

    const account = addAccount(mockAccount(institution));
    const job = importTransactions(mockTransactions(account.id), {
      file: `${institution.name} (Open Finance)`,
      format: 'Open Finance',
    });

    const connection = buildConnection(institution, scopes, consent.consentId, consent.expiresAt);
    connection.accountIds = [account.id];
    const saved = saveConnection(connection);

    setConnections(saved);
    setResult(job);
    setStep('done');
  };

  const handleSync = (connection: OpenFinanceConnection) => {
    if (connection.accountIds.length === 0) {
      pushToast('Nenhuma conta vinculada a esta conexão.', 'warning');
      return;
    }
    const accountId = connection.accountIds[0];
    const all = mockTransactions(accountId).map((t) => ({ ...t, date: todayISO() }));
    const job = importTransactions(all, {
      file: `${connection.institutionName} (sincronização)`,
      format: 'Open Finance',
    });
    const updated = patchConnection(connection.id, { lastSyncAt: todayISO() });
    setConnections(updated);
    setResult(job);
  };

  const scopesLabel = (values: OpenFinanceScope[]) =>
    values.map((v) => SCOPES.find((s) => s.value === v)?.label ?? v).join(', ');

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Open Finance" size="lg">
      <div className="space-y-5">
        {step === 'select' && (
          <>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Conecte um banco para importar contas e transações automaticamente.
              <span className="block mt-1 text-xs text-amber-600 dark:text-amber-400">
                Ambiente de demonstração (sandbox): os dados são simulados.
              </span>
            </p>
            <Field label="Instituição">
              <Select value={institutionId} onChange={(e) => setInstitutionId(e.target.value)}>
                <option value="">Selecione o banco...</option>
                {institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </Select>
            </Field>
            <div className="flex justify-end gap-3 pt-2">
              <Button variant="secondary" onClick={onClose}>Cancelar</Button>
              <Button disabled={!institutionId} onClick={() => setStep('consent')}>
                <Icon name="plug" size={16} /> Continuar
              </Button>
            </div>
          </>
        )}

        {step === 'consent' && institution && (
          <>
            <div className="flex items-center gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: institution.color + '20', color: institution.color }}>
                <Icon name={institution.logoKey} size={20} />
              </div>
              <div>
                <p className="font-medium text-gray-900 dark:text-white">{institution.name}</p>
                <p className="text-xs text-gray-500">Consentimento válido por 12 meses</p>
              </div>
            </div>

            <div>
              <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Permissões</p>
              <div className="space-y-2">
                {SCOPES.map((scope) => (
                  <label key={scope.value} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <input
                      type="checkbox"
                      checked={scopes.includes(scope.value)}
                      onChange={() => toggleScope(scope.value)}
                      className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    {scope.label}
                  </label>
                ))}
              </div>
            </div>

            <p className="text-xs text-gray-500 dark:text-gray-400">
              Ao continuar, você autoriza o FINCONTROL a acessar os dados selecionados desta instituição.
            </p>

            <div className="flex justify-between gap-3 pt-2">
              <Button variant="ghost" onClick={() => setStep('select')}>Voltar</Button>
              <Button disabled={scopes.length === 0} onClick={handleConnect}>Autorizar e conectar</Button>
            </div>
          </>
        )}

        {step === 'connecting' && (
          <div className="flex flex-col items-center justify-center py-10 gap-3">
            <Icon name="loader" size={28} className="animate-spin text-indigo-600" />
            <p className="text-sm text-gray-500">Autorizando com {institution?.name}...</p>
          </div>
        )}

        {step === 'done' && (
          <>
            <div className="flex items-start gap-3 p-3 rounded-xl bg-green-50 dark:bg-green-900/20">
              <Icon name="check" size={20} className="text-green-600 mt-0.5" />
              <div>
                <p className="font-medium text-green-800 dark:text-green-300">{institution?.name} conectado!</p>
                {result && (
                  <p className="text-xs text-green-700 dark:text-green-400 mt-0.5">
                    {result.imported} transação(ões) importada(s) • {result.duplicates} duplicada(s)
                  </p>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setStep('select')}>Conectar outro</Button>
              <Button onClick={onClose}>Concluir</Button>
            </div>
          </>
        )}

        {connections.length > 0 && (
          <div className="pt-4 border-t border-gray-200 dark:border-gray-700">
            <p className="text-sm font-semibold text-gray-900 dark:text-white mb-3">Conexões ativas</p>
            <div className="space-y-2">
              {connections.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{c.institutionName}</p>
                    <p className="text-xs text-gray-500">
                      {scopesLabel(c.scopes)} • expira {formatDate(c.consentExpiresAt)}
                      {c.lastSyncAt ? ` • sincronizado ${formatDate(c.lastSyncAt)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button onClick={() => handleSync(c)} title="Sincronizar" aria-label="Sincronizar" className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors">
                      <Icon name="refresh" size={16} />
                    </button>
                    <button onClick={() => setToRevoke(c)} title="Revogar" aria-label="Revogar" className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors">
                      <Icon name="unlink" size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={!!toRevoke}
        title="Revogar conexão"
        message={toRevoke ? `Revogar o acesso a "${toRevoke.institutionName}"? O consentimento será cancelado.` : ''}
        confirmLabel="Revogar"
        onConfirm={() => { if (toRevoke) setConnections(removeConnection(toRevoke.id)); }}
        onClose={() => setToRevoke(null)}
      />
    </Modal>
  );
};

