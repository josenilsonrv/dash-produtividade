// ⚙️ [INÍCIO: LIB - RETRY]
import { describe, expect, it } from 'vitest';
import { ESPERAS_DE_RETENTATIVA, pareceColdStart, valeTentarDeNovo } from './retry.ts';

// 🧪 [INÍCIO: TESTE - VALE TENTAR DE NOVO]
describe('valeTentarDeNovo', () => {
  it('tenta de novo quando o servidor está dormindo (fetch rejeitou)', () => {
    expect(valeTentarDeNovo(new TypeError('Failed to fetch'))).toBe(true);
    expect(valeTentarDeNovo(undefined)).toBe(true);
    expect(valeTentarDeNovo(null)).toBe(true);
  });

  it('tenta de novo em erro do servidor e em sobrecarga', () => {
    expect(valeTentarDeNovo({ status: 500 })).toBe(true);
    expect(valeTentarDeNovo({ status: 502 })).toBe(true);
    expect(valeTentarDeNovo({ status: 504 })).toBe(true);
    expect(valeTentarDeNovo({ status: 408 })).toBe(true);
    expect(valeTentarDeNovo({ status: 429 })).toBe(true);
  });

  it('NÃO tenta de novo quando insistir não muda nada', () => {
    expect(valeTentarDeNovo({ status: 400 })).toBe(false);
    expect(valeTentarDeNovo({ status: 401 })).toBe(false);
    expect(valeTentarDeNovo({ status: 403 })).toBe(false);
    expect(valeTentarDeNovo({ status: 404 })).toBe(false);
    expect(valeTentarDeNovo({ status: 422 })).toBe(false);
  });

  it('cobre um cold start do plano gratuito (~50 s de espera total)', () => {
    expect(ESPERAS_DE_RETENTATIVA.length).toBeGreaterThanOrEqual(3);

    const total = ESPERAS_DE_RETENTATIVA.reduce((soma, espera) => soma + espera, 0);
    expect(total).toBeGreaterThanOrEqual(45000);

    for (let indice = 1; indice < ESPERAS_DE_RETENTATIVA.length; indice += 1) {
      expect(ESPERAS_DE_RETENTATIVA[indice]).toBeGreaterThan(ESPERAS_DE_RETENTATIVA[indice - 1]);
    }
  });
});
// 🧪 [FIM: TESTE - VALE TENTAR DE NOVO]

// 🧪 [INÍCIO: TESTE - PARECE COLD START]
describe('pareceColdStart', () => {
  it('rede e cold start entram como "acordando o servidor"', () => {
    expect(pareceColdStart(new TypeError('Failed to fetch'))).toBe(true);
    expect(pareceColdStart({ status: 408 })).toBe(true);
    expect(pareceColdStart({ status: 429 })).toBe(true);
    expect(pareceColdStart({ status: 502 })).toBe(true);
    expect(pareceColdStart({ status: 503 })).toBe(true);
    expect(pareceColdStart({ status: 504 })).toBe(true);
  });

  it('erro de aplicação NÃO é "acordando" — mas ainda é repetido', () => {
    // O 500 continua sendo repetido (decisão do projeto, em `valeTentarDeNovo`)...
    expect(valeTentarDeNovo({ status: 500 })).toBe(true);
    // ...e mesmo assim a UI não pode anunciá-lo como "só uma espera": foi assim que um erro
    // de schema passou por lentidão e, depois, por "sem conexão".
    expect(pareceColdStart({ status: 500 })).toBe(false);
    expect(pareceColdStart({ status: 401 })).toBe(false);
    expect(pareceColdStart({ status: 403 })).toBe(false);
  });
});
// 🧪 [FIM: TESTE - PARECE COLD START]
// ⚙️ [FIM: LIB - RETRY]
