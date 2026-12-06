import { getMonthStartEnd } from '@/lib/calendar';
import { formatBdt } from '@/lib/money';
import type { MessRepository } from '@/lib/data/repository';
import type {
  BillPayment,
  GuestMealEntry,
  MealEntry,
  Member,
  MessSettings,
  NotificationType,
  RecurringBill,
} from '@/types/domain';

export interface DhakaTimeParts {
  dateStr: string; // YYYY-MM-DD
  monthId: string; // YYYY-MM
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export function getDhakaDateTimeParts(now: Date = new Date()): DhakaTimeParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const year = Number(get('year'));
  const month = Number(get('month'));
  const day = Number(get('day'));
  let hour = Number(get('hour'));
  if (hour === 24) hour = 0;
  const minute = Number(get('minute'));
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    dateStr: `${year}-${pad(month)}-${pad(day)}`,
    monthId: `${year}-${pad(month)}`,
    year,
    month,
    day,
    hour,
    minute,
  };
}

export type BillReminderStage = 'two_days_before' | 'one_day_before' | 'due_today' | 'overdue';

export interface GeneratedNotification {
  member_id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  dedup_key: string;
  metadata: Record<string, unknown>;
}

function toDayEpoch(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

export function computeDueBillReminders(input: {
  bills: RecurringBill[];
  billPayments: BillPayment[];
  members: Member[];
  monthId: string;
  now?: Date;
}): GeneratedNotification[] {
  const dhaka = getDhakaDateTimeParts(input.now);
  if (dhaka.monthId !== input.monthId) return [];

  const activeMembers = input.members.filter((m) => m.is_active);
  if (activeMembers.length === 0) return [];

  const { endDate } = getMonthStartEnd(input.monthId);
  const daysInMonth = Number(endDate.slice(8, 10));
  const todayEpoch = toDayEpoch(dhaka.year, dhaka.month, dhaka.day);

  const results: GeneratedNotification[] = [];

  for (const bill of input.bills) {
    if (!bill.is_active) continue;
    const clampedDueDay = Math.min(Math.max(1, bill.due_day), daysInMonth);
    const dueEpoch = toDayEpoch(dhaka.year, dhaka.month, clampedDueDay);
    const diffDays = dueEpoch - todayEpoch;

    let stage: BillReminderStage | null = null;
    if (diffDays === 2) stage = 'two_days_before';
    else if (diffDays === 1) stage = 'one_day_before';
    else if (diffDays === 0) stage = 'due_today';
    else if (diffDays < 0) stage = 'overdue';

    if (!stage) continue;

    const perMemberShare = Math.round(bill.amount_paisa / activeMembers.length);

    for (const member of activeMembers) {
      const paidPaisa = input.billPayments
        .filter((p) => p.bill_id === bill.id && p.month_id === input.monthId && p.member_id === member.id)
        .reduce((sum, p) => sum + p.amount_paisa, 0);

      const remainingPaisa = Math.max(0, perMemberShare - paidPaisa);
      if (remainingPaisa === 0) continue;

      const stageLabel =
        stage === 'two_days_before'
          ? 'Due in 2 days'
          : stage === 'one_day_before'
            ? 'Due tomorrow'
            : stage === 'due_today'
              ? 'Due today'
              : `Overdue by ${Math.abs(diffDays)} day${Math.abs(diffDays) === 1 ? '' : 's'}`;

      results.push({
        member_id: member.id,
        type: 'bill_reminder',
        title: `${bill.title}: ${stageLabel}`,
        body: `Your unpaid share is ${formatBdt(remainingPaisa)} (total bill ${formatBdt(bill.amount_paisa)}).`,
        link: '/dashboard',
        dedup_key:
          stage === 'overdue'
            ? `bill:${bill.id}:${input.monthId}:${member.id}:overdue:${dhaka.dateStr}`
            : `bill:${bill.id}:${input.monthId}:${member.id}:${stage}`,
        metadata: {
          bill_id: bill.id,
          month_id: input.monthId,
          stage,
          remaining_paisa: remainingPaisa,
        },
      });
    }
  }

  return results;
}

export function computeDailyMealSummaryNotifications(input: {
  members: Member[];
  mealEntries: MealEntry[];
  guestMealEntries: GuestMealEntry[];
  settings: MessSettings;
  now?: Date;
  force?: boolean;
}): GeneratedNotification[] {
  const dhaka = getDhakaDateTimeParts(input.now);
  const enabled = input.settings.daily_meal_summary_enabled ?? true;
  const targetHour = input.settings.daily_meal_summary_hour ?? 23;
  if (!input.force && (!enabled || dhaka.hour < targetHour)) {
    return [];
  }

  const activeMembers = input.members.filter((m) => m.is_active);
  if (activeMembers.length === 0) return [];

  const dayMeals = input.mealEntries.filter((e) => e.meal_date === dhaka.dateStr && e.is_active);
  const dayGuests = input.guestMealEntries.filter(
    (g) => g.meal_date === dhaka.dateStr && !g.is_voided,
  );

  let totalMessMilli = 0;
  for (const m of dayMeals) {
    totalMessMilli += m.units_milli;
  }
  for (const g of dayGuests) {
    totalMessMilli += g.units_milli;
  }

  const totalMessUnits = (totalMessMilli / 1000).toFixed(2).replace(/\.00$/, '');

  return activeMembers.map((member) => {
    const memberMeals = dayMeals.filter((e) => e.member_id === member.id);
    const memberGuests = dayGuests.filter((g) => g.host_member_id === member.id);
    const b = memberMeals.filter((e) => e.meal_slot === 'breakfast').length;
    const l = memberMeals.filter((e) => e.meal_slot === 'lunch').length;
    const d = memberMeals.filter((e) => e.meal_slot === 'dinner').length;
    const guestCount = memberGuests.length;
    const ownMilli =
      memberMeals.reduce((s, e) => s + e.units_milli, 0) +
      memberGuests.reduce((s, g) => s + g.units_milli, 0);
    const ownUnits = (ownMilli / 1000).toFixed(2).replace(/\.00$/, '');

    return {
      member_id: member.id,
      type: 'daily_meal_summary',
      title: `Daily Meal Summary (${dhaka.dateStr})`,
      body: `You: B:${b} L:${l} D:${d}${guestCount > 0 ? ` + ${guestCount} guest` : ''} (${ownUnits} units). Mess total today: ${totalMessUnits} units.`,
      link: '/meals',
      dedup_key: `daily_meal_summary:${dhaka.dateStr}:${member.id}`,
      metadata: {
        date: dhaka.dateStr,
        breakfast: b,
        lunch: l,
        dinner: d,
        guest_count: guestCount,
        own_units_milli: ownMilli,
        mess_total_units_milli: totalMessMilli,
      },
    };
  });
}

export async function syncAutomatedNotificationsForMember(input: {
  repository: MessRepository;
  memberId: string;
  monthId: string;
  members: Member[];
  settings: MessSettings;
  now?: Date;
}): Promise<number> {
  const prefs = await input.repository.getNotificationPreferences(input.memberId);
  if (!prefs.in_app_enabled) return 0;

  let created = 0;

  if (prefs.bill_reminders_enabled) {
    const [bills, billPayments] = await Promise.all([
      input.repository.listRecurringBills(),
      input.repository.listBillPayments(input.monthId),
    ]);
    const reminders = computeDueBillReminders({
      bills,
      billPayments,
      members: input.members,
      monthId: input.monthId,
      now: input.now,
    }).filter((r) => r.member_id === input.memberId);

    for (const r of reminders) {
      const res = await input.repository.createInAppNotification(r);
      if (res) created += 1;
    }
  }

  if (prefs.daily_meal_summary_enabled) {
    const bundle = await input.repository.getMonthData(input.monthId);
    const summaries = computeDailyMealSummaryNotifications({
      members: input.members,
      mealEntries: bundle.mealEntries,
      guestMealEntries: bundle.guestMealEntries,
      settings: input.settings,
      now: input.now,
    }).filter((s) => s.member_id === input.memberId);

    for (const s of summaries) {
      const res = await input.repository.createInAppNotification(s);
      if (res) created += 1;
    }
  }

  return created;
}
