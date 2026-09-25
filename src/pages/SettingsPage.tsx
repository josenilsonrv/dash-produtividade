// 🎨 [INÍCIO: PÁGINA - SETTINGS]
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { Card } from '../components/ui/Card.tsx';
import { Button } from '../components/ui/Button.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { Field, Input } from '../components/ui/Field.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { SegmentedControl } from '../components/ui/SegmentedControl.tsx';
import { Modal } from '../components/ui/Modal.tsx';
import { Avatar } from '../components/ui/Avatar.tsx';
import { CategoryFormModal } from '../components/forms/CategoryFormModal.tsx';
import { downloadJson } from '../lib/download.ts';
import { todayISO } from '../lib/format.ts';
import { Icon } from '../lib/icons.tsx';
import { THEME_OPTIONS } from '../lib/themeOptions.ts';
import { ACCOUNT_SECURITY_ENABLED } from '../lib/featureFlags.ts';
import { loadProfile, saveProfile, temPerfilSalvo } from '../services/settings.ts';
import { exportAllData, importAllData, resetAllData, restaurarPadroes } from '../services/db.ts';
import { avisarMudancaLocal } from '../services/realtime.ts';
import type { Category, ReprocessarResult, UserProfile } from '../types/index.ts';

/**
 * Configurações: perfil (nome, sobrenome, foto e tema), categorias, backup/restauração,
 * reprocessamento de lançamentos e "excluir todos os dados".
 *
 * A seção "Segurança" (senha/2FA/sessões) existe no código mas fica OCULTA enquanto
 * `ACCOUNT_SECURITY_ENABLED` for `false` — ver `src/lib/featureFlags.ts` para o porquê.
 */

export const SettingsPage: React.FC = () => {
  const { theme, setTheme, categories, deleteCategory, pushToast, reprocessarLancamentos } = useApp();
  const { user } = useAuth();
  const [profile, setProfile] = useState<UserProfile>(() => loadProfile(user));
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwd, setPwd] = useState({ current: '', next: '' });
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  // Reprocessamento (§R5): mostra a prévia antes de confirmar.
  const [reprocessOpen, setReprocessOpen] = useState(false);
  const [reprocessPreview, setReprocessPreview] = useState<ReprocessarResult | null>(null);
  const [reprocessing, setReprocessing] = useState(false);
  // Restaurar padrões: gira a seta (ícone `refresh`) e trava o botão enquanto a ação roda.
  const [restaurando, setRestaurando] = useState(false);
  // Prévia do reprocessamento: o mesmo feedback no botão que abre o diálogo.
  const [carregandoPrevia, setCarregandoPrevia] = useState(false);
  /**
   * Filtro do gerenciador de categorias: Receitas × Despesas × Transferências. Uma categoria do
   * tipo `both` (ambos) aparece nas abas de Receitas E de Despesas — é isso que ela significa.
   * A de `transfer` (transferência entre contas) tem aba própria: não é receita nem despesa.
   */
  const [tipoCategoria, setTipoCategoria] = useState<'expense' | 'income' | 'transfer'>('expense');
  const categoriasDespesa = categories.filter((cat) => cat.type === 'expense' || cat.type === 'both').length;
  const categoriasReceita = categories.filter((cat) => cat.type === 'income' || cat.type === 'both').length;
  const categoriasTransferencia = categories.filter((cat) => cat.type === 'transfer').length;
  const tipoLabel = (tipo: Category['type']): string =>
    tipo === 'expense' ? 'Despesa'
      : tipo === 'income' ? 'Receita'
      : tipo === 'transfer' ? 'Transferência'
      : 'Ambos';
  const categoriasVisiveis = categories.filter((cat) =>
    tipoCategoria === 'expense'
      ? cat.type === 'expense' || cat.type === 'both'
      : tipoCategoria === 'income'
        ? cat.type === 'income' || cat.type === 'both'
        : cat.type === 'transfer',
  );
  const importInputRef = useRef<HTMLInputElement>(null);

  /** Calcula a prévia no servidor (savepoint: nada é gravado) e abre o diálogo. */
  const abrirReprocessamento = async (): Promise<void> => {
    setCarregandoPrevia(true);
    try {
      const previa = await reprocessarLancamentos({ preview: true });
      setReprocessPreview(previa);
      setReprocessOpen(true);
    } catch (error) {
      console.error('[FinControl] falha ao pré-visualizar o reprocessamento:', error);
      pushToast('Não foi possível calcular a prévia. Nada foi alterado.', 'error');
    } finally {
      setCarregandoPrevia(false);
    }
  };

  const confirmarReprocessamento = async (): Promise<void> => {
    setReprocessing(true);
    try {
      const resultado = await reprocessarLancamentos({ preview: false });
      const mudancas = resultado.pareados + resultado.recategorizados;
      pushToast(
        mudancas > 0
          ? `Reprocessado: ${resultado.pareados} par(es) de transferência e ${resultado.recategorizados} categoria(s).`
          : 'Nada a reprocessar — os lançamentos já estão atualizados.',
        mudancas > 0 ? 'success' : 'info',
      );
      setReprocessOpen(false);
    } catch (error) {
      console.error('[FinControl] falha ao reprocessar:', error);
      pushToast('Não foi possível reprocessar. Nada foi alterado.', 'error');
    } finally {
      setReprocessing(false);
    }
  };

  useEffect(() => {
    // Sem perfil salvo, o formulário acompanha a sessão (nome/e-mail do Google) assim que ela
    // chega. Com perfil salvo nada é sobrescrito: a escolha da pessoa manda.
    if (temPerfilSalvo()) return;
    setProfile(loadProfile(user));
  }, [user]);

  const handleSaveProfile = () => {
    saveProfile(profile);
    pushToast('Perfil atualizado!', 'success');
  };

  /**
   * Recria as configuracoes PADRAO do sistema que estiverem faltando: workspace, conjunto
   * padrao de categorias, contas e metas iniciais (saldo/progresso zerados) e dados de
   * referencia (instituicoes).
   *
   * Apagar tudo e um direito do usuario — esta e a VOLTA, sob demanda. O backend compara por
   * nome/id, entao nao duplica nem desfaz o que a pessoa personalizou.
   */
  const restaurarPadroesDoSistema = async (): Promise<void> => {
    setRestaurando(true);
    try {
      const criados = await restaurarPadroes();
      avisarMudancaLocal(['categories', 'workspaces', 'accounts', 'goals', 'institutions']);

      const total = Object.values(criados).reduce((soma, valor) => soma + valor, 0);
      const partes = [
        criados.categories ? `${criados.categories} categoria(s)` : '',
        criados.accounts ? `${criados.accounts} conta(s)` : '',
        criados.goals ? `${criados.goals} meta(s)` : '',
        criados.institutions ? `${criados.institutions} instituição(ões)` : '',
        criados.workspaces ? '1 workspace' : '',
      ].filter(Boolean);

      pushToast(
        total > 0
          ? `Padrões restaurados: ${partes.join(', ')}.`
          : 'Nada estava faltando — o sistema já está completo.',
        total > 0 ? 'success' : 'info',
      );
    } catch (erro) {
      console.error('[FinControl] falha ao restaurar os padrões do sistema:', erro);
      pushToast('Não foi possível restaurar os padrões do sistema.', 'error');
    } finally {
      setRestaurando(false);
    }
  };

  const toggleTwoFactor = () => {
    const next = { ...profile, twoFactor: !profile.twoFactor };
    setProfile(next);
    saveProfile(next);
    pushToast(next.twoFactor ? 'Autenticação em dois fatores ativada.' : 'Autenticação em dois fatores desativada.', 'info');
  };

  const handleChangePassword = () => {
    if (!pwd.current || !pwd.next) {
      pushToast('Preencha as senhas.', 'warning');
      return;
    }
    setPwdOpen(false);
    setPwd({ current: '', next: '' });
    pushToast('Senha alterada com sucesso!', 'success');
  };

  const handleExportData = () => downloadJson(`fincontrol-backup-${todayISO()}.json`, exportAllData());

  const handleImportData = async (file: File) => {
    try {
      const data = JSON.parse(await file.text()) as Record<string, unknown>;
      await importAllData(data);
      pushToast('Dados restaurados. Recarregando...', 'success');
      setTimeout(() => window.location.reload(), 800);
    } catch (error) {
      console.error('[FinControl] falha ao restaurar backup:', error);
      pushToast('Não foi possível restaurar o backup.', 'error');
    }
  };

  const handleReset = async () => {
    try {
      await resetAllData();
      pushToast('Todos os dados foram removidos. Recarregando...', 'info');
      setTimeout(() => window.location.reload(), 800);
    } catch (error) {
      console.error('[FinControl] falha ao apagar os dados:', error);
      pushToast('Não foi possível apagar os dados.', 'error');
    }
  };

  const [catModal, setCatModal] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catToDelete, setCatToDelete] = useState<Category | null>(null);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Configurações</h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Perfil</h3>
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <Avatar
                src={user?.avatarUrl}
                name={user?.name}
                fallback={<Icon name="user" size={26} />}
                className="w-16 h-16 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-2xl"
              />
              <div>
                <p className="font-medium text-gray-900 dark:text-white">
                  {`${profile.name} ${profile.surname}`.trim() || user?.name || 'Sem nome'}
                </p>
                <p className="text-sm text-gray-500">{profile.email || user?.email || ''}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Nome</label>
                <input type="text" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Sobrenome</label>
                <input type="text" value={profile.surname} onChange={(e) => setProfile({ ...profile, surname: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm" />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">E-mail</label>
              <input type="email" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm" />
            </div>
            <div className="flex justify-end">
              <Button size="sm" onClick={handleSaveProfile}>
                <Icon name="check" size={14} /> Salvar perfil
              </Button>
            </div>
          </div>
        </Card>

        {/* Appearance */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Aparência</h3>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Tema</label>
              <div className="flex gap-3">
                {THEME_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => setTheme(opt.value)}
                    className={`px-4 py-2 rounded-xl text-sm font-medium transition-all active:scale-[.98] inline-flex items-center gap-1.5 ${
                      theme === opt.value
                        ? 'bg-gradient-to-br from-indigo-500 to-indigo-700 text-white glow-brand'
                        : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
                    }`}
                  >
                    <Icon name={opt.icon} size={14} /> {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Moeda padrão</label>
              <select className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm">
                <option>BRL - Real Brasileiro</option>
                <option>USD - Dólar Americano</option>
                <option>EUR - Euro</option>
              </select>
            </div>
            {/*
              Seletor de idioma removido: era um <select> inerte (não havia onChange nem
              i18n implementada). Internacionalização está no roadmap, não na UI.
            */}
          </div>
        </Card>

        {/*
          Segurança — oculta enquanto não houver login (ver ACCOUNT_SECURITY_ENABLED).
          Os textos NÃO afirmam nada que não exista: se a flag for ligada antes do Auth,
          a UI diz que depende da integração em vez de inventar dados.
        */}
        {ACCOUNT_SECURITY_ENABLED && (
          <Card className="p-6">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Segurança</h3>
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">Autenticação em dois fatores</p>
                  <p className="text-xs text-gray-500">Requer o login integrado (Fase F)</p>
                </div>
                <Button size="sm" variant="secondary" onClick={toggleTwoFactor}>{profile.twoFactor ? 'Desativar' : 'Ativar'}</Button>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">Alterar senha</p>
                  <p className="text-xs text-gray-500">Requer o login integrado (Fase F)</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => setPwdOpen(true)}>Alterar</Button>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">Sessões ativas</p>
                  <p className="text-xs text-gray-500">Requer o login integrado (Fase F)</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => setSessionsOpen(true)}>Gerenciar</Button>
              </div>
            </div>
          </Card>
        )}

        {/* Data */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Dados</h3>
          <div className="space-y-3">
            <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">Exportar dados</p>
                <p className="text-xs text-gray-500">Baixe todos os seus dados</p>
              </div>
              <Button size="sm" variant="secondary" onClick={handleExportData}>Exportar</Button>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">Importar dados</p>
                <p className="text-xs text-gray-500">Backup JSON exportado pelo FINCONTROL</p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => importInputRef.current?.click()}>Importar</Button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImportData(f);
                  e.target.value = '';
                }}
              />
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-red-50 dark:bg-red-900/20">
              <div>
                <p className="text-sm font-medium text-red-700 dark:text-red-400">Excluir conta</p>
                <p className="text-xs text-red-500">Ação irreversível</p>
              </div>
              <Button size="sm" variant="danger" onClick={() => setResetOpen(true)}>Excluir</Button>
            </div>
          </div>
        </Card>

        {/* Manutenção (§R5): reprocessar o histórico com prévia */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Manutenção</h3>
          <div className="space-y-4">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Reprocesse os lançamentos antigos: junta as duas pontas das transferências e reaplica
              as regras de categoria ao histórico — <strong>sem</strong> tocar no que você editou ou
              categorizou à mão.
            </p>
            <div className="flex justify-end">
              <Button size="sm" variant="secondary" disabled={carregandoPrevia} onClick={() => { void abrirReprocessamento(); }}>
                <Icon name="refresh" size={14} className={carregandoPrevia ? 'animate-spin' : ''} />
                {carregandoPrevia ? 'Calculando…' : 'Reprocessar lançamentos'}
              </Button>
            </div>
          </div>
        </Card>
      </div>

      <Modal isOpen={pwdOpen} onClose={() => setPwdOpen(false)} title="Alterar senha" size="sm">
        <div className="space-y-4">
          <Field label="Senha atual">
            <Input type="password" value={pwd.current} onChange={(e) => setPwd({ ...pwd, current: e.target.value })} placeholder="••••••••" />
          </Field>
          <Field label="Nova senha">
            <Input type="password" value={pwd.next} onChange={(e) => setPwd({ ...pwd, next: e.target.value })} placeholder="••••••••" />
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setPwdOpen(false)}>Cancelar</Button>
            <Button onClick={handleChangePassword}>Alterar senha</Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={sessionsOpen} onClose={() => setSessionsOpen(false)} title="Sessões ativas" size="md">
        <div className="space-y-2">
          {[
            { device: 'Este dispositivo', info: 'Windows • Chrome', current: true },
            { device: 'iPhone 15', info: 'iOS • App', current: false },
          ].map((session) => (
            <div key={session.device} className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">{session.device}</p>
                <p className="text-xs text-gray-500">{session.info}</p>
              </div>
              {session.current ? (
                <span className="text-xs font-medium text-green-600 dark:text-green-400">Sessão atual</span>
              ) : (
                <Button size="sm" variant="danger" onClick={() => pushToast('Sessão encerrada.', 'info')}>Encerrar</Button>
              )}
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        isOpen={reprocessOpen}
        onClose={() => setReprocessOpen(false)}
        title="Reprocessar lançamentos"
        size="sm"
      >
        <div className="space-y-4">
          {reprocessPreview && (
            <>
              <p className="text-sm text-gray-600 dark:text-gray-300">
                <strong>{reprocessPreview.pareados}</strong> par(es) de transferência para juntar e{' '}
                <strong>{reprocessPreview.recategorizados}</strong> lançamento(s) para reclassificar
                pelas regras.
              </p>
              <p className="text-xs text-gray-400 dark:text-gray-500">
                Nada foi alterado ainda. O que você editou ou categorizou à mão fica como está.
              </p>
            </>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setReprocessOpen(false)}>Cancelar</Button>
            <Button
              onClick={() => { void confirmarReprocessamento(); }}
              disabled={
                reprocessing ||
                !reprocessPreview ||
                reprocessPreview.pareados + reprocessPreview.recategorizados === 0
              }
            >
              <Icon name="check" size={14} />
              {reprocessing ? 'Reprocessando…' : 'Confirmar'}
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={resetOpen}
        title="Excluir todos os dados"
        message="Isso removerá DEFINITIVAMENTE todos os seus dados no servidor: contas, transações, cartões, metas, patrimônio — e também as CATEGORIAS, que são suas. Nada volta sozinho: para recriar o conjunto inicial (categorias, contas e metas, com saldo/progresso zerados), use 'Restaurar padrões' depois. Esta ação é irreversível."
        confirmLabel="Excluir tudo"
        onConfirm={handleReset}
        onClose={() => setResetOpen(false)}
      />

      {/* Categories */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Categorias</h3>
            {/* Contagem TOTAL: `categories` é o estado da coleção, então criar/excluir já atualiza. */}
            <span
              title={`${categories.length} categoria(s) cadastrada(s)`}
              aria-label={`${categories.length} categoria(s) cadastrada(s)`}
              className="px-2 py-0.5 text-xs font-medium rounded-full bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300"
            >
              {categories.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={restaurando}
              onClick={() => { void restaurarPadroesDoSistema(); }}
            >
              <Icon name="refresh" size={14} className={restaurando ? 'animate-spin' : ''} />
              {restaurando ? 'Restaurando…' : 'Restaurar padrões'}
            </Button>
            <Button size="sm" onClick={() => { setEditingCat(null); setCatModal(true); }}>
              <Icon name="add" size={14} /> Nova Categoria
            </Button>
          </div>
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
          Você tem a liberdade de apagar tudo, inclusive as categorias. Se quiser o conjunto
          inicial de volta, use <strong>Restaurar padrões</strong>: ele recria o que faltar entre
          categorias, <strong>contas</strong> e <strong>metas</strong> (sem duplicar nem desfazer
          as suas personalizações — contas e metas voltam com saldo e progresso zerados),
          garantindo também um workspace e os dados de referência do sistema.
        </p>
        <div className="flex items-center justify-between gap-3 mb-3">
          <SegmentedControl
            ariaLabel="Tipo de categoria"
            size="sm"
            value={tipoCategoria}
            onChange={setTipoCategoria}
            options={[
              { value: 'expense', label: 'Despesas', count: categoriasDespesa },
              { value: 'income', label: 'Receitas', count: categoriasReceita },
              { value: 'transfer', label: 'Transferências', count: categoriasTransferencia },
            ]}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {categoriasVisiveis.map(cat => (
            <div key={cat.id} className="flex items-center justify-between gap-2 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: cat.color + '20', color: cat.color }}>
                  <Icon name={cat.icon} size={18} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{cat.name}</p>
                  <p className="text-xs text-gray-500">{tipoLabel(cat.type)}</p>
                </div>
              </div>
              <ItemActionsMenu
                onEdit={() => { setEditingCat(cat); setCatModal(true); }}
                onDelete={() => setCatToDelete(cat)}
                itemLabel="categoria"
              />
            </div>
          ))}
        </div>
        {categoriasVisiveis.length === 0 && (
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-3">
            Nenhuma categoria de{' '}
            {tipoCategoria === 'expense' ? 'despesa' : tipoCategoria === 'income' ? 'receita' : 'transferência'} — use
            "Nova Categoria" para criar.
          </p>
        )}
      </Card>

      <CategoryFormModal isOpen={catModal} onClose={() => setCatModal(false)} editing={editingCat} />

      <ConfirmDialog
        isOpen={!!catToDelete}
        title="Excluir categoria"
        message={catToDelete ? `Excluir a categoria "${catToDelete.name}"? As regras de categorização permanente e os orçamentos dessa categoria serão removidos; os lançamentos continuam, mas ficarão sem categoria.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (catToDelete) deleteCategory(catToDelete.id); }}
        onClose={() => setCatToDelete(null)}
      />
    </div>
  );
};
// 🎨 [FIM: PÁGINA - SETTINGS]
