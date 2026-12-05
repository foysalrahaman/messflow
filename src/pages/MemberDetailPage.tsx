import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, Receipt, Users, Wallet } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Badge, Card, EmptyState } from '@/components/ui/Primitives';
import { formatBdt, formatMealUnits } from '@/lib/money';

type HistoryTab = 'financial' | 'meals' | 'deposits' | 'guests_expenses';

export function MemberDetailPage() {
  const { memberId } = useParams<{ memberId: string }>();
  const { repository } = useAuth();
  const [tab, setTab] = useState<HistoryTab>('financial');

  const memberQuery = useQuery({
    queryKey: ['member', memberId],
    queryFn: () => repository.getMemberById(memberId!),
    enabled: Boolean(memberId),
  });

  const historyQuery = useQuery({
    queryKey: ['member-history', memberId],
    queryFn: () => repository.getMemberHistory(memberId!),
    enabled: Boolean(memberId),
  });

  if (memberQuery.isLoading) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading member profile...</div>;
  }

  const member = memberQuery.data;
  if (!member) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <Link to="/members" className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Members
        </Link>
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title="Member not found"
          description="The requested member record could not be located."
        />
      </div>
    );
  }

  const history = historyQuery.data;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link
        to="/members"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Members
      </Link>

      <Card className="p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold text-slate-900">{member.display_name}</h1>
              <Badge tone={member.is_active ? 'emerald' : 'amber'}>
                {member.is_active ? 'Active' : 'Inactive'}
              </Badge>
              <Badge tone="indigo">{member.role}</Badge>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {member.full_name} · Joined {member.joined_on}
              {member.email ? ` · ${member.email}` : ''}
            </p>
          </div>
          <div className="text-left sm:text-right">
            <span className="block text-[11px] font-medium uppercase tracking-wide text-slate-400">
              Initial Opening Balance
            </span>
            <span className="font-mono-num text-lg font-semibold text-slate-900">
              {formatBdt(member.initial_opening_balance_paisa)}
            </span>
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1">
        {(
          [
            { id: 'financial', label: 'Financial Ledger' },
            { id: 'meals', label: 'Meal History' },
            { id: 'deposits', label: 'Deposit History' },
            { id: 'guests_expenses', label: 'Guests & Personal Expenses' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all ${
              tab === t.id
                ? 'border-[#762BFF] bg-[#762BFF] text-white shadow-xs'
                : 'border-slate-300/90 bg-white text-slate-700 shadow-2xs hover:border-violet-300 hover:bg-violet-50 hover:text-violet-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <Card className="p-4">
        {historyQuery.isLoading ? (
          <div className="py-10 text-center text-sm text-slate-500">Loading history...</div>
        ) : !history ? null : tab === 'financial' ? (
          history.ledgerEntries.length === 0 ? (
            <EmptyState
              icon={<Wallet className="h-5 w-5" />}
              title="No ledger entries yet"
              description="Deposits, personal expense reimbursements, and monthly closing charges will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-3">Date</th>
                    <th className="px-3 py-2">Month</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Note</th>
                    <th className="py-2 pl-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.ledgerEntries.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 pr-3 text-xs text-slate-600">{row.occurred_at.slice(0, 10)}</td>
                      <td className="px-3 py-2 text-xs text-slate-600">{row.month_id}</td>
                      <td className="px-3 py-2 text-xs font-medium text-slate-800">{row.entry_type}</td>
                      <td className="px-3 py-2 text-xs text-slate-500">{row.note ?? '—'}</td>
                      <td
                        className={`font-mono-num py-2 pl-3 text-right text-xs font-semibold ${
                          row.signed_amount_paisa >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {formatBdt(row.signed_amount_paisa)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === 'meals' ? (
          history.meals.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-5 w-5" />}
              title="No meals recorded yet"
              description="Breakfast, lunch, and dinner entries for this member will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-3">Date</th>
                    <th className="px-3 py-2">Slot</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="py-2 pl-3 text-right">Units</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.meals.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2 pr-3 text-xs text-slate-700">{m.meal_date}</td>
                      <td className="px-3 py-2 text-xs capitalize text-slate-700">{m.meal_slot}</td>
                      <td className="px-3 py-2">
                        <Badge tone={m.is_active ? 'emerald' : 'slate'}>
                          {m.is_active ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="font-mono-num py-2 pl-3 text-right text-xs">
                        {m.is_active ? formatMealUnits(m.units_milli) : '0'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === 'deposits' ? (
          history.deposits.length === 0 ? (
            <EmptyState
              icon={<Wallet className="h-5 w-5" />}
              title="No deposits recorded yet"
              description="Member fund deposits will appear here with transaction IDs."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-3">Txn Code</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Method</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="py-2 pl-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.deposits.map((d) => (
                    <tr key={d.id}>
                      <td className="font-mono-num py-2 pr-3 text-xs">{d.transaction_code}</td>
                      <td className="px-3 py-2 text-xs text-slate-600">{d.deposit_at.slice(0, 10)}</td>
                      <td className="px-3 py-2 text-xs uppercase">{d.payment_method}</td>
                      <td className="px-3 py-2">
                        <Badge tone={d.is_reversed ? 'rose' : 'emerald'}>
                          {d.is_reversed ? 'Reversed' : 'Posted'}
                        </Badge>
                      </td>
                      <td className="font-mono-num py-2 pl-3 text-right text-xs font-semibold">
                        {formatBdt(d.amount_paisa)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : history.guestMeals.length === 0 && history.expenses.length === 0 ? (
          <EmptyState
            icon={<Receipt className="h-5 w-5" />}
            title="No guest meals or personal expenses"
            description="Hosted guest meals and out-of-pocket purchases paid by this member appear here."
          />
        ) : (
          <div className="space-y-4 text-xs text-slate-600">
            <p>
              Hosted Guest Entries: <strong>{history.guestMeals.length}</strong> · Personal Paid
              Expenses: <strong>{history.expenses.length}</strong>
            </p>
          </div>
        )}
      </Card>
    </div>
  );
}
