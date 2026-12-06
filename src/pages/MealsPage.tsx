import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  FieldLabel,
  PageHeader,
  SkeletonRow,
  StatCard,
  Tabs,
  cn,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { getMonthDates } from '@/lib/calendar';
import { normalizeAppError } from '@/lib/errors';
import { loadGuestProfiles } from '@/lib/guestProfiles';
import { formatBdt, formatMealUnits } from '@/lib/money';
import type { MealEntry, MealSlot, Member } from '@/types/domain';

interface ExtraPreset {
  id: string;
  label: string;
  title: string;
  amt: string;
}

interface ExtraPreset {
  id: string;
  label: string;
  bnLabel?: string;
  title: string;
  amt: string;
}

const DEFAULT_EXTRA_PRESETS: ExtraPreset[] = [
  { id: 'dim', label: '🥚 Extra Egg', bnLabel: '🥚 বাড়তি ডিম', title: 'Extra Egg', amt: '10' },
  { id: 'tel', label: '🛢️ Oil / Onion', bnLabel: '🛢️ তেল / পিঁয়াজ', title: 'Oil / Onion', amt: '15' },
  { id: 'vat', label: '🍚 Extra Rice', bnLabel: '🍚 বাড়তি ভাত', title: 'Extra Rice', amt: '15' },
  { id: 'tea', label: '☕ Tea / Snacks', bnLabel: '☕ চা / নাস্তা', title: 'Tea / Snacks', amt: '10' },
];

const EXTRA_PRESETS_KEY = 'messflow_extra_presets_v1';

function loadExtraPresets(): ExtraPreset[] {
  try {
    const raw = window.localStorage.getItem(EXTRA_PRESETS_KEY);
    return raw ? (JSON.parse(raw) as ExtraPreset[]) : DEFAULT_EXTRA_PRESETS;
  } catch {
    return DEFAULT_EXTRA_PRESETS;
  }
}

type MealTab = 'daily' | 'grid' | 'summary';

export function MealsPage({
  activeMonthId,
  members,
}: {
  activeMonthId: string;
  members: Member[];
}) {
  const { repository, currentMember } = useAuth();
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();

  const calendarDays = useMemo(() => getMonthDates(activeMonthId), [activeMonthId]);
  const todayStr = new Date().toISOString().slice(0, 10);
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    calendarDays.some((d) => d.date === todayStr) ? todayStr : (calendarDays[0]?.date ?? `${activeMonthId}-01`),
  );
  const [tab, setTab] = useState<MealTab>('daily');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [extraMemberId, setExtraMemberId] = useState<string>('');
  const [extraTitle, setExtraTitle] = useState<string>('');
  const [extraAmount, setExtraAmount] = useState<string>('');
  const [extraMode, setExtraMode] = useState<'preset' | 'other'>('preset');
  const [extraPresets, setExtraPresets] = useState<ExtraPreset[]>(() => loadExtraPresets());
  const [editingPresets, setEditingPresets] = useState(false);
  const [newPresetTitle, setNewPresetTitle] = useState('');
  const [newPresetAmt, setNewPresetAmt] = useState('');
  const activeGuestProfiles = useMemo(
    () => loadGuestProfiles().filter((g) => g.active),
    [],
  );

  const safeDate = calendarDays.some((d) => d.date === selectedDate)
    ? selectedDate
    : (calendarDays.some((d) => d.date === todayStr)
        ? todayStr
        : (calendarDays[0]?.date ?? `${activeMonthId}-01`));

  const monthQuery = useQuery({
    queryKey: ['month-data', activeMonthId],
    queryFn: () => repository.getMonthData(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const settingsQuery = useQuery({
    queryKey: ['mess-settings'],
    queryFn: () => repository.getSettings(),
    enabled: Boolean(currentMember),
  });

  const extraChargesQuery = useQuery({
    queryKey: ['extra-charges', activeMonthId],
    queryFn: () => repository.listExtraCharges(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const mealMutation = useMutation({
    mutationFn: async (vars: {
      mealDate: string;
      memberId: string;
      slot: MealSlot;
      isActive: boolean;
      unitsMilliOverride?: number;
    }) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.setMealEntry(
        vars.mealDate,
        vars.memberId,
        vars.slot,
        vars.isActive,
        currentMember.id,
        vars.unitsMilliOverride,
      );
    },
    onSuccess: async () => {
      setSaveError(null);
      await queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] });
    },
    onError: (err) => {
      setSaveError(normalizeAppError(err).message);
    },
  });

  const bulkMutation = useMutation({
    mutationFn: async (vars: { mealDate: string; memberId: string; mode: 'all' | 'none' }) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.bulkSetDayMeals(vars.mealDate, vars.memberId, vars.mode, currentMember.id);
    },
    onSuccess: async () => {
      setSaveError(null);
      await queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] });
    },
    onError: (err) => {
      setSaveError(normalizeAppError(err).message);
    },
  });

  const monthData = monthQuery.data;
  const isClosed = monthData?.month.status === 'closed';
  const isSaving = mealMutation.isPending || bulkMutation.isPending;

  const canEditMemberMeals = (memberId: string): boolean => {
    if (!currentMember || isClosed) return false;
    if (currentMember.role === 'admin' || currentMember.role === 'manager') return true;
    if (currentMember.role === 'member') {
      const selfEditAllowed = settingsQuery.data?.member_self_meal_edit ?? true;
      return selfEditAllowed && currentMember.id === memberId;
    }
    return false;
  };

  // Lookup map: `${memberId}:${date}:${slot}` -> MealEntry
  const entryMap = useMemo(() => {
    const map = new Map<string, MealEntry>();
    for (const entry of monthData?.mealEntries ?? []) {
      map.set(`${entry.member_id}:${entry.meal_date}:${entry.meal_slot}`, entry);
    }
    return map;
  }, [monthData?.mealEntries]);

  // Display active members + any inactive members who have recorded meals/guests in this month
  const displayMembers = useMemo(() => {
    const idsWithData = new Set<string>();
    for (const e of monthData?.mealEntries ?? []) {
      if (e.is_active) idsWithData.add(e.member_id);
    }
    for (const g of monthData?.guestMealEntries ?? []) {
      if (!g.is_voided) idsWithData.add(g.host_member_id);
    }
    return members.filter((m) => m.is_active || idsWithData.has(m.id));
  }, [members, monthData?.mealEntries, monthData?.guestMealEntries]);

  const activeGuests = useMemo(
    () => (monthData?.guestMealEntries ?? []).filter((g) => !g.is_voided),
    [monthData?.guestMealEntries],
  );

  // Compute totals cleanly
  const summary = useMemo(() => {
    const perMember = displayMembers.map((m) => {
      let breakfastMilli = 0;
      let lunchMilli = 0;
      let dinnerMilli = 0;
      for (const e of monthData?.mealEntries ?? []) {
        if (e.member_id !== m.id || !e.is_active) continue;
        if (e.meal_slot === 'breakfast') breakfastMilli += e.units_milli;
        else if (e.meal_slot === 'lunch') lunchMilli += e.units_milli;
        else if (e.meal_slot === 'dinner') dinnerMilli += e.units_milli;
      }
      const ownMilli = breakfastMilli + lunchMilli + dinnerMilli;
      const guestMilli = activeGuests
        .filter((g) => g.host_member_id === m.id)
        .reduce((acc, g) => acc + g.units_milli, 0);

      return {
        member: m,
        breakfastMilli,
        lunchMilli,
        dinnerMilli,
        ownMilli,
        guestMilli,
        combinedMilli: ownMilli + guestMilli,
      };
    });

    const totalRegularMilli = perMember.reduce((acc, r) => acc + r.ownMilli, 0);
    const totalGuestMilli = perMember.reduce((acc, r) => acc + r.guestMilli, 0);

    const dateRows = calendarDays.map((day) => {
      let regularMilli = 0;
      let bCount = 0;
      let lCount = 0;
      let dCount = 0;
      for (const m of displayMembers) {
        const b = entryMap.get(`${m.id}:${day.date}:breakfast`);
        const l = entryMap.get(`${m.id}:${day.date}:lunch`);
        const d = entryMap.get(`${m.id}:${day.date}:dinner`);
        if (b?.is_active) {
          regularMilli += b.units_milli;
          bCount += 1;
        }
        if (l?.is_active) {
          regularMilli += l.units_milli;
          lCount += 1;
        }
        if (d?.is_active) {
          regularMilli += d.units_milli;
          dCount += 1;
        }
      }
      const guestMilli = activeGuests
        .filter((g) => g.meal_date === day.date)
        .reduce((acc, g) => acc + g.units_milli, 0);

      return {
        date: day.date,
        weekday: day.weekday,
        bCount,
        lCount,
        dCount,
        regularMilli,
        guestMilli,
        totalMilli: regularMilli + guestMilli,
      };
    });

    return {
      perMember,
      totalRegularMilli,
      totalGuestMilli,
      totalCombinedMilli: totalRegularMilli + totalGuestMilli,
      dateRows,
    };
  }, [displayMembers, monthData?.mealEntries, activeGuests, calendarDays, entryMap]);

  const selectedDayMeta = calendarDays.find((d) => d.date === safeDate);
  const selectedDayGuests = activeGuests.filter((g) => g.meal_date === safeDate);
  const selectedDateIdx = calendarDays.findIndex((d) => d.date === safeDate);

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Daily Meals', 'দৈনিক মিল')}
        subtitle={`${activeMonthId} · ${calendarDays.length} ${t('calendar days · Breakfast, Lunch & Dinner', 'দিন · সকাল, দুপুর ও রাতের খাবার')}`}
        badge={
          <div className="flex items-center gap-1.5">
            <Badge tone={isClosed ? 'slate' : 'emerald'}>
              {isClosed ? t('Month Closed (Read-only)', 'মাস ক্লোজড') : t('Open Month', 'চলতি মাস')}
            </Badge>
            <Badge tone={isSaving ? 'amber' : 'teal'}>
              {isSaving ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {t('Saving...', 'সেভ হচ্ছে...')}
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3 w-3" />
                  {t('Saved', 'সেভ হয়েছে')}
                </>
              )}
            </Badge>
          </div>
        }
      />

      {isClosed && (
        <AlertBanner
          tone="warning"
          title="Historical Month Locked"
          description="This accounting month is closed. Meal records are preserved in read-only mode."
        />
      )}

      {saveError && (
        <AlertBanner tone="error" title="Meal update failed" description={saveError} />
      )}

      {currentMember &&
        !currentMember.is_active &&
        currentMember.role !== 'admin' &&
        currentMember.role !== 'manager' &&
        (!currentMember.inactive_reason ||
          currentMember.inactive_reason === 'meals_only' ||
          currentMember.inactive_reason === 'all_facilities') && (
          <AlertBanner
            tone="warning"
            title={t('Meal Facility Paused (0 Active Meals)', 'মিল সুবিধা সাময়িকভাবে বন্ধ (০টি মিল)')}
            description={t(
              'Your account is currently marked inactive for meals. Meal entries and meal-related community updates are paused until an administrator reactivates your meal status.',
              'আপনার অ্যাকাউন্টটি খাবারের জন্য ইনঅ্যাক্টিভ করা হয়েছে। অ্যাডমিন পুনরায় অ্যাক্টিভ না করা পর্যন্ত আপনার মিল হিসাব ০ দেখাবে এবং খাবার সংক্রান্ত কমিউনিটি আপডেট বন্ধ থাকবে।',
            )}
          />
        )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <StatCard
          label={t('Regular Member Meals', 'মেম্বারদের নিয়মিত মিল')}
          value={formatMealUnits(summary.totalRegularMilli)}
          hint={t('Sum of active Breakfast, Lunch & Dinner', 'সকাল, দুপুর ও রাতের মোট মিল')}
          icon={<CalendarDays className="h-4 w-4" />}
        />
        <StatCard
          label={t('Hosted Guest Meals', 'গেস্ট মিল')}
          value={formatMealUnits(summary.totalGuestMilli)}
          hint={t('Separately tracked & charged to host', 'আলাদাভাবে হোস্টের হিসাবে যোগ হয়')}
          icon={<UserPlus className="h-4 w-4" />}
        />
        <StatCard
          label={t('Total Mess Meal Units', 'মোট মেস মিল ইউনিট')}
          value={formatMealUnits(summary.totalCombinedMilli)}
          hint={t('Regular + Guest units for mill rate', 'মিল রেটের জন্য মোট ইউনিট')}
          highlighted
        />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: 'daily', label: 'Daily Entry' },
          { id: 'grid', label: 'Monthly Grid' },
          { id: 'summary', label: 'Date-Wise & Monthly Reports' },
        ]}
      />

      {monthQuery.isLoading ? (
        <Card className="p-5">
          <SkeletonRow rows={5} />
        </Card>
      ) : tab === 'daily' ? (
        <div className="space-y-4">
          {/* Date Selector Bar */}
          <Card className="p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="w-full sm:max-w-sm">
                <FieldLabel htmlFor="daily-date-select" label="Meal Date & Weekday">
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={selectedDateIdx <= 0}
                      aria-label="Previous day"
                      onClick={() =>
                        selectedDateIdx > 0 && setSelectedDate(calendarDays[selectedDateIdx - 1].date)
                      }
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <select
                      id="daily-date-select"
                      value={safeDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="min-h-10 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium focus:border-teal-600 focus:outline-none"
                    >
                      {calendarDays.map((d) => (
                        <option key={d.date} value={d.date}>
                          {d.date} ({d.weekday})
                        </option>
                      ))}
                    </select>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={selectedDateIdx < 0 || selectedDateIdx >= calendarDays.length - 1}
                      aria-label="Next day"
                      onClick={() =>
                        selectedDateIdx < calendarDays.length - 1 &&
                        setSelectedDate(calendarDays[selectedDateIdx + 1].date)
                      }
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                    {calendarDays.some((d) => d.date === todayStr) && safeDate !== todayStr && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setSelectedDate(todayStr)}
                      >
                        Today
                      </Button>
                    )}
                  </div>
                </FieldLabel>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-1.5 font-medium text-slate-700">
                  {selectedDayMeta?.weekday} · Regular:{' '}
                  <strong className="font-mono-num text-[#762BFF]">
                    {formatMealUnits(
                      (monthData?.mealEntries ?? [])
                        .filter((e) => e.meal_date === safeDate && e.is_active)
                        .reduce((acc, e) => acc + e.units_milli, 0),
                    )}
                  </strong>
                  {' · '}Guest:{' '}
                  <strong className="font-mono-num text-slate-900">
                    {formatMealUnits(selectedDayGuests.reduce((acc, g) => acc + g.units_milli, 0))}
                  </strong>
                </span>
              </div>
            </div>
          </Card>

          {/* Member-Wise Meal Controls */}
          {displayMembers.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-5 w-5" />}
              title="No active members"
              description="Activate or add members in the Members screen to track daily meals."
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {displayMembers.map((member, mIdx) => {
                const editable = canEditMemberMeals(member.id);
                const bEntry = entryMap.get(`${member.id}:${safeDate}:breakfast`);
                const lEntry = entryMap.get(`${member.id}:${safeDate}:lunch`);
                const dEntry = entryMap.get(`${member.id}:${safeDate}:dinner`);
                const bActive = Boolean(bEntry?.is_active);
                const lActive = Boolean(lEntry?.is_active);
                const dActive = Boolean(dEntry?.is_active);
                const dayMilli =
                  (bActive ? (bEntry?.units_milli ?? 1000) : 0) +
                  (lActive ? (lEntry?.units_milli ?? 1000) : 0) +
                  (dActive ? (dEntry?.units_milli ?? 1000) : 0);
                const avatarTones = [
                  'bg-violet-100 text-violet-700',
                  'bg-blue-100 text-blue-700',
                  'bg-emerald-100 text-emerald-700',
                  'bg-amber-100 text-amber-800',
                ];

                return (
                  <Card
                    key={member.id}
                    className={cn(
                      'p-4 transition-all',
                      dayMilli > 0
                        ? 'border-emerald-200/80 shadow-xs'
                        : 'border-slate-200/80',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        {member.avatar_url ? (
                          <img
                            src={member.avatar_url}
                            alt={member.display_name}
                            className="h-9 w-9 shrink-0 rounded-full object-cover ring-2 ring-violet-200"
                          />
                        ) : (
                          <div
                            className={cn(
                              'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold',
                              avatarTones[mIdx % avatarTones.length],
                            )}
                          >
                            {member.display_name.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h2 className="truncate text-sm font-bold text-slate-900 sm:text-base">
                              {member.display_name}
                            </h2>
                            {!member.is_active && <Badge tone="amber">Inactive</Badge>}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <span
                              className={cn(
                                'font-mono-num inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold',
                                dayMilli > 0
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-500',
                              )}
                            >
                              {formatMealUnits(dayMilli)} units today
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 gap-1.5">
                        <button
                          type="button"
                          disabled={!editable || isSaving}
                          onClick={() =>
                            bulkMutation.mutate({
                              mealDate: safeDate,
                              memberId: member.id,
                              mode: 'all',
                            })
                          }
                          className="cursor-pointer rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[11px] font-semibold text-violet-800 transition-colors hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          All Meals
                        </button>
                        <button
                          type="button"
                          disabled={!editable || isSaving}
                          onClick={() =>
                            bulkMutation.mutate({
                              mealDate: safeDate,
                              memberId: member.id,
                              mode: 'none',
                            })
                          }
                          className="cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          No Meals
                        </button>
                      </div>
                    </div>

                    <div className="mt-3.5 grid grid-cols-3 gap-2">
                      {(
                        [
                          {
                            slot: 'breakfast',
                            label: 'Breakfast',
                            emoji: '🌅',
                            active: bActive,
                            units: bEntry?.units_milli ?? 1000,
                          },
                          {
                            slot: 'lunch',
                            label: 'Lunch',
                            emoji: '🍛',
                            active: lActive,
                            units: lEntry?.units_milli ?? 1000,
                          },
                          {
                            slot: 'dinner',
                            label: 'Dinner',
                            emoji: '🌙',
                            active: dActive,
                            units: dEntry?.units_milli ?? 1000,
                          },
                        ] as const
                      ).map((item) => (
                        <div key={item.slot} className="flex flex-col gap-1">
                          <button
                            type="button"
                            disabled={!editable || isSaving}
                            aria-pressed={item.active}
                            aria-label={`${member.display_name} ${item.label}`}
                            onClick={() =>
                              mealMutation.mutate({
                                mealDate: safeDate,
                                memberId: member.id,
                                slot: item.slot,
                                isActive: !item.active,
                                unitsMilliOverride: !item.active ? 1000 : undefined,
                              })
                            }
                            className={cn(
                              'flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-xl border px-2 py-2 text-xs font-semibold transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50',
                              item.active
                                ? 'border-emerald-500/80 bg-emerald-50/90 text-emerald-900 shadow-xs ring-1 ring-emerald-500/20'
                                : 'border-slate-200 bg-slate-50/80 text-slate-600 hover:border-violet-300 hover:bg-violet-50/50 hover:text-slate-900',
                            )}
                          >
                            <div className="flex items-center gap-1">
                              <span className="text-sm">{item.emoji}</span>
                              <span>{item.label}</span>
                            </div>
                            <span
                              className={cn(
                                'mt-1 rounded-full px-2 py-0.5 text-[10px] font-bold',
                                item.active
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-200/80 text-slate-500',
                              )}
                            >
                              {item.active ? 'ON' : 'OFF'}
                            </span>
                          </button>
                        </div>
                      ))}
                    </div>

                    {(() => {
                      const memberDayGuests = selectedDayGuests.filter(
                        (g) =>
                          g.host_member_id === member.id &&
                          !activeGuestProfiles.some(
                            (ap) =>
                              ap.host_member_id === g.host_member_id &&
                              ap.guest_name.toLowerCase() === g.guest_name.toLowerCase(),
                          ),
                      );
                      if (memberDayGuests.length === 0) return null;
                      return (
                        <div className="mt-3 space-y-2 rounded-xl border border-[#DFCFFF] bg-[#F3EAFF]/55 p-2.5">
                          <p className="text-[11px] font-bold text-[#762BFF]">
                            Guest Meals under {member.display_name}
                          </p>
                          {memberDayGuests.map((g) => {
                            const isHalf = g.units_milli === 500;
                            const isFull = g.units_milli === 1000;
                            return (
                              <div
                                key={g.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs shadow-2xs ring-1 ring-[#E5EAF3]"
                              >
                                <div className="min-w-0">
                                  <span className="font-bold text-[#17213A]">{g.guest_name}</span>
                                  <span className="ml-1.5 rounded bg-[#EDE2FF] px-1.5 py-0.5 text-[10px] font-semibold capitalize text-[#762BFF]">
                                    {g.meal_slot}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={!editable || isSaving}
                                    onClick={async () => {
                                      if (!currentMember) return;
                                      await repository.updateGuestMeal(
                                        {
                                          id: g.id,
                                          host_member_id: g.host_member_id,
                                          guest_name: g.guest_name,
                                          meal_date: g.meal_date,
                                          meal_slot: g.meal_slot,
                                          units_milli: 1000,
                                          notes: g.notes,
                                          reason: 'Set Full Meal',
                                        },
                                        currentMember.id,
                                      );
                                      await queryClient.invalidateQueries({
                                        queryKey: ['month-data', activeMonthId],
                                      });
                                    }}
                                    className={cn(
                                      'rounded-md px-2 py-0.5 text-[11px] font-bold transition-colors',
                                      isFull
                                        ? 'bg-[#762BFF] text-white'
                                        : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100',
                                    )}
                                  >
                                    Full (1.0)
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!editable || isSaving}
                                    onClick={async () => {
                                      if (!currentMember) return;
                                      await repository.updateGuestMeal(
                                        {
                                          id: g.id,
                                          host_member_id: g.host_member_id,
                                          guest_name: g.guest_name,
                                          meal_date: g.meal_date,
                                          meal_slot: g.meal_slot,
                                          units_milli: 500,
                                          notes: g.notes,
                                          reason: 'Set Half Meal',
                                        },
                                        currentMember.id,
                                      );
                                      await queryClient.invalidateQueries({
                                        queryKey: ['month-data', activeMonthId],
                                      });
                                    }}
                                    className={cn(
                                      'rounded-md px-2 py-0.5 text-[11px] font-bold transition-colors',
                                      isHalf
                                        ? 'bg-[#762BFF] text-white'
                                        : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100',
                                    )}
                                  >
                                    Half (0.5)
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </Card>
                );
              })}
            </div>
          )}

          {/* Temporary Guests (added from Guest Meals section) */}
          {activeGuestProfiles.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#17213A]">
                  Temporary Guests ({activeGuestProfiles.length})
                </h2>
                <span className="text-xs text-[#71819F]">
                  Charged to host member · Remove from Guest Meals when they leave
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                {activeGuestProfiles.map((gp) => {
                  const hostName =
                    members.find((m) => m.id === gp.host_member_id)?.display_name ?? 'Host';
                  const editable = canEditMemberMeals(gp.host_member_id);
                  const guestSlots = selectedDayGuests.filter(
                    (g) =>
                      g.host_member_id === gp.host_member_id &&
                      g.guest_name.toLowerCase() === gp.guest_name.toLowerCase(),
                  );
                  const dayMilli = guestSlots.reduce((s, g) => s + g.units_milli, 0);

                  return (
                    <Card key={gp.id} className="border-[#DFCFFF] bg-[#F3EAFF]/35 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-semibold text-[#17213A]">
                              {gp.guest_name}
                            </h3>
                            <Badge tone="indigo">Guest of {hostName}</Badge>
                          </div>
                          <p className="text-xs text-[#71819F]">
                            Date units:{' '}
                            <span className="font-mono-num font-semibold text-[#17213A]">
                              {formatMealUnits(dayMilli)}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2">
                        {(['breakfast', 'lunch', 'dinner'] as const).map((slot) => {
                          const existing = guestSlots.find((g) => g.meal_slot === slot);
                          const isActive = Boolean(existing);
                          const setGuestSlot = async (nextActive: boolean) => {
                            if (!currentMember) return;
                            if (!nextActive && existing) {
                              await repository.voidGuestMeal(existing.id, 'Meal off', currentMember.id);
                            } else if (nextActive && !existing) {
                              await repository.addGuestMeal(
                                {
                                  host_member_id: gp.host_member_id,
                                  guest_name: gp.guest_name,
                                  meal_date: safeDate,
                                  meal_slot: slot,
                                  units_milli: 1000,
                                },
                                currentMember.id,
                              );
                            }
                            await queryClient.invalidateQueries({
                              queryKey: ['month-data', activeMonthId],
                            });
                          };

                          return (
                            <button
                              key={slot}
                              type="button"
                              disabled={!editable || isSaving}
                              onClick={() => void setGuestSlot(!isActive)}
                              className={cn(
                                'flex min-h-12 flex-col items-center justify-center rounded-xl border text-xs font-semibold capitalize transition-colors disabled:opacity-50',
                                isActive
                                  ? 'border-[#762BFF] bg-[#EDE2FF] text-[#17213A]'
                                  : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300',
                              )}
                            >
                              <span>{slot}</span>
                              <span className="mt-0.5 text-[10px]">
                                {isActive ? 'ON' : 'OFF'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>
          )}

          {/* Extra Item Charges (Egg / Oil / Onion / etc.) */}
          <Card className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#17213A]">
                  {t('Extra Item Charges', 'এক্সট্রা আইটেম চার্জ')}
                </h2>
                <p className="text-xs text-[#71819F]">
                  {t(
                    'Personal extra items from the mess kitchen are billed directly to that member and reduce shared food cost.',
                    'মেসের কিচেন থেকে নেওয়া ব্যক্তিগত বাড়তি আইটেম সরাসরি সেই মেম্বারের হিসাবে যোগ হবে এবং সবার শেয়ার্ড ফুড খরচ থেকে বাদ যাবে।',
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {(currentMember?.role === 'admin' || currentMember?.role === 'manager') &&
                  !isClosed && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setEditingPresets((v) => !v)}
                    >
                      {editingPresets ? 'Done Editing Prices' : 'Edit Preset Prices'}
                    </Button>
                  )}
                <Badge tone="indigo">
                  {(extraChargesQuery.data ?? []).length} entries
                </Badge>
              </div>
            </div>

            {editingPresets && (
              <div className="space-y-2.5 rounded-xl border border-[#DFCFFF] bg-[#F3EAFF]/45 p-3.5 text-xs">
                <p className="font-bold text-[#17213A]">Customize Quick Preset Prices</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {extraPresets.map((p) => (
                    <div key={p.id} className="flex items-center gap-1.5 rounded-lg bg-white p-2 ring-1 ring-[#E5EAF3]">
                      <input
                        value={p.title}
                        onChange={(e) => {
                          const next = extraPresets.map((item) =>
                            item.id === p.id
                              ? { ...item, title: e.target.value, label: e.target.value }
                              : item,
                          );
                          setExtraPresets(next);
                          window.localStorage.setItem(EXTRA_PRESETS_KEY, JSON.stringify(next));
                        }}
                        className="min-w-0 flex-1 rounded border border-slate-200 px-2 py-1 text-xs"
                      />
                      <input
                        type="number"
                        min="1"
                        value={p.amt}
                        onChange={(e) => {
                          const next = extraPresets.map((item) =>
                            item.id === p.id ? { ...item, amt: e.target.value } : item,
                          );
                          setExtraPresets(next);
                          window.localStorage.setItem(EXTRA_PRESETS_KEY, JSON.stringify(next));
                        }}
                        className="font-mono-num w-16 rounded border border-slate-200 px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = extraPresets.filter((item) => item.id !== p.id);
                          setExtraPresets(next);
                          window.localStorage.setItem(EXTRA_PRESETS_KEY, JSON.stringify(next));
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <input
                    value={newPresetTitle}
                    onChange={(e) => setNewPresetTitle(e.target.value)}
                    placeholder="New item name (e.g. Milk)"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                  />
                  <input
                    type="number"
                    min="1"
                    value={newPresetAmt}
                    onChange={(e) => setNewPresetAmt(e.target.value)}
                    placeholder="Price (BDT)"
                    className="font-mono-num w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                  />
                  <Button
                    size="sm"
                    type="button"
                    onClick={() => {
                      if (!newPresetTitle.trim() || !newPresetAmt.trim()) return;
                      const next = [
                        ...extraPresets,
                        {
                          id: `${Date.now()}`,
                          label: newPresetTitle.trim(),
                          title: newPresetTitle.trim(),
                          amt: newPresetAmt.trim(),
                        },
                      ];
                      setExtraPresets(next);
                      window.localStorage.setItem(EXTRA_PRESETS_KEY, JSON.stringify(next));
                      setNewPresetTitle('');
                      setNewPresetAmt('');
                    }}
                  >
                    + Add Preset
                  </Button>
                </div>
              </div>
            )}

            {currentMember && currentMember.role !== 'viewer' && !isClosed && (() => {
              const isPrivileged =
                currentMember.role === 'admin' || currentMember.role === 'manager';
              const lockPresetInputs = !isPrivileged && extraMode === 'preset';
              const targetMemberId = isPrivileged
                ? extraMemberId || displayMembers[0]?.id || currentMember.id
                : currentMember.id;

              return (
              <div className="space-y-3 rounded-xl border border-[#E5EAF3] bg-[#F3F5FB]/60 p-3.5">
                <div className="flex flex-wrap gap-1.5">
                  {extraPresets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setExtraMode('preset');
                        setExtraTitle(p.title);
                        setExtraAmount(p.amt);
                      }}
                      className={cn(
                        'rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                        extraMode === 'preset' && extraTitle === p.title
                          ? 'bg-[#762BFF] text-white'
                          : 'border border-[#E5EAF3] bg-white text-[#17213A] hover:border-[#762BFF]/40 hover:bg-[#EDE2FF]',
                      )}
                    >
                      {lang === 'bn' ? (p.bnLabel ?? p.label) : p.label} (৳{p.amt})
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setExtraMode('other');
                      setExtraTitle('');
                      setExtraAmount('');
                    }}
                    className={cn(
                      'rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                      extraMode === 'other'
                        ? 'bg-[#762BFF] text-white'
                        : 'border border-[#E5EAF3] bg-white text-[#17213A] hover:border-[#762BFF]/40 hover:bg-[#EDE2FF]',
                    )}
                  >
                    ✏️ Other (Custom)
                  </button>
                </div>

                <form
                  className="grid grid-cols-1 gap-2.5 sm:grid-cols-4"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!currentMember) return;
                    const paisa = Math.round(Number.parseFloat(extraAmount) * 100);
                    if (!targetMemberId || !extraTitle.trim() || !Number.isFinite(paisa) || paisa <= 0) {
                      return;
                    }
                    await repository.addExtraCharge(
                      {
                        member_id: targetMemberId,
                        charge_date: safeDate,
                        title: extraTitle.trim(),
                        amount_paisa: paisa,
                      },
                      currentMember.id,
                    );
                    setExtraTitle('');
                    setExtraAmount('');
                    await Promise.all([
                      queryClient.invalidateQueries({ queryKey: ['extra-charges', activeMonthId] }),
                      queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] }),
                    ]);
                  }}
                >
                  {isPrivileged ? (
                    <select
                      aria-label="Extra charge member"
                      value={targetMemberId}
                      onChange={(e) => setExtraMemberId(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                    >
                      {displayMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.display_name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700">
                      {currentMember.display_name}
                    </div>
                  )}
                  <input
                    value={extraTitle}
                    readOnly={lockPresetInputs}
                    onChange={(e) => setExtraTitle(e.target.value)}
                    placeholder={
                      extraMode === 'other'
                        ? 'Other item name...'
                        : lockPresetInputs
                          ? 'Select a preset above'
                          : t('Item (e.g., Extra Egg)', 'আইটেম (যেমন: বাড়তি ডিম)')
                    }
                    className={cn(
                      'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs',
                      lockPresetInputs && 'cursor-not-allowed opacity-80',
                    )}
                  />
                  <input
                    type="number"
                    min="1"
                    step="0.5"
                    value={extraAmount}
                    readOnly={lockPresetInputs}
                    onChange={(e) => setExtraAmount(e.target.value)}
                    placeholder={lockPresetInputs ? 'Fixed rate' : 'Amount (BDT)'}
                    className={cn(
                      'font-mono-num rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs',
                      lockPresetInputs && 'cursor-not-allowed opacity-80',
                    )}
                  />
                  <Button type="submit" size="sm">
                    <Plus className="h-3.5 w-3.5" />
                    Add Extra Charge
                  </Button>
                </form>
              </div>
              );
            })()}

            {(extraChargesQuery.data ?? []).length > 0 && (
              <div className="space-y-1.5">
                {(extraChargesQuery.data ?? []).map((ch) => {
                  const mName = members.find((m) => m.id === ch.member_id)?.display_name ?? 'Member';
                  return (
                    <div
                      key={ch.id}
                      className="flex items-center justify-between rounded-xl border border-[#E5EAF3] bg-white px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-bold text-[#17213A]">{mName}</span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="font-medium text-slate-700">{ch.title}</span>
                        <span className="ml-2 text-[11px] text-slate-400">{ch.charge_date}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num font-bold text-[#762BFF]">
                          {formatBdt(ch.amount_paisa)}
                        </span>
                        {(currentMember?.role === 'admin' || currentMember?.role === 'manager') &&
                          !isClosed && (
                            <button
                              type="button"
                              aria-label={`Remove ${ch.title}`}
                              onClick={async () => {
                                if (!currentMember) return;
                                await repository.deleteExtraCharge(ch.id, currentMember.id);
                                await Promise.all([
                                  queryClient.invalidateQueries({
                                    queryKey: ['extra-charges', activeMonthId],
                                  }),
                                  queryClient.invalidateQueries({
                                    queryKey: ['month-data', activeMonthId],
                                  }),
                                ]);
                              }}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      ) : tab === 'grid' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Date</th>
                  {displayMembers.map((m) => (
                    <th key={m.id} className="px-3 py-2.5 text-center font-semibold">
                      {m.display_name}
                      <span className="block text-[10px] font-normal text-slate-400">B · L · D</span>
                    </th>
                  ))}
                  <th className="px-4 py-2.5 text-right font-semibold">Regular</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Guest</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {calendarDays.map((day) => {
                  let regMilli = 0;
                  for (const m of displayMembers) {
                    for (const slot of ['breakfast', 'lunch', 'dinner'] as const) {
                      const e = entryMap.get(`${m.id}:${day.date}:${slot}`);
                      if (e?.is_active) regMilli += e.units_milli;
                    }
                  }
                  const guestMilli = activeGuests
                    .filter((g) => g.meal_date === day.date)
                    .reduce((acc, g) => acc + g.units_milli, 0);

                  return (
                    <tr
                      key={day.date}
                      className={cn(
                        day.isWeekend
                          ? 'bg-slate-50/60 dark:bg-[#192235]'
                          : 'bg-white dark:bg-[#151C2C]',
                      )}
                    >
                      <td className="whitespace-nowrap px-4 py-2 font-medium text-slate-800">
                        <span className="font-mono-num">{day.date.slice(8)}</span>{' '}
                        <span className="text-slate-400">{day.shortWeekday}</span>
                      </td>
                      {displayMembers.map((m) => {
                        const editable = canEditMemberMeals(m.id);
                        return (
                          <td key={m.id} className="px-2 py-1.5">
                            <div className="flex items-center justify-center gap-1">
                              {(
                                [
                                  ['breakfast', 'B'],
                                  ['lunch', 'L'],
                                  ['dinner', 'D'],
                                ] as const
                              ).map(([slot, short]) => {
                                const on = Boolean(entryMap.get(`${m.id}:${day.date}:${slot}`)?.is_active);
                                return (
                                  <button
                                    key={slot}
                                    type="button"
                                    disabled={!editable}
                                    aria-label={`Grid ${m.display_name} ${day.date} ${slot}`}
                                    onClick={() =>
                                      mealMutation.mutate({
                                        mealDate: day.date,
                                        memberId: m.id,
                                        slot,
                                        isActive: !on,
                                      })
                                    }
                                    className={cn(
                                      'h-7 w-7 rounded-md border text-[11px] font-semibold transition-colors disabled:opacity-50',
                                      on
                                        ? 'border-teal-600 bg-teal-600 text-white'
                                        : 'border-slate-200 bg-white text-slate-400 hover:border-slate-300',
                                    )}
                                  >
                                    {short}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                        );
                      })}
                      <td className="font-mono-num px-4 py-2 text-right font-semibold">
                        {formatMealUnits(regMilli)}
                      </td>
                      <td className="font-mono-num px-4 py-2 text-right text-amber-700">
                        {formatMealUnits(guestMilli)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
                <tr>
                  <td className="px-4 py-2.5">Monthly Regular</td>
                  {summary.perMember.map((r) => (
                    <td key={r.member.id} className="font-mono-num px-3 py-2.5 text-center">
                      {formatMealUnits(r.ownMilli)}
                    </td>
                  ))}
                  <td className="font-mono-num px-4 py-2.5 text-right">
                    {formatMealUnits(summary.totalRegularMilli)}
                  </td>
                  <td className="font-mono-num px-4 py-2.5 text-right text-amber-700">
                    {formatMealUnits(summary.totalGuestMilli)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      ) : (
        <div className="space-y-5">
          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">
              Monthly Member Meal Summary ({activeMonthId})
            </h2>
            <ResponsiveTable
              rows={summary.perMember}
              keyExtractor={(r) => r.member.id}
              columns={[
                {
                  key: 'name',
                  header: 'Member',
                  render: (r) => <span className="font-semibold text-slate-900">{r.member.display_name}</span>,
                },
                {
                  key: 'b',
                  header: 'Breakfast',
                  align: 'right',
                  render: (r) => <span className="font-mono-num">{formatMealUnits(r.breakfastMilli)}</span>,
                },
                {
                  key: 'l',
                  header: 'Lunch',
                  align: 'right',
                  render: (r) => <span className="font-mono-num">{formatMealUnits(r.lunchMilli)}</span>,
                },
                {
                  key: 'd',
                  header: 'Dinner',
                  align: 'right',
                  render: (r) => <span className="font-mono-num">{formatMealUnits(r.dinnerMilli)}</span>,
                },
                {
                  key: 'own',
                  header: 'Own Regular',
                  align: 'right',
                  render: (r) => <span className="font-mono-num font-semibold">{formatMealUnits(r.ownMilli)}</span>,
                },
                {
                  key: 'guest',
                  header: 'Hosted Guests',
                  align: 'right',
                  render: (r) => (
                    <span className="font-mono-num text-amber-800">{formatMealUnits(r.guestMilli)}</span>
                  ),
                },
                {
                  key: 'combined',
                  header: 'Total Charged',
                  align: 'right',
                  render: (r) => (
                    <span className="font-mono-num font-bold text-teal-800">
                      {formatMealUnits(r.combinedMilli)}
                    </span>
                  ),
                },
              ]}
            />
          </Card>

          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">
              Date-Wise Meal Report ({activeMonthId})
            </h2>
            <ResponsiveTable
              rows={summary.dateRows}
              keyExtractor={(r) => r.date}
              columns={[
                {
                  key: 'date',
                  header: 'Date',
                  render: (r) => (
                    <span className="text-xs font-medium text-slate-800">
                      <span className="font-mono-num">{r.date}</span> · {r.weekday.slice(0, 3)}
                    </span>
                  ),
                },
                {
                  key: 'bld',
                  header: 'B / L / D Active',
                  align: 'right',
                  render: (r) => (
                    <span className="font-mono-num text-xs text-slate-600">
                      {r.bCount} / {r.lCount} / {r.dCount}
                    </span>
                  ),
                },
                {
                  key: 'reg',
                  header: 'Regular Units',
                  align: 'right',
                  render: (r) => <span className="font-mono-num">{formatMealUnits(r.regularMilli)}</span>,
                },
                {
                  key: 'gst',
                  header: 'Guest Units',
                  align: 'right',
                  render: (r) => (
                    <span className="font-mono-num text-amber-700">{formatMealUnits(r.guestMilli)}</span>
                  ),
                },
                {
                  key: 'tot',
                  header: 'Day Total',
                  align: 'right',
                  render: (r) => (
                    <span className="font-mono-num font-semibold text-slate-900">
                      {formatMealUnits(r.totalMilli)}
                    </span>
                  ),
                },
              ]}
            />
          </Card>
        </div>
      )}
    </div>
  );
}
