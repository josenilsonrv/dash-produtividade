// 🧪 [INÍCIO: TESTE - CONTRATO PREVISAO DE META]
import { describe, expect, it } from 'vitest';

/**
 * CONTRATO da previsão da meta e do "semáforo" da barra.
 *
 * A MESMA regra vive em `src/lib/metas.ts` (tela) e `backend/app/domain/goals.py` (push). Se um
 * lado mudar limiar, cor ou texto sem o outro, a meta apareceria verde no card e "atrasada" no
 * push. Os testes leem os arquivos como TEXTO (`?raw`), o MESMO padrão de `contratoFatos.test.ts`.
 */
const FRONT = Object.values(
  import.meta.glob('../lib/metas.ts', { query: '?raw', import: 'default', eager: true }),
) as string[];
const BACK = Object.values(
  import.meta.glob('../../backend/app/domain/goals.py', { query: '?raw', import: 'default', eager: true }),
) as string[];
const SUMMARY = Object.values(
  import.meta.glob('../components/goals/GoalSummary.tsx', { query: '?raw', import: 'default', eager: true }),
) as string[];
const PANEL = Object.values(
  import.meta.glob('../components/goals/GoalExpandedPanel.tsx', { query: '?raw', import: 'default', eager: true }),
) as string[];
const PUSH = Object.values(
  import.meta.glob('../services/push.ts', { query: '?raw', import: 'default', eager: true }),
) as string[];
const SW = Object.values(
  import.meta.glob('../../public/sw.js', { query: '?raw', import: 'default', eager: true }),
) as string[];

const texto = (arquivos: string[]): string => arquivos[0] ?? '';

describe('contrato — limiares da previsão (front × backend)', () => {
  it('os dois lados declaram os MESMOS limiares', () => {
    for (const trecho of [
      'JANELA_MINIMA_DIAS = 30',
      'TOLERANCIA_DE_ATRASO_DIAS = 30',
      'COBERTURA_DE_ATENCAO = 0.7',
      'MINIMO_DE_DEPOSITOS = 2',
      'DIAS_NO_MES = 30',
    ]) {
      expect(texto(FRONT), `src/lib/metas.ts sem ${trecho}`).toContain(trecho);
      expect(texto(BACK), `backend/app/domain/goals.py sem ${trecho}`).toContain(trecho);
    }
  });

  it('o ROXO é exclusivo da conclusão antecipada nos dois lados', () => {
    expect(texto(FRONT)).toContain("'#7c3aed'");
    expect(texto(BACK)).toContain('"#7c3aed"');
  });
});

describe('contrato — a barra segue a situação, não a cor da meta', () => {
  it('o card usa corDaSituacao e não pinta a barra com goal.color', () => {
    const card = texto(SUMMARY);
    expect(card).toContain('corDaSituacao');
    expect(card).toContain('cor.barra');
    // O ícone continua com a cor da meta; a BARRA não pode voltar a usá-la.
    expect(card).not.toContain('backgroundColor: goal.color');
  });

  it('o painel mostra dias restantes, previsão e o modo "sem considerar contas"', () => {
    const painel = texto(PANEL);
    expect(painel).toContain('Dias restantes');
    expect(painel).toContain('Previsão de conclusão');
    expect(painel).toContain('Não considerar contas');
    expect(painel).toContain('sem_conta');
    // O padrão antigo debitava a PRIMEIRA conta quando a meta não tinha conta vinculada.
    expect(painel).not.toContain('accounts[0]?.id');
    // O payload só leva a conta quando o modo é "conta" e há conta escolhida.
    expect(painel).toContain("modoConta === 'conta' && accountId");
  });
});

describe('contrato — Web Push', () => {
  it('o service worker trata push e clique na notificação', () => {
    const sw = texto(SW);
    expect(sw).toContain("addEventListener('push'");
    expect(sw).toContain('showNotification');
    expect(sw).toContain("addEventListener('notificationclick'");
  });

  it('a inscrição usa a chave do servidor e o endpoint de dispositivos', () => {
    const servico = texto(PUSH);
    expect(servico).toContain('/push/key');
    expect(servico).toContain('/push/subscriptions');
    expect(servico).toContain('userVisibleOnly');
  });
});
// 🧪 [FIM: TESTE - CONTRATO PREVISAO DE META]
