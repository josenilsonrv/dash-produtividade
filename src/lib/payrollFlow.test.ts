// ⚙️ [INÍCIO: LIB - PAYROLLFLOW]
import { describe, expect, it } from 'vitest';
import {
  chaveDaFolha,
  detalheDoCusto,
  encargoDoPerfil,
  lancamentoDaFolha,
} from './payrollFlow.ts';
import type { ColaboradorDaFolha, ContextoDaFolha, PerfilDaFolha } from './payrollFlow.ts';

/** Perfil com 28% de encargo sobre a folha. */
const PERFIL: PerfilDaFolha = { payrollBurden: 0.28 };

const colaborador = (campos: Partial<ColaboradorDaFolha> = {}): ColaboradorDaFolha => ({
  id: 'emp1',
  name: 'Maria',
  salary: 2000,
  type: 'clt',
  active: true,
  costCenterId: 'cc1',
  ...campos,
});

const CONTEXTO: ContextoDaFolha = {
  competencia: '2026-09',
  vencimento: '2026-09-05',
  workspaceId: 'w1',
  accountId: 'acc1',
  categoryId: 'catFolha',
};

const lancar = (c: ColaboradorDaFolha = colaborador(), perfil: PerfilDaFolha | null = PERFIL) =>
  lancamentoDaFolha(c, perfil, CONTEXTO);

describe('folha no modo local (§55/R3)', () => {
  it('salário mais encargo do perfil', () => {
    // 2000 + 28% = 2560 de custo.
    expect(detalheDoCusto(colaborador(), PERFIL)).toEqual({
      salario: 2000,
      encargo: 560,
      total: 2560,
    });

    const lancamento = lancar();
    expect(lancamento?.type).toBe('expense');
    expect(lancamento?.amount).toBe(2560);
    expect(lancamento?.source).toBe('payroll');
    expect(lancamento?.date).toBe('2026-09-05');
  });

  it('a conta aberta fica nas observações', () => {
    const lancamento = lancar();

    expect(lancamento?.notes).toContain('2000.00');
    expect(lancamento?.notes).toContain('560.00');
    expect(lancamento?.notes).toContain('2560.00');
  });

  it('vínculo sem encargo patronal não leva alíquota (MEI, autônomo, PJ, estágio)', () => {
    for (const vinculo of ['mei', 'autonomo', 'pj', 'prolabore', 'intern', 'estagio']) {
      const c = colaborador({ type: vinculo, salary: 3000 });

      expect(encargoDoPerfil(PERFIL, c)).toBe(0);
      expect(detalheDoCusto(c, PERFIL)).toEqual({ salario: 3000, encargo: 0, total: 3000 });
      expect(lancar(c)?.amount).toBe(3000);
    }
  });

  it('perfil sem encargo configurado não inventa alíquota', () => {
    expect(detalheDoCusto(colaborador(), { payrollBurden: 0 })).toEqual({
      salario: 2000,
      encargo: 0,
      total: 2000,
    });
    expect(lancar(colaborador(), null)?.amount).toBe(2000);
  });

  it('colaborador inativo não entra na folha', () => {
    expect(lancar(colaborador({ active: false }))).toBeNull();
  });

  it('idempotência por competência e colaborador', () => {
    expect(chaveDaFolha('2026-09', 'emp1')).toBe('folha:2026-09:emp1');
    expect(lancar()?.id).toBe('folha:2026-09:emp1');
    expect(lancar()?.externalId).toBe('folha:2026-09:emp1');
  });

  it('sem competência, vencimento, conta ou categoria não inventa lançamento', () => {
    const base = lancar();
    expect(base).not.toBeNull();

    expect(lancamentoDaFolha(colaborador(), PERFIL, { ...CONTEXTO, competencia: '' })).toBeNull();
    expect(lancamentoDaFolha(colaborador(), PERFIL, { ...CONTEXTO, vencimento: '' })).toBeNull();
    expect(lancamentoDaFolha(colaborador(), PERFIL, { ...CONTEXTO, accountId: '' })).toBeNull();
    expect(lancamentoDaFolha(colaborador(), PERFIL, { ...CONTEXTO, categoryId: '' })).toBeNull();
  });

  it('sem salário não há o que lançar', () => {
    expect(lancar(colaborador({ salary: 0 }))).toBeNull();
  });
});
// ⚙️ [FIM: LIB - PAYROLLFLOW]
