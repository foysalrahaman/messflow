import { useMemo, useState } from 'react';
import { CalendarDays, Check, Plus, UserPlus } from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  FieldLabel,
  Modal,
  PageHeader,
  StatCard,
  cn,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { DEMO_GUEST_MEALS, DEMO_MEMBER_BALANCES } from '@/data/demoSampleData';
import { getMonthDates } from '@/lib/calendar';
import { formatBdt } from '@/lib/money';

type SlotKey = 'breakfast' | 'lunch' | 'dinner';

export function DemoDailyMealsPage({ activeMonthId }: { activeMonthId: string }) {
  const calendarDays = useMemo(() => getMonthDates(activeMonthId), [activeMonthId]);
  const [selectedDate, setSelectedDate] = useState(() => calendarDays[0]?.date ?? `${activeMonthId}-01`);

  // Ensure selected date tracks active month switches cleanly
  const safeSelectedDate = calendarDays.some((d) => d.date === selectedDate)
    ? selectedDate
    : (calendarDays[0]?.date ?? `${activeMonthId}-01`);

  // Local interactive preview state (no database writes)
  const [mealGrid, setMealGrid] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    const firstFive = getMonthDates(activeMonthId).slice(0, 5);
    for (const day of firstFive) {
      for (const m of DEMO_MEMBER_BALANCES) {
        initial[`${day.date}:${m.id}:lunch`] = true;
        initial[`${day.date}:${m.id}:dinner`] = m.name !== 'Mariful';
      }
    }
    return initial;
  });

  const toggleSlot = (date: string, memberId: string, slot: SlotKey) => {
    const key = `${date}:${memberId}:${slot}`;
    setMealGrid((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setDayAllOrNone = (date: string, memberId: string, active: boolean) => {
    setMealGrid((prev) => ({
      ...prev,
      [`${date}:${memberId}:breakfast`]: active,
      [`${date}:${memberId}:lunch`]: active,
      [`${date}:${memberId}:dinner`]: active,
    }));
  };

  const memberMonthTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const m of DEMO_MEMBER_BALANCES) totals[m.id] = 0;
    for (const day of calendarDays) {
      for (const m of DEMO_MEMBER_BALANCES) {
        for (const slot of ['breakfast', 'lunch', 'dinner'] as const) {
          if (mealGrid[`${day.date}:${m.id}:${slot}`]) {
            totals[m.id] += 1;
          }
        }
      }
    }
    return totals;
  }, [calendarDays, mealGrid]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Daily Meals"
        subtitle={`Dynamic ${calendarDays.length}-day calendar (${activeMonthId}) · Breakfast / Lunch / Dinner`}
        badge={<Badge tone="amber">Demo Preview · Interactive</Badge>}
      />

      {/* Mobile One-Handed Daily Entry Card Deck (< md) */}
      <div className="space-y-3 md:hidden">
        <Card className="p-3.5">
          <FieldLabel htmlFor="mobile-meal-date" label="Select Date (One-Handed Entry)">
            <select
              id="mobile-meal-date"
              value={safeSelectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
            >
              {calendarDays.map((d) => (
                <option key={d.date} value={d.date}>
                  {d.date} ({d.weekday})
                </option>
              ))}
            </select>
          </FieldLabel>
        </Card>

        {DEMO_MEMBER_BALANCES.map((member) => {
          const b = Boolean(mealGrid[`${safeSelectedDate}:${member.id}:breakfast`]);
          const l = Boolean(mealGrid[`${safeSelectedDate}:${member.id}:lunch`]);
          const d = Boolean(mealGrid[`${safeSelectedDate}:${member.id}:dinner`]);
          const dayCount = Number(b) + Number(l) + Number(d);

          return (
            <Card key={member.id} className="p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">{member.name}</h2>
                  <p className="text-xs text-slate-500">
                    Today: {dayCount} · Month: {memberMonthTotals[member.id]} meals
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setDayAllOrNone(safeSelectedDate, member.id, true)}
                  >
                    All
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDayAllOrNone(safeSelectedDate, member.id, false)}
                  >
                    None
                  </Button>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2">
                {(
                  [
                    { key: 'breakfast', label: 'Breakfast', active: b },
                    { key: 'lunch', label: 'Lunch', active: l },
                    { key: 'dinner', label: 'Dinner', active: d },
                  ] as const
                ).map((slot) => (
                  <button
                    key={slot.key}
                    type="button"
                    onClick={() => toggleSlot(safeSelectedDate, member.id, slot.key)}
                    className={cn(
                      'flex min-h-12 flex-col items-center justify-center rounded-xl border text-xs font-semibold transition-colors',
                      slot.active
                        ? 'border-teal-600 bg-teal-50 text-teal-800'
                        : 'border-slate-200 bg-slate-50 text-slate-500',
                    )}
                  >
                    <span>{slot.label}</span>
                    <span className="mt-0.5 text-[10px]">{slot.active ? 'ON' : 'OFF'}</span>
                  </button>
                ))}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Desktop / Tablet Full Month Matrix (md+) */}
      <Card className="hidden overflow-hidden md:block">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <CalendarDays className="h-4 w-4 text-teal-700" />
            <span>Showing all {calendarDays.length} calendar days dynamically</span>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
            <Check className="h-3.5 w-3.5" />
            Preview auto-save state
          </span>
        </div>

        <div className="max-h-[540px] overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Date</th>
                {DEMO_MEMBER_BALANCES.map((m) => (
                  <th key={m.id} className="px-3 py-2.5 text-center font-semibold">
                    {m.name}
                    <span className="block text-[10px] font-normal text-slate-400">
                      B · L · D
                    </span>
                  </th>
                ))}
                <th className="px-4 py-2.5 text-right font-semibold">Day Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {calendarDays.map((day) => {
                let rowSum = 0;
                for (const m of DEMO_MEMBER_BALANCES) {
                  for (const slot of ['breakfast', 'lunch', 'dinner'] as const) {
                    if (mealGrid[`${day.date}:${m.id}:${slot}`]) rowSum += 1;
                  }
                }
                return (
                  <tr
                    key={day.date}
                    className={cn(day.isWeekend ? 'bg-slate-50/60' : 'bg-white', 'hover:bg-teal-50/20')}
                  >
                    <td className="whitespace-nowrap px-4 py-2 font-medium text-slate-800">
                      <span className="font-mono-num">{day.date.slice(8)}</span>{' '}
                      <span className="text-slate-400">{day.shortWeekday}</span>
                    </td>
                    {DEMO_MEMBER_BALANCES.map((m) => (
                      <td key={m.id} className="px-2 py-1.5">
                        <div className="flex items-center justify-center gap-1">
                          {(
                            [
                              ['breakfast', 'B'],
                              ['lunch', 'L'],
                              ['dinner', 'D'],
                            ] as const
                          ).map(([slot, short]) => {
                            const on = Boolean(mealGrid[`${day.date}:${m.id}:${slot}`]);
                            return (
                              <button
                                key={slot}
                                type="button"
                                onClick={() => toggleSlot(day.date, m.id, slot)}
                                aria-label={`${m.name} ${day.date} ${slot}`}
                                className={cn(
                                  'h-7 w-7 rounded-md border text-[11px] font-semibold transition-colors',
                                  on
                                    ? 'border-teal-600 bg-teal-600 text-white'
                                    : 'border-slate-200 bg-white text-slate-400 hover:border-slate-300',
                                )}
                              >
                                {short}
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() =>
                              setDayAllOrNone(
                                day.date,
                                m.id,
                                !(
                                  mealGrid[`${day.date}:${m.id}:breakfast`] &&
                                  mealGrid[`${day.date}:${m.id}:lunch`] &&
                                  mealGrid[`${day.date}:${m.id}:dinner`]
                                ),
                              )
                            }
                            title="Toggle All / None"
                            className="ml-0.5 rounded px-1.5 py-1 text-[10px] font-medium text-slate-500 hover:bg-slate-100"
                          >
                            All
                          </button>
                        </div>
                      </td>
                    ))}
                    <td className="font-mono-num px-4 py-2 text-right font-semibold text-slate-800">
                      {rowSum}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="sticky bottom-0 border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
              <tr>
                <td className="px-4 py-2.5">Monthly Total</td>
                {DEMO_MEMBER_BALANCES.map((m) => (
                  <td key={m.id} className="font-mono-num px-3 py-2.5 text-center">
                    {memberMonthTotals[m.id]}
                  </td>
                ))}
                <td className="font-mono-num px-4 py-2.5 text-right">
                  {Object.values(memberMonthTotals).reduce((a, b) => a + b, 0)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </div>
  );
}

export function DemoGuestMealsPage() {
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Guest Meals"
        subtitle="Temporary guests billed through their host member (never added as permanent members)"
        badge={<Badge tone="amber">Demo Data</Badge>}
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Log Guest Meal
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <StatCard
          label="Total Guest Meal Units"
          value="6"
          hint="Included in total mess consumption"
          icon={<UserPlus className="h-4 w-4" />}
        />
        <StatCard
          label="Estimated Guest Food Charge"
          value={formatBdt(60000)}
          hint="At live mill rate ৳100.00 / meal"
        />
        <StatCard
          label="Active Host Members"
          value="1 (Sabbir)"
          hint="100% charged to host liability"
        />
      </div>

      <Card className="p-4">
        <ResponsiveTable
          rows={DEMO_GUEST_MEALS}
          keyExtractor={(g) => g.id}
          columns={[
            {
              key: 'guest',
              header: 'Guest Label',
              render: (g) => (
                <div>
                  <span className="font-semibold text-slate-900">{g.guestName}</span>
                  <span className="block text-xs text-slate-500">{g.notes}</span>
                </div>
              ),
            },
            { key: 'host', header: 'Host Member', render: (g) => g.hostName },
            { key: 'dates', header: 'Stay Dates', render: (g) => g.dateRange },
            { key: 'slots', header: 'Meals', render: (g) => g.slotsSummary },
            {
              key: 'units',
              header: 'Units',
              align: 'right',
              render: (g) => <span className="font-mono-num font-semibold">{g.units}</span>,
            },
            {
              key: 'cost',
              header: 'Host Charge',
              align: 'right',
              render: (g) => <span className="font-mono-num font-semibold">{formatBdt(g.estimatedCostPaisa)}</span>,
            },
          ]}
        />
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Log Temporary Guest Meal (Preview)"
        description="Guest entries support single meals or multi-day stays and charge directly to the host."
      >
        <div className="space-y-4">
          <AlertBanner
            tone="warning"
            title="Design Preview Only"
            description="Form submission is disabled in Phase 03 UI preview so no database records are altered."
          />
          <FieldLabel htmlFor="demo-guest-name" label="Guest Name or Label" required>
            <input
              id="demo-guest-name"
              defaultValue="Tanvir (Cousin)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel htmlFor="demo-guest-host" label="Host Member" required>
              <select
                id="demo-guest-host"
                defaultValue="Sabbir"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {DEMO_MEMBER_BALANCES.map((m) => (
                  <option key={m.id}>{m.name}</option>
                ))}
              </select>
            </FieldLabel>
            <FieldLabel htmlFor="demo-guest-units" label="Meal Units per Slot" required>
              <input
                id="demo-guest-units"
                type="number"
                defaultValue={1}
                className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Close Preview
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
