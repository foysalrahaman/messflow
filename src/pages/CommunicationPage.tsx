import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnnouncementsTab } from '@/components/communication/AnnouncementsTab';
import { GroupMessenger } from '@/components/communication/GroupMessenger';
import { NotificationsTab } from '@/components/communication/NotificationsTab';
import { PollsTab } from '@/components/communication/PollsTab';
import { PageHeader, Tabs } from '@/components/ui/Primitives';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { syncAutomatedNotificationsForMember } from '@/lib/notifications';
import type { Member, MessSettings } from '@/types/domain';

type CommTab = 'messages' | 'announcements' | 'polls' | 'notifications';

export function CommunicationPage({
  monthId,
  members,
  settings,
}: {
  monthId: string;
  members: Member[];
  settings: MessSettings;
}) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = (searchParams.get('tab') as CommTab) || 'messages';
  const [activeTab, setActiveTab] = useState<CommTab>(
    ['messages', 'announcements', 'polls', 'notifications'].includes(initialTab)
      ? initialTab
      : 'messages',
  );

  const [unreadChat, setUnreadChat] = useState(0);
  const [unreadAnnouncements, setUnreadAnnouncements] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [pendingPolls, setPendingPolls] = useState(0);

  const refreshCounts = useCallback(async () => {
    if (!currentMember) return;
    try {
      const [msgs, anns, notifs, polls] = await Promise.all([
        repository.listChatMessages(100),
        repository.listAnnouncements(),
        repository.listInAppNotifications(currentMember.id, 50),
        repository.listPolls(),
      ]);
      setUnreadChat(
        msgs.filter(
          (m) =>
            !m.is_deleted &&
            m.sender_id !== currentMember.id &&
            !(m.read_by_member_ids ?? []).includes(currentMember.id),
        ).length,
      );
      setUnreadAnnouncements(
        anns.filter((a) => !a.read_by_member_ids.includes(currentMember.id)).length,
      );
      setUnreadNotifications(notifs.filter((n) => !n.is_read).length);
      setPendingPolls(polls.filter((p) => p.status === 'active').length);
    } catch {
      // ignore badge fetch errors
    }
  }, [repository, currentMember]);

  useEffect(() => {
    if (!currentMember) return;
    void syncAutomatedNotificationsForMember({
      repository,
      memberId: currentMember.id,
      monthId,
      members,
      settings,
    }).then(() => refreshCounts());
  }, [repository, currentMember, monthId, members, settings, refreshCounts]);

  const handleTabChange = (tab: CommTab) => {
    setActiveTab(tab);
    setSearchParams({ tab }, { replace: true });
  };

  return (
    <div className="space-y-2.5">
      {activeTab !== 'messages' && (
        <PageHeader
          title={t('Communication Center', 'যোগাযোগ কেন্দ্র')}
          subtitle={t(
            'Group chat, official announcements, mess polls, and automated alerts.',
            'গ্রুপ চ্যাট, অফিসিয়াল ঘোষণা, পোল ভোটিং এবং স্বয়ংক্রিয় নোটিফিকেশন।',
          )}
        />
      )}

      <Tabs<CommTab>
        value={activeTab}
        onChange={handleTabChange}
        items={[
          {
            id: 'messages',
            label: t('Messages', 'মেসেজ'),
            count: unreadChat > 0 ? unreadChat : undefined,
          },
          {
            id: 'announcements',
            label: t('Announcements', 'ঘোষণা'),
            count: unreadAnnouncements > 0 ? unreadAnnouncements : undefined,
          },
          {
            id: 'polls',
            label: t('Polls', 'পোল'),
            count: pendingPolls > 0 ? pendingPolls : undefined,
          },
          {
            id: 'notifications',
            label: t('Notifications', 'নোটিফিকেশন'),
            count: unreadNotifications > 0 ? unreadNotifications : undefined,
          },
        ]}
      />

      {activeTab === 'messages' && (
        <GroupMessenger
          members={members}
          settings={settings}
          onUnreadChange={() => void refreshCounts()}
        />
      )}
      {activeTab === 'announcements' && (
        <AnnouncementsTab
          members={members}
          onUnreadChange={() => void refreshCounts()}
        />
      )}
      {activeTab === 'polls' && <PollsTab members={members} />}
      {activeTab === 'notifications' && (
        <NotificationsTab
          monthId={monthId}
          members={members}
          settings={settings}
          onUnreadChange={() => void refreshCounts()}
        />
      )}
    </div>
  );
}
