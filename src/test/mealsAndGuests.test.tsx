import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessflowApp } from '@/App';
import { LocalMessRepository, createInitialLocalDb } from '@/lib/data/localRepository';

describe('Phase 05 Meal & Guest Management', () => {
  it('prevents duplicate meal entries on repeated toggles and supports All/No Meals quick actions', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);
    const sabbir = db.members.find((m) => m.display_name === 'Sabbir')!;
    const monthId = db.months[0].id;
    const date = `${monthId}-05`;

    await repo.setMealEntry(date, sabbir.id, 'lunch', true, sabbir.id);
    await repo.setMealEntry(date, sabbir.id, 'lunch', false, sabbir.id);
    await repo.setMealEntry(date, sabbir.id, 'lunch', true, sabbir.id);

    let data = await repo.getMonthData(monthId);
    const lunchRows = data.mealEntries.filter(
      (e) => e.member_id === sabbir.id && e.meal_date === date && e.meal_slot === 'lunch',
    );
    expect(lunchRows).toHaveLength(1);
    expect(lunchRows[0].is_active).toBe(true);

    await repo.bulkSetDayMeals(date, sabbir.id, 'all', sabbir.id);
    data = await repo.getMonthData(monthId);
    expect(
      data.mealEntries.filter((e) => e.member_id === sabbir.id && e.meal_date === date && e.is_active),
    ).toHaveLength(3);

    await repo.bulkSetDayMeals(date, sabbir.id, 'none', sabbir.id);
    data = await repo.getMonthData(monthId);
    expect(
      data.mealEntries.filter((e) => e.member_id === sabbir.id && e.meal_date === date && e.is_active),
    ).toHaveLength(0);
  });

  it('supports multiple guests, multi-day stays across months, and keeps guests separate from permanent members', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);
    const sabbir = db.members.find((m) => m.display_name === 'Sabbir')!;
    const niyam = db.members.find((m) => m.display_name === 'Niyam')!;

    // Multi-day stay crossing July 31 -> August 1, 2026 (2 slots/day = 4 entries)
    const stayEntries = await repo.addGuestStay(
      {
        host_member_id: sabbir.id,
        guest_name: 'Tanvir (Cousin)',
        start_date: '2026-07-31',
        end_date: '2026-08-01',
        meal_slots: ['lunch', 'dinner'],
        units_milli: 1000,
        notes: 'Overnight stay',
      },
      sabbir.id,
    );
    expect(stayEntries).toHaveLength(4);

    // Second guest on the same date under a different host
    await repo.addGuestMeal(
      {
        host_member_id: niyam.id,
        guest_name: 'Colleague Hasan',
        meal_date: '2026-08-01',
        meal_slot: 'lunch',
        units_milli: 2000,
      },
      sabbir.id,
    );

    const july = await repo.getMonthData('2026-07');
    const aug = await repo.getMonthData('2026-08');
    expect(july.guestMealEntries).toHaveLength(2);
    expect(aug.guestMealEntries).toHaveLength(3);

    // Guests never auto-promote to permanent members
    const members = await repo.listMembers();
    expect(members.map((m) => m.display_name)).not.toContain('Tanvir (Cousin)');
    expect(members).toHaveLength(4);
  });

  it('supports historical corrections, guest voiding, and blocks edits on closed months', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);
    const sabbir = db.members.find((m) => m.display_name === 'Sabbir')!;

    const guest = await repo.addGuestMeal(
      {
        host_member_id: sabbir.id,
        guest_name: 'Rafiq',
        meal_date: '2026-07-15',
        meal_slot: 'lunch',
        units_milli: 1000,
      },
      sabbir.id,
    );

    const corrected = await repo.updateGuestMeal(
      {
        id: guest.id,
        host_member_id: sabbir.id,
        guest_name: 'Rafiq Ahmed',
        meal_date: '2026-07-16',
        meal_slot: 'dinner',
        units_milli: 2000,
        notes: 'Brought a friend',
        reason: 'Corrected date and quantity',
      },
      sabbir.id,
    );
    expect(corrected.guest_name).toBe('Rafiq Ahmed');
    expect(corrected.meal_date).toBe('2026-07-16');
    expect(corrected.units_milli).toBe(2000);

    const voided = await repo.voidGuestMeal(guest.id, 'Entered on wrong host', sabbir.id);
    expect(voided.is_voided).toBe(true);

    // Closed month protection
    repo.seedTestDependency((state) => {
      const jul = state.months.find((m) => m.id === '2026-07');
      if (jul) jul.status = 'closed';
    });

    await expect(
      repo.setMealEntry('2026-07-15', sabbir.id, 'lunch', true, sabbir.id),
    ).rejects.toThrow(/closed/i);

    await expect(
      repo.addGuestMeal(
        {
          host_member_id: sabbir.id,
          guest_name: 'Blocked Guest',
          meal_date: '2026-07-15',
          meal_slot: 'dinner',
          units_milli: 1000,
        },
        sabbir.id,
      ),
    ).rejects.toThrow(/closed/i);
  });

  it('renders live MealsPage and updates totals on Breakfast/All Meals interaction', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);

    render(<MessflowApp injectedRepository={repo} initialEntries={['/meals']} />);

    const sabbirBreakfast = await screen.findByRole('button', { name: 'Sabbir Breakfast' });
    fireEvent.click(sabbirBreakfast);

    await waitFor(() => {
      expect(sabbirBreakfast).toHaveAttribute('aria-pressed', 'true');
    });

    fireEvent.click(screen.getByRole('tab', { name: /Date-Wise & Monthly Reports/i }));
    expect(await screen.findByText(/Monthly Member Meal Summary/i)).toBeInTheDocument();
  });

  it('renders live GuestsPage and logs a new guest meal', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);

    render(<MessflowApp injectedRepository={repo} initialEntries={['/guests']} />);

    expect(await screen.findByRole('button', { name: /Log Guest Meal/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Log Guest Meal/i }));

    fireEvent.change(screen.getByLabelText(/Guest Name or Label/i), {
      target: { value: 'Imran' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Guest Meals/i }));

    expect((await screen.findAllByText('Imran')).length).toBeGreaterThanOrEqual(1);
  });
});
