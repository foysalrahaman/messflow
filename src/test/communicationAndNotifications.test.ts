import { describe, expect, it, vi, afterEach } from 'vitest';
import { LocalMessRepository, createInitialLocalDb } from '@/lib/data/localRepository';
import {
  computeDailyMealSummaryNotifications,
  computeDueBillReminders,
  getDhakaDateTimeParts,
  syncAutomatedNotificationsForMember,
} from '@/lib/notifications';

describe('Communication Center & Automated Notifications', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('supports chat send, 5-minute edit window with audit history, expiry, delete, reactions, and read receipts', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T10:00:00Z'));

    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    const members = await repo.listMembers();
    const sabbir = members.find((m) => m.role === 'admin')!;
    const arafat = members.find((m) => m.role === 'member')!;

    const msg = await repo.sendChatMessage({ body: 'Hello mess!' }, arafat.id);
    expect(msg.body).toBe('Hello mess!');
    expect(msg.is_edited).toBe(false);

    // Edit within 5 minutes succeeds and records edit history
    vi.setSystemTime(new Date('2026-12-06T10:03:00Z'));
    const edited = await repo.editChatMessage(msg.id, 'Hello messmates!', arafat.id);
    expect(edited.is_edited).toBe(true);
    expect(edited.body).toBe('Hello messmates!');
    expect(edited.edits).toHaveLength(1);
    expect(edited.edits![0].previous_body).toBe('Hello mess!');

    // Non-sender cannot edit
    await expect(repo.editChatMessage(msg.id, 'Hacked', sabbir.id)).rejects.toThrow();

    // Edit after 5-minute window expires fails
    vi.setSystemTime(new Date('2026-12-06T10:06:00Z'));
    await expect(repo.editChatMessage(msg.id, 'Too late', arafat.id)).rejects.toThrow(/expired/i);

    // Reactions toggle
    await repo.toggleChatReaction(msg.id, '👍', sabbir.id);
    let list = await repo.listChatMessages();
    expect(list[0].reactions).toHaveLength(1);
    await repo.toggleChatReaction(msg.id, '👍', sabbir.id);
    list = await repo.listChatMessages();
    expect(list[0].reactions).toHaveLength(0);

    // Read tracking
    await repo.markChatMessagesRead([msg.id], sabbir.id);
    list = await repo.listChatMessages();
    expect(list[0].read_by_member_ids).toContain(sabbir.id);

    // Admin can delete any message
    const deleted = await repo.deleteChatMessage(msg.id, sabbir.id);
    expect(deleted.is_deleted).toBe(true);
    expect(deleted.deleted_by).toBe(sabbir.id);

    // 1-on-1 Direct Message between sabbir and arafat
    const dm = await repo.sendChatMessage(
      { body: 'Private check-in', recipient_id: arafat.id },
      sabbir.id,
    );
    expect(dm.recipient_id).toBe(arafat.id);
    await expect(
      repo.sendChatMessage({ body: 'Self DM', recipient_id: sabbir.id }, sabbir.id),
    ).rejects.toThrow();

    // Inactive member with inactive_reason='meals_only' can still DM, but cannot post to Community Group
    const deactivated = await repo.updateMember(
      {
        id: arafat.id,
        display_name: arafat.display_name,
        full_name: arafat.full_name,
        email: arafat.email,
        phone: arafat.phone,
        role: arafat.role,
        is_active: false,
        inactive_reason: 'meals_only',
      },
      sabbir.id,
    );
    expect(deactivated.is_active).toBe(false);
    expect(deactivated.inactive_reason).toBe('meals_only');

    await expect(
      repo.sendChatMessage({ body: 'Group post while inactive' }, arafat.id),
    ).rejects.toThrow(/inactive/i);

    const dmFromInactive = await repo.sendChatMessage(
      { body: 'Hi Sabbir, sharing rent', recipient_id: sabbir.id },
      arafat.id,
    );
    expect(dmFromInactive.recipient_id).toBe(sabbir.id);

    // Reactivating clears inactive_reason and restores group chat
    const reactivated = await repo.updateMember(
      {
        id: arafat.id,
        display_name: arafat.display_name,
        full_name: arafat.full_name,
        email: arafat.email,
        phone: arafat.phone,
        role: arafat.role,
        is_active: true,
      },
      sabbir.id,
    );
    expect(reactivated.is_active).toBe(true);
    expect(reactivated.inactive_reason).toBeNull();
    const restoredGroupMsg = await repo.sendChatMessage({ body: 'Back in meals!' }, arafat.id);
    expect(restoredGroupMsg.recipient_id).toBeNull();
  });

  it('supports announcements (admin publish, pin, replies, read tracking) and polls (proposal -> approval -> voting)', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    const members = await repo.listMembers();
    const admin = members.find((m) => m.role === 'admin')!;
    const member = members.find((m) => m.role === 'member')!;

    // Member cannot publish announcement
    await expect(
      repo.createAnnouncement({ title: 'Test', body: 'Body', category: 'general' }, member.id),
    ).rejects.toThrow();

    const ann = await repo.createAnnouncement(
      { title: 'Rent Due', body: 'Pay by 10th', category: 'billing', is_pinned: true },
      admin.id,
    );
    expect(ann.is_pinned).toBe(true);

    const replied = await repo.replyToAnnouncement(ann.id, 'Paid!', member.id);
    expect(replied.replies).toHaveLength(1);
    expect(replied.read_by_member_ids).toContain(member.id);

    // Member proposes a poll -> pending_approval
    const proposed = await repo.createPoll(
      {
        question: 'Friday dinner?',
        options: ['Biryani', 'Khichuri'],
        allow_multiple: false,
        allow_vote_change: false,
      },
      member.id,
    );
    expect(proposed.status).toBe('pending_approval');

    // Cannot vote while pending
    await expect(repo.castPollVote(proposed.id, [proposed.options[0].id], member.id)).rejects.toThrow();

    // Admin approves
    const activePoll = await repo.reviewPoll(proposed.id, true, admin.id);
    expect(activePoll.status).toBe('active');

    // Single-select enforced
    await expect(
      repo.castPollVote(
        activePoll.id,
        [activePoll.options[0].id, activePoll.options[1].id],
        member.id,
      ),
    ).rejects.toThrow();

    // Valid vote
    await repo.castPollVote(activePoll.id, [activePoll.options[0].id], member.id);
    // Vote change blocked because allow_vote_change = false
    await expect(
      repo.castPollVote(activePoll.id, [activePoll.options[1].id], member.id),
    ).rejects.toThrow();
  });

  it('computes idempotent bill reminders (2d/1d/due/overdue) and Asia/Dhaka daily meal summaries', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    const members = await repo.listMembers();
    const settings = await repo.getSettings();
    const admin = members.find((m) => m.role === 'admin')!;

    // 2026-12-08 23:15 Asia/Dhaka (UTC+6 => 17:15 UTC)
    const now = new Date('2026-12-08T17:15:00Z');
    const dhaka = getDhakaDateTimeParts(now);
    expect(dhaka.dateStr).toBe('2026-12-08');
    expect(dhaka.hour).toBe(23);

    const billDue10 = await repo.saveRecurringBill(
      { title: 'Home Rent', amount_paisa: 1_000_000, due_day: 10, is_active: true },
      admin.id,
    );

    const reminders = computeDueBillReminders({
      bills: [billDue10],
      billPayments: [],
      members,
      monthId: '2026-12',
      now,
    });
    expect(reminders).toHaveLength(members.length);
    expect(reminders[0].title).toContain('Due in 2 days');

    // Sync twice -> deduplicated!
    const created1 = await syncAutomatedNotificationsForMember({
      repository: repo,
      memberId: admin.id,
      monthId: '2026-12',
      members,
      settings,
      now,
    });
    const created2 = await syncAutomatedNotificationsForMember({
      repository: repo,
      memberId: admin.id,
      monthId: '2026-12',
      members,
      settings,
      now,
    });
    expect(created1).toBe(2); // 1 bill reminder + 1 daily meal summary
    expect(created2).toBe(0);

    // Daily meal summary respects hour threshold
    const earlyNow = new Date('2026-12-08T06:00:00Z'); // 12:00 PM Dhaka
    const earlySummaries = computeDailyMealSummaryNotifications({
      members,
      mealEntries: [],
      guestMealEntries: [],
      settings,
      now: earlyNow,
    });
    expect(earlySummaries).toHaveLength(0);
  });
});
