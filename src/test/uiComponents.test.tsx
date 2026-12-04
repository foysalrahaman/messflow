import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MessflowApp } from '@/App';
import { LocalMessRepository, createInitialLocalDb } from '@/lib/data/localRepository';
import { ConfirmDialog } from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';

describe('Reusable UI Component Library & Screen Designs', () => {
  it('supports collapsing and expanding the desktop sidebar and marks demo data clearly', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    render(<MessflowApp injectedRepository={repo} initialEntries={['/dashboard']} />);

    expect(await screen.findByText(/DEMO DATA · Preview Only/i)).toBeInTheDocument();
    expect(screen.getByText(/Live Mill Rate:/i)).toBeInTheDocument();

    const collapseBtn = screen.getByRole('button', { name: 'Collapse sidebar' });
    fireEvent.click(collapseBtn);
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
  });

  it('renders Reports, Monthly Settlement, Monthly History, and Settings screen designs', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);

    const routes: Array<[string, RegExp]> = [
      ['/reports', /Reports & Google Sheets Sync/i],
      ['/settlements', /Member Owes the Central Fund/i],
      ['/history', /Tracked Months/i],
      ['/settings', /Default Household Expense Allocation Rule/i],
    ];

    for (const [route, expected] of routes) {
      const { unmount } = render(
        <MessflowApp injectedRepository={repo} initialEntries={[route]} />,
      );
      expect((await screen.findAllByText(expected)).length).toBeGreaterThanOrEqual(1);
      unmount();
    }
  });

  it('requires an audit reason in ConfirmDialog when requireReason is enabled', () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Reverse Deposit"
        description="Confirm reversal"
        requireReason
        onCancel={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    const confirmBtn = screen.getByRole('button', { name: 'Confirm' });
    expect(confirmBtn).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Reason/i), {
      target: { value: 'Duplicate entry' },
    });
    expect(confirmBtn).toBeEnabled();
    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledWith('Duplicate entry');
  });

  it('renders ResponsiveTable rows cleanly', () => {
    render(
      <ResponsiveTable
        rows={[{ id: '1', name: 'Sabbir', amount: '৳100.00' }]}
        keyExtractor={(r) => r.id}
        columns={[
          { key: 'name', header: 'Member', render: (r) => r.name },
          { key: 'amount', header: 'Amount', align: 'right', render: (r) => r.amount },
        ]}
      />,
    );
    expect(screen.getAllByText('Sabbir').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('৳100.00').length).toBeGreaterThanOrEqual(1);
  });
});
