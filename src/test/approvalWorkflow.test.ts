import { describe, expect, it } from 'vitest';
import { computeMonthAccounting } from '@/lib/accounting';
import { LocalMessRepository, createInitialLocalDb } from '@/lib/data/localRepository';

describe('Deposit & Expense Approval Workflow + Notification System', () => {
  const setupRepo = async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    const members = await repo.listMembers();
    const admin = members.find((m) => m.role === 'admin')!;
    const regularMembers = members.filter((m) => m.role === 'member' && m.is_active);
    const member = regularMembers[0]!;
    const peer = regularMembers[1]!;
    await repo.ensureMonth('2026-09');
    return { repo, admin, member, peer };
  };

  it('keeps member-submitted deposits pending and excluded from balances until Admin approves, then broadcasts notifications & Admin DM', async () => {
    const { repo, admin, member, peer } = await setupRepo();

    const pendingDep = await repo.recordDeposit(
      {
        idempotency_key: crypto.randomUUID(),
        member_id: member.id,
        amount_paisa: 500000, // ৳5,000
        deposit_at: '2026-09-05T10:00:00Z',
        payment_method: 'bkash',
        reference_note: 'Sept mess deposit',
      },
      member.id,
    );
    expect(pendingDep.approval_status).toBe('pending');

    // Pending deposit must NOT affect official balance
    const beforeData = await repo.getMonthData('2026-09');
    const beforeReport = computeMonthAccounting({ ...beforeData, members: await repo.listMembers() });
    expect(beforeReport.fundSummary.totalDepositsPaisa).toBe(0);

    // Admin received approval notification
    const adminNotifsBefore = await repo.listInAppNotifications(admin.id);
    expect(adminNotifsBefore.some((n) => n.type === 'deposit_approval' && n.dedup_key === `dep-pending:${pendingDep.id}`)).toBe(true);

    // Regular member cannot approve
    await expect(repo.approveDeposit(pendingDep.id, true, member.id)).rejects.toThrow(/administrators/i);

    // Admin approves
    const approvedDep = await repo.approveDeposit(pendingDep.id, true, admin.id);
    expect(approvedDep.approval_status).toBe('approved');
    expect(approvedDep.approved_by).toBe(admin.id);
    expect(approvedDep.approved_at).toBeTruthy();

    // Balance now includes ৳5,000
    const afterData = await repo.getMonthData('2026-09');
    const afterReport = computeMonthAccounting({ ...afterData, members: await repo.listMembers() });
    expect(afterReport.fundSummary.totalDepositsPaisa).toBe(500000);

    // Community Messenger announcement + automated Admin DM
    const msgs = await repo.listChatMessages(50);
    const groupAnnouncement = msgs.find((m) => m.recipient_id === null && m.body === `${member.display_name} has deposited ৳5,000.`);
    expect(groupAnnouncement).toBeTruthy();
    const adminDm = msgs.find(
      (m) =>
        m.sender_id === admin.id &&
        m.recipient_id === member.id &&
        m.body === 'Your deposit of ৳5,000 has been approved by Admin.',
    );
    expect(adminDm).toBeTruthy();

    // All active members received transaction_approved notification
    const peerNotifs = await repo.listInAppNotifications(peer.id);
    expect(peerNotifs.some((n) => n.type === 'transaction_approved' && n.dedup_key === `dep-approved:${pendingDep.id}`)).toBe(true);

    // Duplicate approval attempt is a no-op and creates no duplicate messages or ledger entries
    await repo.approveDeposit(pendingDep.id, true, admin.id);
    const msgsAfterDup = await repo.listChatMessages(50);
    expect(msgsAfterDup.filter((m) => m.body === `${member.display_name} has deposited ৳5,000.`)).toHaveLength(1);
    expect(msgsAfterDup.filter((m) => m.body === 'Your deposit of ৳5,000 has been approved by Admin.')).toHaveLength(1);
  });

  it('rejects pending deposits & expenses privately without affecting balances and sends automated Admin DM', async () => {
    const { repo, admin, member, peer } = await setupRepo();

    const pendingDep = await repo.recordDeposit(
      {
        idempotency_key: crypto.randomUUID(),
        member_id: member.id,
        amount_paisa: 500000,
        deposit_at: '2026-09-06T10:00:00Z',
        payment_method: 'cash',
      },
      member.id,
    );
    const rejectedDep = await repo.approveDeposit(pendingDep.id, false, admin.id, 'Receipt missing');
    expect(rejectedDep.approval_status).toBe('rejected');
    expect(rejectedDep.rejection_reason).toBe('Receipt missing');

    const pendingExp = await repo.recordExpense(
      {
        idempotency_key: crypto.randomUUID(),
        expense_date: '2026-09-06',
        category: 'utilities',
        allocation_rule: 'equal_active',
        amount_paisa: 150000, // ৳1,500
        description: 'Electricity',
        payment_source: 'central_fund',
      },
      member.id,
    );
    expect(pendingExp.approval_status).toBe('pending');
    const rejectedExp = await repo.approveExpense(pendingExp.id, false, admin.id, 'Duplicate bill');
    expect(rejectedExp.approval_status).toBe('rejected');

    // Balances remain 0
    const data = await repo.getMonthData('2026-09');
    const report = computeMonthAccounting({ ...data, members: await repo.listMembers() });
    expect(report.fundSummary.totalDepositsPaisa).toBe(0);
    expect(report.totalExpensesPaisa).toBe(0);

    // Submitter gets private notification + automated Admin DMs; peer does NOT get rejection notification
    const memberNotifs = await repo.listInAppNotifications(member.id);
    expect(memberNotifs.some((n) => n.type === 'transaction_rejected' && n.dedup_key === `dep-rejected:${pendingDep.id}`)).toBe(true);
    expect(memberNotifs.some((n) => n.type === 'transaction_rejected' && n.dedup_key === `exp-rejected:${pendingExp.id}`)).toBe(true);

    const peerNotifs = await repo.listInAppNotifications(peer.id);
    expect(peerNotifs.some((n) => n.type === 'transaction_rejected')).toBe(false);

    const msgs = await repo.listChatMessages(50);
    expect(
      msgs.some(
        (m) =>
          m.sender_id === admin.id &&
          m.recipient_id === member.id &&
          m.body.includes('Your deposit request of ৳5,000 has been rejected by Admin.'),
      ),
    ).toBe(true);
    expect(
      msgs.some(
        (m) =>
          m.sender_id === admin.id &&
          m.recipient_id === member.id &&
          m.body.includes('Your expense request of ৳1,500 has been rejected by Admin.'),
      ),
    ).toBe(true);
  });

  it('immediately approves Admin-created deposits & expenses and publishes Community Messenger + notifications', async () => {
    const { repo, admin, peer } = await setupRepo();

    const dep = await repo.recordDeposit(
      {
        idempotency_key: crypto.randomUUID(),
        member_id: peer.id,
        amount_paisa: 300000, // ৳3,000
        deposit_at: '2026-09-07T10:00:00Z',
        payment_method: 'cash',
      },
      admin.id,
    );
    expect(dep.approval_status).toBe('approved');

    const exp = await repo.recordExpense(
      {
        idempotency_key: crypto.randomUUID(),
        expense_date: '2026-09-07',
        category: 'utilities',
        allocation_rule: 'equal_active',
        amount_paisa: 150000, // ৳1,500
        description: 'Electricity',
        payment_source: 'central_fund',
      },
      admin.id,
    );
    expect(exp.approval_status).toBe('approved');

    const msgs = await repo.listChatMessages(50);
    expect(msgs.some((m) => m.recipient_id === null && m.body === `${peer.display_name} has deposited ৳3,000.`)).toBe(true);
    expect(msgs.some((m) => m.recipient_id === null && m.body === '৳1,500 has been spent on Electricity.')).toBe(true);

    const peerNotifs = await repo.listInAppNotifications(peer.id);
    expect(peerNotifs.some((n) => n.dedup_key === `dep-approved:${dep.id}`)).toBe(true);
    expect(peerNotifs.some((n) => n.dedup_key === `exp-approved:${exp.id}`)).toBe(true);
  });
});
