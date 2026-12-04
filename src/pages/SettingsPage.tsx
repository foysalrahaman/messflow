import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Download, Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  FieldLabel,
  PageHeader,
  Tabs,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { normalizeAppError } from '@/lib/errors';
import { checkSupabaseConnectivity, type ConnectivityReport } from '@/lib/health';

export function SettingsPage() {
  const { repository, currentMember } = useAuth();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'rules' | 'bills' | 'sheets' | 'audit'>('rules');
  const [billTitle, setBillTitle] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [billDueDay, setBillDueDay] = useState('5');
  const [messName, setMessName] = useState('MESSFLOW');
  const [bWeight, setBWeight] = useState('1.0');
  const [lWeight, setLWeight] = useState('1.0');
  const [dWeight, setDWeight] = useState('1.0');
  const [hhRule, setHhRule] = useState<'equal_active' | 'meal_proportional'>('equal_active');
  const [selfEdit, setSelfEdit] = useState(true);
  const [targetRate, setTargetRate] = useState('');
  const [sheetId, setSheetId] = useState('');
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
        title="Settings, Audit & Backups"
        subtitle="Configure accounting rules, Google Sheets reporting target, and system diagnostics"
      />

      {saveMsg && (
        <AlertBanner tone={saveMsg.tone} title={saveMsg.text} />
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: 'rules', label: 'Accounting Rules' },
          { id: 'bills', label: 'Fixed Monthly Bills' },
          { id: 'sheets', label: 'Google Sheets Target' },
          { id: 'audit', label: 'Audit, Backup & Health' },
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FieldLabel htmlFor="set-b" label="Breakfast Unit Weight">
              <input
                id="set-b"
                value={bWeight}
                onChange={(e) => setBWeight(e.target.value)}
                className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
            <FieldLabel htmlFor="set-l" label="Lunch Unit Weight">
              <input
                id="set-l"
                value={lWeight}
                onChange={(e) => setLWeight(e.target.value)}
                className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
            <FieldLabel htmlFor="set-d" label="Dinner Unit Weight">
              <input
                id="set-d"
                value={dWeight}
                onChange={(e) => setDWeight(e.target.value)}
                className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
          </div>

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

          <form
            className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!currentMember || !billTitle.trim() || !billAmount.trim()) return;
              const paisa = Math.round(Number.parseFloat(billAmount) * 100);
              if (!Number.isFinite(paisa) || paisa <= 0) return;
              await repository.saveRecurringBill(
                {
                  title: billTitle.trim(),
                  amount_paisa: paisa,
                  due_day: Number.parseInt(billDueDay, 10) || 1,
                  is_active: true,
                },
                currentMember.id,
              );
              setBillTitle('');
              setBillAmount('');
              await queryClient.invalidateQueries({ queryKey: ['recurring-bills'] });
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
            <FieldLabel htmlFor="bill-day" label="Last Due Day (1–31)">
              <input
                id="bill-day"
                type="number"
                min="1"
                max="31"
                value={billDueDay}
                onChange={(e) => setBillDueDay(e.target.value)}
                className="font-mono-num w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </FieldLabel>
            <div className="flex items-end">
              <Button type="submit" className="w-full">
                <Plus className="h-4 w-4" />
                Add Bill
              </Button>
            </div>
          </form>

          <ResponsiveTable
            rows={billsQuery.data ?? []}
            keyExtractor={(b) => b.id}
            columns={[
              { key: 'title', header: 'Bill', render: (b) => <span className="font-semibold">{b.title}</span> },
              {
                key: 'amt',
                header: 'Amount',
                align: 'right',
                render: (b) => <span className="font-mono-num">৳{(b.amount_paisa / 100).toFixed(2)}</span>,
              },
              { key: 'day', header: 'Due Day', render: (b) => <Badge tone="indigo">Day {b.due_day}</Badge> },
              {
                key: 'del',
                header: '',
                align: 'right',
                render: (b) => (
                  <button
                    type="button"
                    aria-label={`Delete ${b.title}`}
                    onClick={async () => {
                      if (!currentMember) return;
                      await repository.deleteRecurringBill(b.id, currentMember.id);
                      await queryClient.invalidateQueries({ queryKey: ['recurring-bills'] });
                    }}
                    className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                ),
              },
            ]}
          />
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
    </div>
  );
}
