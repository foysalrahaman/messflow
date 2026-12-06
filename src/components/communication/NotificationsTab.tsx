import { useCallback, useEffect, useState } from 'react';
import { Bell, BellRing, CheckCheck, RefreshCw, Utensils, Receipt } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, EmptyState } from '@/components/ui/Primitives';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { syncAutomatedNotificationsForMember } from '@/lib/notifications';
import {
  getVapidPublicKey,
  isWebPushSupported,
  subscribeBrowserPush,
  unsubscribeBrowserPush,
} from '@/lib/push';
import type {
  InAppNotification,
  Member,
  MessSettings,
  NotificationPreference,
} from '@/types/domain';

export function NotificationsTab({
  monthId,
  members,
  settings,
  onUnreadChange,
}: {
  monthId: string;
  members: Member[];
  settings: MessSettings;
  onUnreadChange?: () => void;
}) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();

  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [prefs, setPrefs] = useState<NotificationPreference | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!currentMember) return;
    try {
      const [list, pref] = await Promise.all([
        repository.listInAppNotifications(currentMember.id, 60),
        repository.getNotificationPreferences(currentMember.id),
      ]);
      setNotifications(list);
      setPrefs(pref);
    } finally {
      setLoading(false);
    }
  }, [repository, currentMember]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSyncNow = async () => {
    if (!currentMember) return;
    setSyncing(true);
    try {
      await syncAutomatedNotificationsForMember({
        repository,
        memberId: currentMember.id,
        monthId,
        members,
        settings,
      });
      await loadData();
      onUnreadChange?.();
    } finally {
      setSyncing(false);
    }
  };

  const handleMarkAllRead = async () => {
    if (!currentMember) return;
    await repository.markNotificationsRead(currentMember.id);
    await loadData();
    onUnreadChange?.();
  };

  const handleMarkOneRead = async (id: string) => {
    if (!currentMember) return;
    await repository.markNotificationsRead(currentMember.id, [id]);
    await loadData();
    onUnreadChange?.();
  };

  const togglePref = async (
    key: keyof Omit<NotificationPreference, 'member_id' | 'updated_at'>,
  ) => {
    if (!currentMember || !prefs) return;
    const updated = await repository.saveNotificationPreferences(currentMember.id, {
      [key]: !prefs[key],
    });
    setPrefs(updated);
  };

  const handleTogglePush = async () => {
    if (!currentMember || !prefs) return;
    setPushMessage(null);
    if (prefs.push_enabled) {
      await unsubscribeBrowserPush(repository, currentMember.id);
      setPrefs({ ...prefs, push_enabled: false });
      setPushMessage(t('Browser push notifications disabled.', 'ব্রাউজার পুশ নোটিফিকেশন বন্ধ করা হয়েছে।'));
    } else {
      const res = await subscribeBrowserPush(repository, currentMember.id);
      if (res.ok) {
        setPrefs({ ...prefs, push_enabled: true });
        setPushMessage(t('Browser push notifications enabled!', 'ব্রাউজার পুশ নোটিফিকেশন চালু হয়েছে!'));
      } else {
        setPushMessage(res.reason ?? 'Could not enable push');
      }
    }
  };

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t('Automated Alerts & Preferences', 'স্বয়ংক্রিয় নোটিফিকেশন ও সেটিংস')}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t(
              'Bill due reminders (2d/1d/due/overdue) and daily meal summaries (Asia/Dhaka).',
              'বিল পরিশোধের রিমাইন্ডার এবং দৈনিক মিল সামারি (Asia/Dhaka সময় অনুযায়ী)।',
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => void handleSyncNow()} loading={syncing}>
            <RefreshCw className="h-3.5 w-3.5" />
            {t('Check Reminders', 'রিমাইন্ডার চেক')}
          </Button>
          {unreadCount > 0 && (
            <Button size="sm" onClick={() => void handleMarkAllRead()}>
              <CheckCheck className="h-3.5 w-3.5" />
              {t('Mark All Read', 'সব পড়া হয়েছে')}
            </Button>
          )}
        </div>
      </div>

      {/* Preferences Card */}
      {prefs && (
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
              <BellRing className="h-4 w-4 text-primary-600" />
              {t('Notification Preferences', 'নোটিফিকেশন পছন্দসমূহ')}
            </span>
            {isWebPushSupported() && getVapidPublicKey() && (
              <Button size="sm" variant={prefs.push_enabled ? 'secondary' : 'primary'} onClick={() => void handleTogglePush()}>
                {prefs.push_enabled
                  ? t('Disable Browser Push', 'পুশ বন্ধ করুন')
                  : t('Enable Browser Push', 'পুশ চালু করুন')}
              </Button>
            )}
          </div>
          {pushMessage && (
            <p className="text-xs text-primary-700 dark:text-primary-300">{pushMessage}</p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.bill_reminders_enabled}
                onChange={() => void togglePref('bill_reminders_enabled')}
              />
              {t('Bill due reminders', 'বিল পরিশোধ রিমাইন্ডার')}
            </label>
            <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.daily_meal_summary_enabled}
                onChange={() => void togglePref('daily_meal_summary_enabled')}
              />
              {t('Daily meal summary', 'দৈনিক মিল সামারি')}
            </label>
            <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.announcements_enabled}
                onChange={() => void togglePref('announcements_enabled')}
              />
              {t('Announcements & polls', 'ঘোষণা ও পোল')}
            </label>
          </div>
        </Card>
      )}

      {/* Notifications list */}
      {loading ? (
        <p className="text-sm text-slate-500 py-6 text-center">
          {t('Loading notifications...', 'নোটিফিকেশন লোড হচ্ছে...')}
        </p>
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-7 w-7 text-slate-400" />}
          title={t('All caught up!', 'সব নোটিফিকেশন দেখা শেষ!')}
          description={t(
            'Automated bill reminders and daily meal summaries will appear here.',
            'স্বয়ংক্রিয় বিল রিমাইন্ডার এবং দৈনিক মিল সামারি এখানে দেখা যাবে।',
          )}
        />
      ) : (
        <div className="space-y-2">
          {notifications.map((n) => (
            <Card
              key={n.id}
              className={!n.is_read ? 'border-primary-300 dark:border-primary-700 bg-primary-50/20 dark:bg-primary-950/15' : ''}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="mt-0.5 rounded-lg p-2 bg-slate-100 dark:bg-slate-800 text-primary-600 dark:text-primary-400 shrink-0">
                    {n.type === 'bill_reminder' ? (
                      <Receipt className="h-4 w-4" />
                    ) : n.type === 'daily_meal_summary' ? (
                      <Utensils className="h-4 w-4" />
                    ) : (
                      <Bell className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {n.title}
                      </span>
                      {!n.is_read && <Badge tone="indigo">{t('New', 'নতুন')}</Badge>}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{n.body}</p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {new Date(n.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {n.link && (
                    <Link
                      to={n.link}
                      onClick={() => void handleMarkOneRead(n.id)}
                      className="text-xs font-medium text-primary-600 dark:text-primary-400 hover:underline"
                    >
                      {t('Open', 'খুলুন')}
                    </Link>
                  )}
                  {!n.is_read && (
                    <button
                      type="button"
                      onClick={() => void handleMarkOneRead(n.id)}
                      className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      {t('Read', 'পড়া')}
                    </button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
