import { db } from './db.ts';
import { generateId } from '../lib/id.ts';
import { getCurrentMonth, todayISO } from '../lib/format.ts';
import type {
  Account, Institution, OpenFinanceConnection, OpenFinanceScope, Transaction,
} from '../types/index.ts';

/**
 * Camada de Open Finance.
 *
 * As CONEXÕES são persistidas no recurso `openFinanceConnections` da API (coleção
 * `db.openFinanceConnections`). Antes existia uma segunda cópia em `localStorage`, o que
 * criava duas fontes de verdade para o mesmo dado.
 *
 * A coleta de dados em si continua SIMULADA (sandbox): `mockAccount`/`mockTransactions`
 * geram valores de exemplo. A integração real (Pluggy) está no roadmap.
 */
export function listInstitutions(): Institution[] {
  return db.institutions.all();
}

export function listConnections(): OpenFinanceConnection[] {
  return db.openFinanceConnections.all();
}

export function createConsent(institutionId: string): { consentId: string; expiresAt: string } {
  const expires = new Date();
  expires.setFullYear(expires.getFullYear() + 1);
  return {
    consentId: `consent_${institutionId}_${generateId()}`,
    expiresAt: expires.toISOString().split('T')[0],
  };
}

export function buildConnection(
  institution: Institution,
  scopes: OpenFinanceScope[],
  consentId: string,
  expiresAt: string,
): OpenFinanceConnection {
  return {
    id: generateId(),
    institutionId: institution.id,
    institutionName: institution.name,
    status: 'connected',
    scopes,
    consentId,
    consentExpiresAt: expiresAt,
    lastSyncAt: todayISO(),
    accountIds: [],
  };
}

export function saveConnection(connection: OpenFinanceConnection): OpenFinanceConnection[] {
  if (db.openFinanceConnections.find(connection.id)) {
    db.openFinanceConnections.update(connection.id, connection);
  } else {
    db.openFinanceConnections.create(connection);
  }
  return listConnections();
}

export function patchConnection(id: string, changes: Partial<OpenFinanceConnection>): OpenFinanceConnection[] {
  db.openFinanceConnections.update(id, changes);
  return listConnections();
}

export function removeConnection(id: string): OpenFinanceConnection[] {
  db.openFinanceConnections.remove(id);
  return listConnections();
}

/** Conta de exemplo retornada pela "instituição" conectada. */
export function mockAccount(institution: Institution): Omit<Account, 'id'> {
  return {
    name: `Conta ${institution.name}`,
    institution: institution.name,
    type: 'checking',
    balance: 0,
    color: institution.color,
    icon: 'wallet',
    currency: 'BRL',
  };
}

/** Lançamentos de exemplo (mês atual) da instituição conectada. */
export function mockTransactions(accountId: string): Omit<Transaction, 'id'>[] {
  const month = getCurrentMonth();
  const base = {
    categoryId: '',
    accountId,
    status: 'paid' as const,
    tags: [] as string[],
    isFixed: false,
  };
  return [
    { ...base, type: 'income', description: 'Salário', amount: 8500, date: `${month}-05`, categoryId: 'cat8', isFixed: true },
    { ...base, type: 'expense', description: 'Supermercado', amount: 412.9, date: `${month}-07`, categoryId: 'cat2' },
    { ...base, type: 'expense', description: 'Uber', amount: 28.5, date: `${month}-09`, categoryId: 'cat3' },
    { ...base, type: 'expense', description: 'Assinatura streaming', amount: 55.9, date: `${month}-10`, categoryId: 'cat7', isFixed: true },
    { ...base, type: 'expense', description: 'Energia elétrica', amount: 178.32, date: `${month}-12`, categoryId: 'cat1' },
  ];
}

/** Simula o tempo de handshake/autorização com a instituição. */
export const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
