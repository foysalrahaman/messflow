import { describe, expect, it } from 'vitest';
import {
  LocalMessRepository,
  createInitialLocalDb,
  ensureInitialMembersSeeded,
} from '@/lib/data/localRepository';

describe('member core & deletion policy', () => {
  it('seeds Sabbir, Niyam, Mariful, and Arafat without overwriting existing members', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    const members = await repo.listMembers();
    expect(members.map((m) => m.display_name).sort()).toEqual([
      'Arafat',
      'Mariful',
      'Niyam',
      'Sabbir',
    ]);

    const admin = members.find((m) => m.display_name === 'Sabbir')!;
    const niyam = members.find((m) => m.display_name === 'Niyam')!;
    await repo.updateMember(
      {
        id: niyam.id,
        display_name: 'Niyam',
        full_name: 'Niyam Updated',
        role: 'manager',
        is_active: true,
      },
      admin.id,
    );

    const reseeded = ensureInitialMembersSeeded(repo.getSnapshot());
    const niyamAfter = reseeded.members.find((m) => m.id === niyam.id)!;
    expect(niyamAfter.full_name).toBe('Niyam Updated');
    expect(niyamAfter.role).toBe('manager');
  });

  it('blocks non-admin mutations and enforces deletion dependency policy', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    const members = await repo.listMembers();
    const admin = members.find((m) => m.display_name === 'Sabbir')!;
    const regularMember = members.find((m) => m.display_name === 'Arafat')!;

    await expect(
      repo.createMember(
        { display_name: 'GuestX', full_name: 'Guest X', role: 'member' },
        regularMember.id,
      ),
    ).rejects.toThrow(/administrators/i);

    const tempMember = await repo.createMember(
      { display_name: 'TempRoommate', full_name: 'Temp Roommate', role: 'member' },
      admin.id,
    );

    // Unused member can be deleted permanently
    const deletedRes = await repo.deleteMemberIfUnused(tempMember.id, admin.id);
    expect(deletedRes.deleted).toBe(true);

    // Member with historical meal/deposit record cannot be permanently deleted
    const mariful = members.find((m) => m.display_name === 'Mariful')!;
    repo.seedTestDependency((db) => {
      db.deposits.push({
        id: 'dep-1',
        transaction_code: 'TXN-001',
        idempotency_key: 'idem-1',
        month_id: db.months[0].id,
        member_id: mariful.id,
        amount_paisa: 50000,
        deposit_at: new Date().toISOString(),
        payment_method: 'cash',
        reference_note: null,
        recorded_by: admin.id,
        is_reversed: false,
        reversed_at: null,
        reversed_by: null,
        reversal_reason: null,
        created_at: new Date().toISOString(),
      });
    });

    const blockedRes = await repo.deleteMemberIfUnused(mariful.id, admin.id);
    expect(blockedRes.deleted).toBe(false);
    expect(blockedRes.reason).toMatch(/Deactivate the member instead/i);
    expect(blockedRes.dependencies?.deposits).toBe(1);
  });

  it('persists custom member display order via reorderMembers', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);
    const initial = await repo.listMembers();
    const admin = initial.find((m) => m.role === 'admin')!;

    const reversedIds = [...initial].reverse().map((m) => m.id);
    await repo.reorderMembers(reversedIds, admin.id);

    const reordered = await repo.listMembers();
    expect(reordered.map((m) => m.id)).toEqual(reversedIds);
  });
});
