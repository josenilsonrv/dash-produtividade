import { useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Card } from '../components/ui/Card.tsx';
import { Modal } from '../components/ui/Modal.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { Icon } from '../lib/icons.tsx';
import type { IconName } from '../lib/icons.tsx';
import { ImportFileModal } from '../components/import/ImportFileModal.tsx';
import type { ImportFormat } from '../components/import/ImportFileModal.tsx';
import { ImportTemplateModal } from '../components/import/ImportTemplateModal.tsx';
import { OpenFinanceModal } from '../components/import/OpenFinanceModal.tsx';
import type { ImportJob } from '../types/index.ts';

type FormatKind = 'file' | 'openfinance' | 'templates' | 'pdf';

const FORMATS: { title: string; desc: string; icon: IconName; color: string; kind: FormatKind }[] = [
  { title: 'OFX', desc: 'Extrato bancário padrão', icon: 'landmark', color: '#3b82f6', kind: 'file' },
  { title: 'CSV', desc: 'Arquivo texto separado por vírgulas', icon: 'file', color: '#22c55e', kind: 'file' },
  { title: 'Excel', desc: 'Planilhas .xlsx', icon: 'spreadsheet', color: '#3b82f6', kind: 'file' },
  { title: 'PDF', desc: 'Extratos e faturas em PDF', icon: 'list', color: '#ef4444', kind: 'pdf' },
  { title: 'Open Finance', desc: 'Conectar via APIs autorizadas', icon: 'plug', color: '#0ea5e9', kind: 'openfinance' },
  { title: 'Modelos', desc: 'Gerenciar modelos de importação', icon: 'settings', color: '#f59e0b', kind: 'templates' },
];

export const ImportPage: React.FC = () => {
  const { importJobs, undoImport, formatDate } = useApp();
  const [fileFormat, setFileFormat] = useState<ImportFormat | null>(null);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [ofOpen, setOfOpen] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [toUndo, setToUndo] = useState<ImportJob | null>(null);

  const handleCard = (kind: FormatKind, title: string) => {
    if (kind === 'openfinance') setOfOpen(true);
    else if (kind === 'templates') setTplOpen(true);
    else if (kind === 'pdf') setPdfOpen(true);
    else setFileFormat(title as ImportFormat);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Importações</h1>
          <p className="text-gray-500 dark:text-gray-400">Importe seus extratos e faturas</p>
        </div>
      </div>

      {/* Opções */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {FORMATS.map((item) => (
          <Card key={item.title} className="p-5" onClick={() => handleCard(item.kind, item.title)}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ backgroundColor: item.color + '20', color: item.color }}>
                <Icon name={item.icon} size={22} />
              </div>
              <div>
                <p className="font-semibold text-gray-900 dark:text-white">{item.title}</p>
                <p className="text-xs text-gray-500">{item.desc}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Card className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Histórico de Importações</h3>
        {importJobs.length === 0 ? (
          <EmptyState icon="download" title="Nenhuma importação" description="Escolha um formato acima para importar seus dados." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-gray-700/50">
                <tr>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase">Arquivo</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase hidden sm:table-cell">Formato</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase hidden md:table-cell">Data</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase">Encontradas</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase hidden sm:table-cell">Importadas</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase hidden sm:table-cell">Duplicadas</th>
                  <th className="text-right px-4 py-3 text-xs font-medium text-gray-500 uppercase">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {importJobs.map((item) => (
                  <tr key={item.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/30">
                    <td className="px-4 py-3 text-sm text-gray-900 dark:text-white font-medium">{item.file}</td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">{item.format}</td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">{formatDate(item.date)}</td>
                    <td className="px-4 py-3 text-sm text-gray-900 dark:text-white font-medium">{item.found}</td>
                    <td className="px-4 py-3 text-sm text-green-600 font-medium hidden sm:table-cell">{item.imported}</td>
                    <td className="px-4 py-3 text-sm text-yellow-600 font-medium hidden sm:table-cell">{item.duplicates}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => setToUndo(item)}
                        title="Desfazer"
                        aria-label="Desfazer"
                        className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors"
                      >
                        <Icon name="unlink" size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {fileFormat && (
        <ImportFileModal isOpen onClose={() => setFileFormat(null)} format={fileFormat} />
      )}

      <OpenFinanceModal isOpen={ofOpen} onClose={() => setOfOpen(false)} />
      <ImportTemplateModal isOpen={tplOpen} onClose={() => setTplOpen(false)} />

      <Modal isOpen={pdfOpen} onClose={() => setPdfOpen(false)} title="Importar PDF" size="sm">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-900/30 text-amber-600 flex items-center justify-center flex-shrink-0">
            <Icon name="info" size={20} />
          </div>
          <p className="text-sm text-gray-600 dark:text-gray-300 pt-2">
            A leitura de PDF exige OCR e será habilitada pela integração com o backend Python.
            Por enquanto, exporte o extrato em OFX, CSV ou Excel.
          </p>
        </div>
        <div className="flex justify-end pt-6">
          <button onClick={() => setPdfOpen(false)} className="px-4 py-2.5 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 text-sm font-medium hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors">
            Entendi
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={!!toUndo}
        title="Desfazer importação"
        message={toUndo ? `Desfazer "${toUndo.file}"? As ${toUndo.imported} transação(ões) importadas serão removidas.` : ''}
        confirmLabel="Desfazer"
        onConfirm={() => { if (toUndo) undoImport(toUndo.id); }}
        onClose={() => setToUndo(null)}
      />
    </div>
  );
};
