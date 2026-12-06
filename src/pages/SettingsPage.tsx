import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Ban, Check, Download, Pencil, Plus, RotateCcw, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  FieldLabel,
  PageHeader,
  Tabs,
} from '@/components/ui/Primitives';
import type { RecurringBill } from '@/types/domain';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { normalizeAppError } from '@/lib/errors';
import { checkSupabaseConnectivity, type ConnectivityReport } from '@/lib/health';

const BILL_PRESETS = [
  'Home Rent',
  'Electricity Bill',
  'WiFi Bill',
  'Panir Bill',
  'Gas Bill',
  'Bua / Maid',
  'Others',
] as const;

export function SettingsPage() {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'bills' | 'rules' | 'sheets' | 'audit'>('bills');
  const [billTitle, setBillTitle] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  const [archiveBillTarget, setArchiveBillTarget] = useState<RecurringBill | null>(null);
  const [permanentDeleteBillTarget, setPermanentDeleteBillTarget] = useState<RecurringBill | null>(null);
  const currentMonthId = new Date().toISOString().slice(0, 7);
  const [billDueDate, setBillDueDate] = useState(`${currentMonthId}-10`);
  const [messName, setMessName] = useState('MESSFLOW');
  const [bWeight, setBWeight] = useState('1.0');
  const [lWeight, setLWeight] = useState('1.0');
  const [dWeight, setDWeight] = useState('1.0');
  const [hhRule, setHhRule] = useState<'equal_active' | 'meal_proportional'>('equal_active');
  const [selfEdit, setSelfEdit] = useState(true);
  const [targetRate, setTargetRate] = useState('');
  const [sheetId, setSheetId] = useState('');
  const [editWindowMins, setEditWindowMins] = useState('5');
  const [dailySummaryEnabled, setDailySummaryEnabled] = useState(true);
  const [dailySummaryHour, setDailySummaryHour] = useState('23');
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [healthReport, setHealthReport] = useState<ConnectivityReport | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const settingsQuery = useQuery({
    queryKey: ['mess-settings'],
    queryFn: () => repository.getSettings(),
    enabled: Boolean(currentMember),
  });

  const auditQuery = useQuery({
    queryKey: ['audit-logs'],
    queryFn: () => repository.listAuditLogs(40),
    enabled: Boolean(currentMember),
  });

  const billsQuery = useQuery({
    queryKey: ['recurring-bills'],
    queryFn: () => repository.listRecurringBills(),
    enabled: Boolean(currentMember),
  });

  const membersQuery = useQuery({
    queryKey: ['members'],
    queryFn: () => repository.listMembers(),
    enabled: Boolean(currentMember),
  });

  const billPaymentsQuery = useQuery({
    queryKey: ['bill-payments', currentMonthId],
    queryFn: () => repository.listBillPayments(currentMonthId),
    enabled: Boolean(currentMember),
  });

  const allMembers = membersQuery.data ?? [];
  const billPayments = billPaymentsQuery.data ?? [];

  useEffect(() => {
    const s = settingsQuery.data;
    if (!s) return;
    setMessName(s.mess_name);
    setBWeight(String(s.breakfast_units_milli / 1000));
    setLWeight(String(s.lunch_units_milli / 1000));
    setDWeight(String(s.dinner_units_milli / 1000));
    setHhRule(s.default_household_rule);
    setSelfEdit(s.member_self_meal_edit);
    setTargetRate(s.target_meal_rate_paisa ? (s.target_meal_rate_paisa / 100).toFixed(2) : '');
    setSheetId(s.google_sheet_id ?? '');
    setEditWindowMins(String(s.message_edit_window_minutes ?? 5));
    setDailySummaryEnabled(s.daily_meal_summary_enabled ?? true);
    setDailySummaryHour(String(s.daily_meal_summary_hour ?? 23));
  }, [settingsQuery.data]);

  const handleSave = async () => {
    if (!currentMember) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      await repository.updateSettings(
        {
          mess_name: messName,
          breakfast_units_milli: Math.round(Number.parseFloat(bWeight) * 1000),
          lunch_units_milli: Math.round(Number.parseFloat(lWeight) * 1000),
          dinner_units_milli: Math.round(Number.parseFloat(dWeight) * 1000),
          default_household_rule: hhRule,
          member_self_meal_edit: selfEdit,
          target_meal_rate_paisa: targetRate.trim()
            ? Math.round(Number.parseFloat(targetRate) * 100)
            : null,
          google_sheet_id: sheetId || null,
        },
        currentMember.id,
      );
      await repository.updateCommunicationSettings(
        {
          message_edit_window_minutes: Math.max(0, Number.parseInt(editWindowMins, 10) || 0),
          daily_meal_summary_enabled: dailySummaryEnabled,
          daily_meal_summary_hour: Math.max(0, Math.min(23, Number.parseInt(dailySummaryHour, 10) || 23)),
        },
        currentMember.id,
      );
      await queryClient.invalidateQueries({ queryKey: ['mess-settings'] });
      await queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
      setSaveMsg({ tone: 'success', text: 'Mess settings saved.' });
    } catch (err) {
      setSaveMsg({ tone: 'error', text: normalizeAppError(err).message });
    } finally {
      setSaving(false);
    }
  };

  const runHealthCheck = async () => {
    setCheckingHealth(true);
    try {
      setHealthReport(await checkSupabaseConnectivity());
    } finally {
      setCheckingHealth(false);
    }
  };

  const exportJsonBackup = async () => {
    const [settings, members, all] = await Promise.all([
      repository.getSettings(),
      repository.listMembers(),
      repository.getAllMonthsSummaryData(),
    ]);
    const payload = JSON.stringify({ exportedAt: new Date().toISOString(), settings, members, ...all }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `messflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Settings, Audit & Backups', 'সেটিংস, অডিট ও ব্যাকআপ')}
        subtitle={t(
          'Configure accounting rules, Google Sheets reporting target, and system diagnostics',
          'হিসাবের নিয়ম, ফিক্সড বিল, গুগল শিট ও ব্যাকআপ সেটআপ করুন',
        )}
      />

      {saveMsg && (
        <AlertBanner tone={saveMsg.tone} title={saveMsg.text} />
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: 'bills', label: t('Fixed Monthly Bills', 'মাসিক ফিক্সড বিল') },
          { id: 'rules', label: t('Accounting Rules', 'হিসাবের নিয়ম') },
          { id: 'sheets', label: t('Google Sheets Target', 'গুগল শিট সেটিংস') },
          { id: 'audit', label: t('Audit, Backup & Health', 'অডিট ও ব্যাকআপ') },
        ]}
      />

      {tab === 'rules' && (
        <Card className="space-y-4 p-5">
          <FieldLabel htmlFor="set-name" label="Mess Name">
            <input
              id="set-name"
              value={messName}
              onChange={(e) => setMessName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm sm:max-w-md"
            />
          </FieldLabel>

          <FieldLabel htmlFor="set-hh" label="Default Household Expense Allocation Rule">
            <select
              id="set-hh"
              value={hhRule}
              onChange={(e) => setHhRule(e.target.value as typeof hhRule)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm sm:max-w-md"
            >
              <option value="equal_active">Equal Split Across Active Members</option>
              <option value="meal_proportional">Proportional to Meal Units</option>
            </select>
          </FieldLabel>

          <FieldLabel
            htmlFor="set-target-rate"
            label="Target Meal Rate (BDT / Meal)"
            hint="Optional monthly goal (e.g., 30.00). Dashboard turns red if Live Mill Rate exceeds this target."
          >
            <input
              id="set-target-rate"
              type="number"
              step="0.5"
              min="0"
              value={targetRate}
              onChange={(e) => setTargetRate(e.target.value)}
              placeholder="e.g., 30.00 (leave empty for no limit)"
              className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm sm:max-w-xs"
            />
          </FieldLabel>

          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={selfEdit}
              onChange={(e) => setSelfEdit(e.target.checked)}
              className="h-4 w-4 accent-teal-700"
            />
            <span>Allow regular members to toggle their own daily meals</span>
          </label>

          <div className="border-t border-slate-200 pt-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              {t('Communication & Automated Notifications', 'যোগাযোগ ও স্বয়ংক্রিয় নোটিফিকেশন')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FieldLabel
                htmlFor="set-edit-window"
                label={t('Message Edit Window (minutes)', 'মেসেজ এডিট সময়সীমা (মিনিট)')}
                hint={t('Default 5 minutes. Set 0 to disable editing.', 'ডিফল্ট ৫ মিনিট। ০ দিলে এডিট বন্ধ থাকবে।')}
              >
                <input
                  id="set-edit-window"
                  type="number"
                  min="0"
                  max="1440"
                  value={editWindowMins}
                  onChange={(e) => setEditWindowMins(e.target.value)}
                  className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </FieldLabel>
              <FieldLabel
                htmlFor="set-summary-hour"
                label={t('Daily Meal Summary Hour (Asia/Dhaka)', 'দৈনিক মিল সামারি সময় (ঘণ্টা, ০-২৩)')}
                hint={t('Default 23 (11:00 PM Asia/Dhaka).', 'ডিফল্ট ২৩ (রাত ১১:০০ টা)।')}
              >
                <input
                  id="set-summary-hour"
                  type="number"
                  min="0"
                  max="23"
                  value={dailySummaryHour}
                  onChange={(e) => setDailySummaryHour(e.target.value)}
                  className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </FieldLabel>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={dailySummaryEnabled}
                onChange={(e) => setDailySummaryEnabled(e.target.checked)}
                className="h-4 w-4 accent-teal-700"
              />
              <span>
                {t(
                  'Enable automated daily meal summary notifications',
                  'স্বয়ংক্রিয় দৈনিক মিল সামারি নোটিফিকেশন চালু রাখুন',
                )}
              </span>
            </label>
          </div>

          <div className="flex justify-end border-t border-slate-200 pt-4">
            <Button loading={saving} onClick={() => void handleSave()}>
              <Save className="h-4 w-4" />
              Save Rules
            </Button>
          </div>
        </Card>
      )}

      {tab === 'bills' && (
        <Card className="space-y-4 p-5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Fixed Monthly Bills &amp; Due Dates</h2>
            <p className="text-xs text-slate-500">
              House rent, electricity, Wi-Fi, or gas bills. Members receive automatic reminders 2 days before each due date.
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Quick Select Bill Type
            </p>
            <div className="flex flex-wrap gap-1.5">
              {BILL_PRESETS.map((preset) => {
                const isSelected =
                  preset === 'Others'
                    ? billTitle.trim().length > 0 &&
                      !BILL_PRESETS.slice(0, -1).includes(billTitle.trim() as (typeof BILL_PRESETS)[number])
                    : billTitle === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      if (preset === 'Others') {
                        setBillTitle('');
                        document.getElementById('bill-title')?.focus();
                      } else {
                        setBillTitle(preset);
                      }
                    }}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                      isSelected
                        ? 'bg-violet-600 text-white shadow-xs'
                        : 'border border-slate-200 bg-white text-slate-700 hover:border-violet-300 hover:bg-violet-50'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          <form
            className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!currentMember || !billTitle.trim() || !billAmount.trim()) return;
              const paisa = Math.round(Number.parseFloat(billAmount) * 100);
              if (!Number.isFinite(paisa) || paisa <= 0) return;
              const parsedDay = Number.parseInt(billDueDate.slice(8, 10), 10) || 10;
              await repository.saveRecurringBill(
                {
                  id: editingBillId ?? undefined,
                  title: billTitle.trim(),
                  amount_paisa: paisa,
                  due_day: parsedDay,
                  is_active: true,
                },
                currentMember.id,
              );
              if (!editingBillId) {
                const perMember = allMembers.length > 0 ? paisa / allMembers.length : paisa;
                const formattedLastDate = new Date(`${billDueDate}T00:00:00`).toLocaleDateString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                });
                const billNoticeTitle = `New Bill: ${billTitle.trim()} (৳${(paisa / 100).toFixed(2)})`;
                const billNoticeBody = `Last Date: ${formattedLastDate}. Per member share: ৳${(perMember / 100).toFixed(2)}. Please pay on or before ${formattedLastDate}.`;

                await Promise.allSettled([
                  repository.createNotice(
                    {
                      title: billNoticeTitle,
                      body: billNoticeBody,
                      target_member_id: null,
                    },
                    currentMember.id,
                  ),
                  repository.createAnnouncement(
                    {
                      title: billNoticeTitle,
                      body: billNoticeBody,
                      category: 'billing',
                      is_pinned: false,
                    },
                    currentMember.id,
                  ),
                  repository.sendChatMessage(
                    {
                      body: `📢 ${billNoticeTitle}\n${billNoticeBody}`,
                      recipient_id: null,
                    },
                    currentMember.id,
                  ),
                ]);
              }
              setEditingBillId(null);
              setBillTitle('');
              setBillAmount('');
              await Promise.all([
                queryClient.invalidateQueries({ queryKey: ['recurring-bills'] }),
                queryClient.invalidateQueries({ queryKey: ['mess-notices'] }),
                queryClient.invalidateQueries({ queryKey: ['comm-unread-count'] }),
              ]);
            }}
          >
            <FieldLabel htmlFor="bill-title" label="Bill Name">
              <input
                id="bill-title"
                value={billTitle}
                onChange={(e) => setBillTitle(e.target.value)}
                placeholder="e.g., Electricity Bill"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </FieldLabel>
            <FieldLabel htmlFor="bill-amt" label="Amount (BDT)">
              <input
                id="bill-amt"
                type="number"
                min="1"
                value={billAmount}
                onChange={(e) => setBillAmount(e.target.value)}
                placeholder="1500"
                className="font-mono-num w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </FieldLabel>
            <FieldLabel htmlFor="bill-day" label="Last Date">
              <input
                id="bill-day"
                type="date"
                value={billDueDate}
                onChange={(e) => setBillDueDate(e.target.value)}
                className="font-mono-num w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </FieldLabel>
            <div className="flex items-end gap-2">
              <Button type="submit" className="flex-1">
                {editingBillId ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {editingBillId ? 'Save Changes' : 'Add Bill'}
              </Button>
              {editingBillId && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setEditingBillId(null);
                    setBillTitle('');
                    setBillAmount('');
                  }}
                >
                  Cancel
                </Button>
              )}
            </div>
          </form>

          <ResponsiveTable
            rows={(billsQuery.data ?? []).filter((b) => b.is_active)}
            keyExtractor={(b) => b.id}
            columns={[
              { key: 'title', header: 'Bill', render: (b) => <span className="font-semibold">{b.title}</span> },
              {
                key: 'amt',
                header: 'Amount',
                align: 'right',
                render: (b) => <span className="font-mono-num">৳{(b.amount_paisa / 100).toFixed(2)}</span>,
              },
              {
                key: 'day',
                header: 'Last Date',
                render: (b) => {
                  const dt = new Date(
                    `${currentMonthId}-${String(b.due_day).padStart(2, '0')}T00:00:00`,
                  );
                  const label = Number.isNaN(dt.getTime())
                    ? `Day ${b.due_day}`
                    : dt.toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      });
                  return <Badge tone="indigo">{label}</Badge>;
                },
              },
              {
                key: 'del',
                header: '',
                align: 'right',
                render: (b) => (
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      aria-label={`Edit ${b.title}`}
                      onClick={() => {
                        setEditingBillId(b.id);
                        setBillTitle(b.title);
                        setBillAmount((b.amount_paisa / 100).toFixed(2));
                        setBillDueDate(
                          `${currentMonthId}-${String(b.due_day).padStart(2, '0')}`,
                        );
                      }}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-violet-50 hover:text-violet-600"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Archive ${b.title}`}
                      title={t('Archive bill (can be restored later)', 'আর্কাইভ করুন (পরে ফিরিয়ে আনা যাবে)')}
                      onClick={() => setArchiveBillTarget(b)}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-600"
                    >
                      <Ban className="h-4 w-4" />
                    </button>
                  </div>
                ),
              },
            ]}
          />

          {(billsQuery.data ?? []).filter((b) => !b.is_active).length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-amber-800">
                  {t('Archived Bills (Undo / Restore or Permanent Delete)', 'আর্কাইভ করা বিল (ফিরিয়ে আনুন বা স্থায়ীভাবে ডিলিট করুন)')}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {t(
                    'Archived bills are hidden from active collection, while paid records remain safe. Restore anytime or permanently delete.',
                    'আর্কাইভ করা বিলগুলো অ্যাক্টিভ তালিকা থেকে লুকানো থাকে, কিন্তু পরিশোধের রেকর্ড সুরক্ষিত থাকে।',
                  )}
                </p>
              </div>
              <div className="space-y-2">
                {(billsQuery.data ?? [])
                  .filter((b) => !b.is_active)
                  .map((b) => (
                    <div
                      key={b.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                    >
                      <div>
                        <span className="text-sm font-semibold text-slate-800">{b.title}</span>
                        <span className="ml-2 font-mono-num text-xs text-slate-500">
                          ৳{(b.amount_paisa / 100).toFixed(2)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            if (!currentMember) return;
                            await repository.saveRecurringBill(
                              {
                                id: b.id,
                                title: b.title,
                                amount_paisa: b.amount_paisa,
                                due_day: b.due_day,
                                is_active: true,
                              },
                              currentMember.id,
                            );
                            await queryClient.invalidateQueries({ queryKey: ['recurring-bills'] });
                          }}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {t('Restore / Undo', 'ফিরিয়ে আনুন')}
                        </Button>
                        <button
                          type="button"
                          aria-label={`Permanently delete ${b.title}`}
                          title={t('Permanently delete bill', 'স্থায়ীভাবে ডিলিট করুন')}
                          onClick={() => setPermanentDeleteBillTarget(b)}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {(billsQuery.data ?? []).filter((b) => b.is_active).length > 0 && allMembers.length > 0 && (
            <div className="space-y-3 border-t border-slate-200 pt-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Monthly Bill Collection ({currentMonthId})
                </h3>
                <p className="text-xs text-slate-500">
                  Tick each member who has paid their share. They will automatically receive a thank-you animation in their account.
                </p>
              </div>

              <div className="space-y-3">
                {(billsQuery.data ?? []).filter((b) => b.is_active).map((bill) => {
                  const perMemberPaisa = Math.round(bill.amount_paisa / allMembers.length);
                  const paidCount = allMembers.filter((m) =>
                    billPayments.some((p) => p.bill_id === bill.id && p.member_id === m.id),
                  ).length;

                  return (
                    <div
                      key={bill.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5"
                    >
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-sm font-bold text-slate-900">{bill.title}</span>
                          <span className="ml-2 text-xs text-slate-500">
                            Total ৳{(bill.amount_paisa / 100).toFixed(2)} · ৳{(perMemberPaisa / 100).toFixed(2)} / member
                          </span>
                        </div>
                        <Badge tone={paidCount === allMembers.length ? 'emerald' : 'indigo'}>
                          Collected {paidCount}/{allMembers.length}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {allMembers.map((member) => {
                          const isPaid = billPayments.some(
                            (p) => p.bill_id === bill.id && p.member_id === member.id,
                          );
                          return (
                            <button
                              key={member.id}
                              type="button"
                              onClick={async () => {
                                if (!currentMember) return;
                                await repository.toggleBillPayment(
                                  {
                                    bill_id: bill.id,
                                    month_id: currentMonthId,
                                    member_id: member.id,
                                    amount_paisa: perMemberPaisa,
                                    paid: !isPaid,
                                  },
                                  currentMember.id,
                                );
                                await queryClient.invalidateQueries({
                                  queryKey: ['bill-payments', currentMonthId],
                                });
                              }}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all ${
                                isPaid
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 shadow-2xs'
                                  : 'border-slate-200 bg-white text-slate-700 hover:border-violet-300 hover:bg-violet-50'
                              }`}
                            >
                              <span
                                className={`flex h-4 w-4 items-center justify-center rounded border ${
                                  isPaid
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-slate-300 bg-white'
                                }`}
                              >
                                {isPaid && <Check className="h-3 w-3" />}
                              </span>
                              {member.display_name}
                              {isPaid && <span className="text-[10px] text-emerald-700">Paid</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>
      )}

      {tab === 'sheets' && (
        <Card className="space-y-4 p-5">
          <AlertBanner
            tone="info"
            title="PostgreSQL Primary Truth · Legacy Sheet Protected"
            description="Never targets the original historical spreadsheet (1wbkwesaXXScHy5wb9OyQPLgWKzAWwasZ_EVi1pTiea0). Enter a separate reporting Google Sheet ID shared with your Service Account."
          />
          <FieldLabel htmlFor="set-gs" label="Target Reporting Google Sheet ID">
            <input
              id="set-gs"
              value={sheetId}
              onChange={(e) => setSheetId(e.target.value)}
              placeholder="Paste target Google Sheet ID"
              className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
          <div className="flex justify-end border-t border-slate-200 pt-4">
            <Button loading={saving} onClick={() => void handleSave()}>
              <Save className="h-4 w-4" />
              Save Sheet Target
            </Button>
          </div>
        </Card>
      )}

      {tab === 'audit' && (
        <div className="space-y-4">
          <Card className="space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-teal-700" />
                <h2 className="text-sm font-semibold text-slate-900">Diagnostics & JSON Backup</h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => void exportJsonBackup()}>
                  <Download className="h-3.5 w-3.5" />
                  Export JSON Backup
                </Button>
                <Button size="sm" variant="secondary" loading={checkingHealth} onClick={() => void runHealthCheck()}>
                  <Activity className="h-3.5 w-3.5" />
                  Test DB & Auth Connectivity
                </Button>
              </div>
            </div>
            {healthReport && (
              <AlertBanner
                tone={healthReport.databaseReachable ? 'success' : 'warning'}
                title={`Environment: ${healthReport.environment} · Supabase ${healthReport.supabaseConfigured ? 'Configured' : 'Not Configured'}`}
                description={healthReport.details}
              />
            )}
          </Card>

          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Recent Immutable Audit Logs</h2>
            <ResponsiveTable
              rows={auditQuery.data ?? []}
              keyExtractor={(a) => a.id}
              columns={[
                { key: 'time', header: 'Timestamp', render: (a) => <span className="font-mono-num text-xs">{a.created_at.slice(0, 19)}</span> },
                { key: 'act', header: 'Action', render: (a) => <Badge tone="teal">{a.action}</Badge> },
                { key: 'tbl', header: 'Entity', render: (a) => a.table_name },
                { key: 'reason', header: 'Reason', render: (a) => <span className="text-xs text-slate-600">{a.reason ?? '—'}</span> },
              ]}
            />
          </Card>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(archiveBillTarget)}
        title={`Archive Bill: ${archiveBillTarget?.title ?? ''}`}
        description="Archiving hides this bill from active collection while keeping all member payment records intact. You can restore/undo it anytime."
        confirmLabel="Archive Bill"
        onCancel={() => setArchiveBillTarget(null)}
        onConfirm={async () => {
          if (!currentMember || !archiveBillTarget) return;
          if (editingBillId === archiveBillTarget.id) {
            setEditingBillId(null);
            setBillTitle('');
            setBillAmount('');
          }
          await repository.saveRecurringBill(
            {
              id: archiveBillTarget.id,
              title: archiveBillTarget.title,
              amount_paisa: archiveBillTarget.amount_paisa,
              due_day: archiveBillTarget.due_day,
              is_active: false,
            },
            currentMember.id,
          );
          setArchiveBillTarget(null);
          await queryClient.invalidateQueries({ queryKey: ['recurring-bills'] });
        }}
      />

      <ConfirmDialog
        open={Boolean(permanentDeleteBillTarget)}
        title={`Permanently Delete Bill: ${permanentDeleteBillTarget?.title ?? ''}`}
        description="This permanently removes the archived bill and its payment records. This cannot be undone."
        confirmLabel="Delete Permanently"
        onCancel={() => setPermanentDeleteBillTarget(null)}
        onConfirm={async () => {
          if (!currentMember || !permanentDeleteBillTarget) return;
          await repository.deleteRecurringBill(permanentDeleteBillTarget.id, currentMember.id);
          setPermanentDeleteBillTarget(null);
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['recurring-bills'] }),
            queryClient.invalidateQueries({ queryKey: ['bill-payments'] }),
          ]);
        }}
      />
    </div>
  );
}
