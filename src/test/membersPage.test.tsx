import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessflowApp } from '@/App';
import { LocalMessRepository, createInitialLocalDb } from '@/lib/data/localRepository';

describe('MembersPage integration', () => {
  it('renders the 4 seeded members and allows admin to add a new member', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    render(<MessflowApp injectedRepository={repo} initialEntries={['/members']} />);

    expect(await screen.findByRole('link', { name: 'Sabbir' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Niyam' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mariful' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Arafat' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /add member/i }));

    fireEvent.change(screen.getByLabelText(/display name/i), {
      target: { value: 'Tanvir' },
    });
    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: 'Tanvir Ahmed' },
    });

    const submitButtons = screen.getAllByRole('button', { name: /add member/i });
    fireEvent.click(submitButtons[submitButtons.length - 1]);

    await waitFor(() => {
      expect(screen.getByText('Tanvir')).toBeInTheDocument();
    });
  });

  it('explains deletion restriction when attempting to delete a member with records', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    const members = await repo.listMembers();
    const arafat = members.find((m) => m.display_name === 'Arafat')!;
    const sabbir = members.find((m) => m.display_name === 'Sabbir')!;

    repo.seedTestDependency((db) => {
      db.mealEntries.push({
        id: 'meal-1',
        month_id: db.months[0].id,
        member_id: arafat.id,
        meal_date: db.months[0].start_date,
        meal_slot: 'lunch',
        units_milli: 1000,
        is_active: true,
        updated_by: sabbir.id,
        updated_at: new Date().toISOString(),
      });
    });

    render(<MessflowApp injectedRepository={repo} initialEntries={['/members']} />);
    await screen.findByText('Arafat');

    fireEvent.click(screen.getByRole('button', { name: 'Delete Arafat' }));
    fireEvent.click(screen.getByRole('button', { name: /attempt permanent delete/i }));

    expect(await screen.findByText(/Permanent Deletion Blocked/i)).toBeInTheDocument();
    expect(screen.getByText(/Deactivate the member instead/i)).toBeInTheDocument();
  });
});
