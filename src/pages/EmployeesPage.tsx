// 🎨 [INÍCIO: PÁGINA - EMPLOYEES]
import { useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Field, Input, MoneyInput, Select } from '../components/ui/Field.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { Modal } from '../components/ui/Modal.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { Icon } from '../lib/icons.tsx';
import { getCurrentMonth, todayISO } from '../lib/format.ts';
import { CHAVE_FOLHA, categoriaDeSistema } from '../lib/systemCategories.ts';
import { contaPadrao } from '../services/settings.ts';
import type { Employee, EmployeeType } from '../types/index.ts';

const EMPLOYEE_TYPE_LABEL: Record<EmployeeType, string> = {
  clt: 'CLT',
  pj: 'PJ',
  mei: 'MEI',
  autonomo: 'Autônomo',
  intern: 'Estágio',
  other: 'Outro',
};

// 🎨 [INÍCIO: PÁGINA - EMPLOYEES - EMPLOYEE FORM]
interface EmployeeForm {
  name: string;
  role: string;
  salary: string;
  type: EmployeeType;
  costCenterId: string;
  startDate: string;
}

const emptyForm = (): EmployeeForm => ({
  name: '',
  role: '',
  salary: '0,00',
  type: 'clt',
  costCenterId: '',
  startDate: todayISO(),
});

/**
 * Colaboradores (§33) — controle financeiro GERENCIAL da equipe.
 * O painel da esquerda também serve como edição (sem modal).
 */
// 🎨 [FIM: PÁGINA - EMPLOYEES - EMPLOYEE FORM]
// 🎨 [INÍCIO: PÁGINA - EMPLOYEES - EMPLOYEES PAGE]
export const EmployeesPage: React.FC = () => {
  const {
    employees, costCenters, addEmployee, updateEmployee, deleteEmployee, formatCurrency, formatDate,
    accounts, categories, gerarFolhaDaCompetencia, pushToast,
  } = useApp();
  const [form, setForm] = useState<EmployeeForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Employee | null>(null);
  const [toDelete, setToDelete] = useState<Employee | null>(null);
  // 🎨 [INÍCIO: PÁGINA - EMPLOYEES - JANELA DO CELULAR]
  /*
   * Controla a janela do celular (`mobileEntryLabel`). Sem isto o layout usa o estado INTERNO e a
   * janela continuava aberta depois de salvar — o usuário cadastrava e ficava preso na modal.
   */
  const [entradaAberta, setEntradaAberta] = useState(false);
  // 🎨 [FIM: PÁGINA - EMPLOYEES - JANELA DO CELULAR]
  // Folha do mês (§55/R3): competência, vencimento, conta/categoria e a prévia por colaborador.
  const [folhaOpen, setFolhaOpen] = useState(false);
  const [competencia, setCompetencia] = useState(() => getCurrentMonth());
  const [vencimento, setVencimento] = useState(() => todayISO());
  const [folhaAccountId, setFolhaAccountId] = useState('');
  const [folhaCategoryId, setFolhaCategoryId] = useState('');

  const active = employees.filter((e) => e.active);
  const monthlyPayroll = active.reduce((s, e) => s + e.salary, 0);
  const averageSalary = active.length > 0 ? monthlyPayroll / active.length : 0;

  /** Abre o diálogo com a conta padrão e a categoria de sistema já pré-selecionadas. */
  const abrirFolha = () => {
    setFolhaAccountId(contaPadrao(accounts));
    setFolhaCategoryId(categoriaDeSistema(categories, CHAVE_FOLHA)?.id ?? '');
    setCompetencia(getCurrentMonth());
    setVencimento(todayISO());
    setFolhaOpen(true);
  };

  // PRÉVIA: calcula o que aconteceria sem gravar nada (nem cria a categoria de sistema).
  const previa = folhaOpen
    ? gerarFolhaDaCompetencia({
        competencia,
        vencimento,
        accountId: folhaAccountId || undefined,
        categoryId: folhaCategoryId || undefined,
        preview: true,
      })
    : null;

  const confirmarFolha = () => {
    const resultado = gerarFolhaDaCompetencia({
      competencia,
      vencimento,
      accountId: folhaAccountId || undefined,
      categoryId: folhaCategoryId || undefined,
    });
    if (resultado.semConta) {
      pushToast('Crie uma conta ou defina a conta padrão antes de gerar a folha.', 'error');
      return;
    }
    pushToast(
      resultado.quantidade > 0
        ? `Folha gerada: ${resultado.quantidade} lançamento(s).`
        : 'Nada novo para lançar nesta competência.',
      resultado.quantidade > 0 ? 'success' : 'info',
    );
    setFolhaOpen(false);
  };

  const costCenterName = (id?: string) => costCenters.find((c) => c.id === id)?.name ?? '—';

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Informe o nome.';
    if (!form.role.trim()) next.role = 'Informe o cargo.';
    const salary = Number(form.salary.replace(',', '.'));
    if (!salary || salary <= 0) next.salary = 'Informe uma remuneração maior que zero.';
    if (!form.startDate) next.startDate = 'Informe a data de entrada.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const payload = {
      name: form.name.trim(),
      role: form.role.trim(),
      salary,
      type: form.type,
      costCenterId: form.costCenterId || undefined,
      startDate: form.startDate,
      active: true,
    };

    if (editing) updateEmployee({ ...editing, ...payload });
    else addEmployee(payload);

    setEditing(null);
    setForm(emptyForm());
    setErrors({});
    // 🎨 [INÍCIO: PÁGINA - EMPLOYEES - FECHAMENTO DA JANELA]
    setEntradaAberta(false);
    // 🎨 [FIM: PÁGINA - EMPLOYEES - FECHAMENTO DA JANELA]
  };

  const startEdit = (employee: Employee) => {
    setEditing(employee);
    setForm({
      name: employee.name,
      role: employee.role,
      salary: String(employee.salary),
      type: employee.type,
      costCenterId: employee.costCenterId ?? '',
      startDate: employee.startDate,
    });
    setErrors({});
  };

  return (
    <OperationalPageLayout
      title="Colaboradores"
      description={`${employees.length} cadastrados • ${active.length} ativos`}
      actions={
        <Button size="sm" variant="secondary" disabled={active.length === 0} onClick={abrirFolha}>
          <Icon name="dollar" size={14} /> Gerar folha do mês
        </Button>
      }
      mobileEntryLabel={editing ? 'Editar colaborador' : 'Novo colaborador'}
      mobileEntryOpen={editing ? true : entradaAberta}
      onMobileEntryOpenChange={(aberto) => {
        setEntradaAberta(aberto);
        if (!aberto) { setEditing(null); setForm(emptyForm()); setErrors({}); }
      }}
      aside={
        <QuickEntryPanel
          title={editing ? 'Editar Colaborador' : 'Novo Colaborador'}
          onSubmit={handleSubmit}
          submitLabel={editing ? 'Salvar alterações' : 'Adicionar'}
          footer={
            editing ? (
              <button
                type="button"
                onClick={() => { setEditing(null); setForm(emptyForm()); setErrors({}); }}
                className="text-sm font-medium text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"
              >
                Cancelar edição
              </button>
            ) : (
              <p className="text-xs text-gray-400 dark:text-gray-500">Controle gerencial — não é folha contábil.</p>
            )
          }
        >
          <Field label="Nome" error={errors.name}>
            <Input value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} placeholder="Ex: Maria Souza" invalid={!!errors.name} />
          </Field>
          <Field label="Cargo" error={errors.role}>
            <Input value={form.role} onChange={(e) => setForm((p) => ({ ...p, role: e.target.value }))} placeholder="Ex: Analista financeiro" invalid={!!errors.role} />
          </Field>
          <Field label="Remuneração (R$)" error={errors.salary}>
            <MoneyInput value={form.salary} onChange={(valor) => setForm((p) => ({ ...p, salary: valor }))} invalid={!!errors.salary} />
          </Field>
          <Field label="Tipo">
            <Select value={form.type} onChange={(e) => setForm((p) => ({ ...p, type: e.target.value as EmployeeType }))}>
              {(Object.keys(EMPLOYEE_TYPE_LABEL) as EmployeeType[]).map((t) => (
                <option key={t} value={t}>{EMPLOYEE_TYPE_LABEL[t]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Centro de custo">
            <Select value={form.costCenterId} onChange={(e) => setForm((p) => ({ ...p, costCenterId: e.target.value }))}>
              <option value="">Nenhum</option>
              {costCenters.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Entrada" error={errors.startDate}>
            <Input type="date" value={form.startDate} onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))} invalid={!!errors.startDate} />
          </Field>
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Colaboradores', value: String(employees.length) },
              { label: 'Ativos', value: String(active.length), tone: 'positive' },
              { label: 'Folha mensal', value: formatCurrency(monthlyPayroll), tone: 'negative' },
              { label: 'Média salarial', value: formatCurrency(averageSalary) },
            ]}
          />
        }
      >
        {employees.length === 0 ? (
          <EmptyState
            icon="users"
            title="Nenhum colaborador cadastrado"
            description="Cadastre a equipe para acompanhar o custo mensal."
          />
        ) : (
          <div className="space-y-3">
            {employees.map((employee) => (
              <div key={employee.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-sm font-bold text-indigo-600 flex-shrink-0">
                    {employee.name.charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 dark:text-white truncate">
                      {employee.name}
                      {!employee.active && <span className="text-xs text-gray-400"> (inativo)</span>}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                      {employee.role} • {EMPLOYEE_TYPE_LABEL[employee.type]} • {costCenterName(employee.costCenterId)}
                    </p>
                    <p className="text-xs text-gray-400 dark:text-gray-500">Desde {formatDate(employee.startDate)}</p>
                  </div>
                </div>

                <div className="text-right flex-shrink-0">
                  <p className="font-semibold text-gray-900 dark:text-white whitespace-nowrap">{formatCurrency(employee.salary)}</p>
                  <p className="text-xs text-gray-500">por mês</p>
                </div>

                <div className="flex items-center gap-1 ml-2 flex-shrink-0">
                  <button
                    onClick={() => updateEmployee({ ...employee, active: !employee.active })}
                    title={employee.active ? 'Desativar' : 'Ativar'}
                    aria-label={employee.active ? 'Desativar colaborador' : 'Ativar colaborador'}
                    className="p-1.5 rounded-lg text-gray-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors"
                  >
                    <Icon name={employee.active ? 'circleAlert' : 'check'} size={16} />
                  </button>
                  <ItemActionsMenu
                    onEdit={() => startEdit(employee)}
                    onDelete={() => setToDelete(employee)}
                    itemLabel="colaborador"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </DataListPanel>

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir colaborador"
        message={toDelete ? `Excluir "${toDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => {
          if (toDelete) deleteEmployee(toDelete.id);
          if (editing && toDelete && editing.id === toDelete.id) { setEditing(null); setForm(emptyForm()); }
        }}
        onClose={() => setToDelete(null)}
      />

      <Modal isOpen={folhaOpen} onClose={() => setFolhaOpen(false)} title="Gerar folha do mês">
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Competência">
              <Input type="month" value={competencia} onChange={(e) => setCompetencia(e.target.value)} />
            </Field>
            <Field label="Vencimento">
              <Input type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} />
            </Field>
            <Field label="Conta">
              <Select value={folhaAccountId} onChange={(e) => setFolhaAccountId(e.target.value)}>
                <option value="">Selecione</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>{account.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Categoria">
              <Select value={folhaCategoryId} onChange={(e) => setFolhaCategoryId(e.target.value)}>
                <option value="">Folha de pagamento (usar/criar)</option>
                {categories
                  .filter((c) => c.type === 'expense' || c.type === 'both')
                  .map((categoria) => (
                    <option key={categoria.id} value={categoria.id}>{categoria.name}</option>
                  ))}
              </Select>
            </Field>
          </div>

          {previa && previa.itens.length > 0 ? (
            <div className="space-y-2">
              <p className="text-sm text-gray-600 dark:text-gray-300">
                {previa.quantidade} lançamento(s) • total <strong>{formatCurrency(previa.total)}</strong>
              </p>
              <div className="max-h-56 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-700/50">
                {previa.itens.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                    <span className="text-gray-700 dark:text-gray-300 truncate">{item.description}</span>
                    <span className="text-gray-900 dark:text-white font-medium whitespace-nowrap">
                      {formatCurrency(item.amount)}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-xs text-gray-400 dark:text-gray-500">
                Cada lançamento abre a conta nas observações: salário + encargos = total.
              </p>
            </div>
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Nada novo para lançar nesta competência.
            </p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setFolhaOpen(false)}>Cancelar</Button>
            <Button onClick={confirmarFolha} disabled={!previa || previa.itens.length === 0}>
              <Icon name="check" size={14} /> Gerar folha
            </Button>
          </div>
        </div>
      </Modal>
    </OperationalPageLayout>
  );
};
// 🎨 [FIM: PÁGINA - EMPLOYEES - EMPLOYEES PAGE]

// 🎨 [FIM: PÁGINA - EMPLOYEES]
