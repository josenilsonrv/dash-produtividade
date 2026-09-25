// 🎨 [INÍCIO: PÁGINA - NOTIFICATIONS]
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { Icon } from '../lib/icons.tsx';
import { formatDate } from '../lib/format.ts';

/** Central de notificações: lista, destaque das não lidas e ação de marcar como lida. */
export const NotificationsPage: React.FC = () => {
  const { notifications, markNotificationRead, markAllNotificationsRead } = useApp();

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
