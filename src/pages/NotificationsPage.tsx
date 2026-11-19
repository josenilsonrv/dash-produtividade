// 🎨 [INÍCIO: PÁGINA - NOTIFICATIONS]
import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { Icon } from '../lib/icons.tsx';
import { formatDate } from '../lib/format.ts';
import { ativarPush, desativarPush, estadoDoPush } from '../services/push.ts';
import type { EstadoDoPush } from '../services/push.ts';

// 🎨 [INÍCIO: PÁGINA - NOTIFICATIONS - LEMBRETES PUSH]
/** O que a tela explica em cada situação do Web Push. */
const TEXTO_DO_ESTADO: Record<EstadoDoPush, string> = {
  indisponivel:
    'Este navegador não oferece notificações push (precisa de HTTPS e de um navegador compatível).',
  bloqueado:
    'As notificações estão bloqueadas neste site — libere a permissão nas configurações do navegador.',
  ativo:
    'Ativo: os lembretes de atenção, atraso e conclusão das metas chegam mesmo com o app fechado.',
  inativo:
    'Ative para receber no dispositivo os lembretes das metas. No iPhone, instale o app na Tela de Início (iOS 16.4+).',
};
// 🎨 [FIM: PÁGINA - NOTIFICATIONS - LEMBRETES PUSH]

/** Central de notificações: lista, destaque das não lidas e ação de marcar como lida. */
export const NotificationsPage: React.FC = () => {
  const { notifications, markNotificationRead, markAllNotificationsRead } = useApp();
  // 🎨 [INÍCIO: PÁGINA - NOTIFICATIONS - ESTADO DO PUSH]
  const [estadoPush, setEstadoPush] = useState<EstadoDoPush>('indisponivel');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    let montado = true;
    void estadoDoPush()
      .then((estado) => {
        if (montado) setEstadoPush(estado);
      })
      .catch(() => {
        if (montado) setEstadoPush('indisponivel');
      });
    return () => {
      montado = false;
    };
  }, []);

  const alternarPush = async () => {
    setOcupado(true);
    setAviso('');
    try {
      setEstadoPush(estadoPush === 'ativo' ? await desativarPush() : await ativarPush());
    } catch (erro) {
      setAviso(
        erro instanceof Error ? erro.message : 'Não foi possível configurar as notificações.',
      );
    } finally {
      setOcupado(false);
    }
  };
  // 🎨 [FIM: PÁGINA - NOTIFICATIONS - ESTADO DO PUSH]

  const markAllRead = () => markAllNotificationsRead();

  const markRead = (id: string) => markNotificationRead(id);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Notificações</h1>
          <p className="text-gray-500 dark:text-gray-400">{notifications.filter(n => !n.read).length} não lidas</p>
        </div>
        <Button variant="secondary" onClick={markAllRead}>Marcar todas como lidas</Button>
      </div>

      {/* 🎨 [INÍCIO: PÁGINA - NOTIFICATIONS - CARD DO PUSH] */}
      <Card className="p-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center flex-shrink-0">
              <Icon name="bell" size={18} />
            </div>
            <div className="min-w-0">
              <p className="font-medium text-gray-900 dark:text-white">Lembretes das metas</p>
              <p className="text-sm text-gray-600 dark:text-gray-300">{TEXTO_DO_ESTADO[estadoPush]}</p>
              {aviso && <p className="text-xs text-red-600 dark:text-red-400 mt-1">{aviso}</p>}
            </div>
          </div>
          <Button
            variant="secondary"
            onClick={() => void alternarPush()}
            disabled={ocupado || estadoPush === 'indisponivel' || estadoPush === 'bloqueado'}
          >
            {estadoPush === 'ativo' ? 'Desativar' : 'Ativar notificações'}
          </Button>
        </div>
      </Card>
      {/* 🎨 [FIM: PÁGINA - NOTIFICATIONS - CARD DO PUSH] */}

      <div className="space-y-3">
        {notifications.map(n => (
          <Card
            key={n.id}
            className={`p-4 cursor-pointer transition-all ${!n.read ? 'border-l-4 border-l-indigo-500' : 'opacity-70'}`}
            onClick={() => markRead(n.id)}
          >
            <div className="flex items-start gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg ${
                n.type === 'warning' ? 'bg-yellow-100 dark:bg-yellow-900/30' :
                n.type === 'alert' ? 'bg-red-100 dark:bg-red-900/30' :
                n.type === 'success' ? 'bg-green-100 dark:bg-green-900/30' :
                'bg-blue-100 dark:bg-blue-900/30'
              }`}>
                <Icon name={n.type === 'warning' ? 'alert' : n.type === 'alert' ? 'bell' : n.type === 'success' ? 'check' : 'info'} size={18} />
              </div>
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <p className="font-medium text-gray-900 dark:text-white">{n.title}</p>
                  <span className="text-xs text-gray-400">{formatDate(n.date)}</span>
                </div>
                <p className="text-sm text-gray-600 dark:text-gray-300 mt-0.5">{n.message}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};
// 🎨 [FIM: PÁGINA - NOTIFICATIONS]
