import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Ban, Pencil, Plus, UserPlus } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FieldLabel,
  Modal,
  PageHeader,
  SkeletonRow,
  StatCard,
  Tabs,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { getMonthStartEnd } from '@/lib/calendar';
import { normalizeAppError } from '@/lib/errors';
import { formatMealUnits } from '@/lib/money';
import type { GuestMealEntry, Member } from '@/types/domain';

const guestFormSchema = z.object({
  guest_name: z.string().trim().min(1, 'Guest name or label is required'),
  host_member_id: z.string().min(1, 'Select a host member'),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid start date required'),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid end date required'),
  slots: z.array(z.enum(['breakfast', 'lunch', 'dinner'])).min(1, 'Select at least one meal slot'),
  units: z
    .string()
    .trim()
    .refine((v) => /^\d+(\.\d{1,2})?$/.test(v) && Number.parseFloat(v) > 0, 'Enter positive meal units'),
  notes: z.string().trim(),
  reason: z.string().trim(),
});

type GuestFormValues = z.infer<typeof guestFormSchema>;

function GuestMealModal({
  open,
  editingEntry,
  activeMonthId,
  members,
  onClose,
}: {
  open: boolean;
  editingEntry: GuestMealEntry | null;
  activeMonthId: string;
  members: Member[];
  onClose: () => void;
}) {
  const { repository, currentMember } = useAuth();
  const queryClient = useQueryClient();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const { startDate } = getMonthStartEnd(activeMonthId);
  const today = new Date().toISOString().slice(0, 10);
  const defaultDate = today.startsWith(activeMonthId) ? today : startDate;

  const isPrivileged = currentMember?.role === 'admin' || currentMember?.role === 'manager';
  const selectableHosts = isPrivileged
    ? members.filter((m) => m.is_active)
    : members.filter((m) => m.id === currentMember?.id);

  const {
    register,
    watch,
    setValue,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<GuestFormValues>({
    resolver: zodResolver(guestFormSchema),
    values: editingEntry
      ? {
          guest_name: editingEntry.guest_name,
          host_member_id: editingEntry.host_member_id,
          start_date: editingEntry.meal_date,
          end_date: editingEntry.meal_date,
          slots: [editingEntry.meal_slot],
          units: formatMealUnits(editingEntry.units_milli),
          notes: editingEntry.notes ?? '',
          reason: '',
        }
      : {
          guest_name: '',
          host_member_id: selectableHosts[0]?.id ?? currentMember?.id ?? '',
          start_date: defaultDate,
          end_date: defaultDate,
          slots: ['lunch'],
          units: '1',
          notes: '',
          reason: 'Initial entry',
        },
  });

  const selectedSlots = watch('slots');

  const onSubmit = async (values: GuestFormValues) => {
    if (!currentMember) return;
    setSubmitError(null);
    const unitsMilli = Math.round(Number.parseFloat(values.units) * 1000);

    try {
      if (editingEntry) {
        if (!values.reason.trim()) {
          setSubmitError('A correction reason is required when editing a guest entry.');
          return;
        }
        await repository.updateGuestMeal(
          {
            id: editingEntry.id,
            host_member_id: values.host_member_id,
            guest_name: values.guest_name,
            meal_date: values.start_date,
            meal_slot: values.slots[0],
            units_milli: unitsMilli,
            notes: values.notes || null,
            reason: values.reason,
          },
          currentMember.id,
        );
      } else {
        if (values.end_date < values.start_date) {
          setSubmitError('End date must be on or after start date.');
          return;
        }
        await repository.addGuestStay(
          {
            host_member_id: values.host_member_id,
            guest_name: values.guest_name,
            start_date: values.start_date,
            end_date: values.end_date,
            meal_slots: values.slots,
            units_milli: unitsMilli,
            notes: values.notes || null,
          },
          currentMember.id,
        );
      }

      await queryClient.invalidateQueries({ queryKey: ['month-data'] });
      onClose();
    } catch (err) {
      setSubmitError(normalizeAppError(err).message);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingEntry ? `Correct Guest Entry: ${editingEntry.guest_name}` : 'Log Guest Meal / Stay'}
      description="Temporary guests count in Total Meal Units and charge directly to the host member."
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FieldLabel htmlFor="guest-name" label="Guest Name or Label" required error={errors.guest_name?.message}>
            <input
              id="guest-name"
              {...register('guest_name')}
              placeholder="e.g. Tanvir (Cousin)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </FieldLabel>

          <FieldLabel htmlFor="guest-host" label="Host Member" required error={errors.host_member_id?.message}>
            <select
              id="guest-host"
              {...register('host_member_id')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            >
              {selectableHosts.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display_name}
                </option>
              ))}
            </select>
          </FieldLabel>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FieldLabel
            htmlFor="guest-start-date"
            label={editingEntry ? 'Meal Date' : 'From Date'}
            required
            error={errors.start_date?.message}
          >
            <input
              id="guest-start-date"
              type="date"
              {...register('start_date')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>

          {!editingEntry ? (
            <FieldLabel htmlFor="guest-end-date" label="To Date (Multi-Day)" required error={errors.end_date?.message}>
              <input
                id="guest-end-date"
                type="date"
                {...register('end_date')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
          ) : (
            <FieldLabel htmlFor="guest-units" label="Meal Units" required error={errors.units?.message}>
              <input
                id="guest-units"
                {...register('units')}
                className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
          )}
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-700">Meal Portion (Full / Half)</p>
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                { value: '1', label: 'Full Meal', desc: '1.0 unit per meal' },
                { value: '0.5', label: 'Half Meal', desc: '0.5 unit per meal' },
              ] as const
            ).map((opt) => {
              const active = watch('units') === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setValue('units', opt.value)}
                  className={`rounded-xl border px-3 py-2 text-left transition-all ${
                    active
                      ? 'border-[#762BFF] bg-[#EDE2FF]/70 text-[#17213A] ring-1 ring-[#762BFF]'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-xs font-bold">{opt.label}</p>
                  <p className="text-[11px] text-slate-500">{opt.desc}</p>
                </button>
              );
            })}
          </div>
          {!editingEntry && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] font-medium text-slate-500">Duration:</span>
              <button
                type="button"
                onClick={() => setValue('slots', ['lunch'])}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  selectedSlots.length === 1
                    ? 'bg-[#762BFF] text-white'
                    : 'border border-slate-200 bg-white text-slate-600'
                }`}
              >
                Single Meal (1 বেলা)
              </button>
              <button
                type="button"
                onClick={() => setValue('slots', ['breakfast', 'lunch', 'dinner'])}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  selectedSlots.length === 3
                    ? 'bg-[#762BFF] text-white'
                    : 'border border-slate-200 bg-white text-slate-600'
                }`}
              >
                All Day (সারা দিন)
              </button>
            </div>
          )}
        </div>

        <FieldLabel htmlFor="guest-notes" label="Notes" error={errors.notes?.message}>
          <input
            id="guest-notes"
            {...register('notes')}
            placeholder="Optional note (e.g., 2 guests for dinner)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </FieldLabel>

        {editingEntry && (
          <FieldLabel htmlFor="guest-edit-reason" label="Correction Reason" required>
            <input
              id="guest-edit-reason"
              {...register('reason')}
              placeholder="Explain why this guest record is being corrected"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
        )}

        {submitError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {submitError}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={isSubmitting}>
            {editingEntry ? 'Save Correction' : 'Save Guest Meals'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function GuestsPage({
  activeMonthId,
  members,
}: {
  activeMonthId: string;
  members: Member[];
}) {
  const { repository, currentMember } = useAuth();
  const queryClient = useQueryClient();

  const [statusTab, setStatusTab] = useState<'active' | 'voided' | 'all'>('active');
  const [hostFilter, setHostFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<GuestMealEntry | null>(null);
  const [voidTarget, setVoidTarget] = useState<GuestMealEntry | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const monthQuery = useQuery({
    queryKey: ['month-data', activeMonthId],
    queryFn: () => repository.getMonthData(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const voidMutation = useMutation({
    mutationFn: async (vars: { id: string; reason: string }) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.voidGuestMeal(vars.id, vars.reason, currentMember.id);
    },
    onSuccess: async () => {
      setActionError(null);
      setVoidTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] });
    },
    onError: (err) => {
      setActionError(normalizeAppError(err).message);
    },
  });

  const memberNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) map.set(m.id, m.display_name);
    return map;
  }, [members]);

  const allGuests = monthQuery.data?.guestMealEntries ?? [];
  const isClosed = monthQuery.data?.month.status === 'closed';
  const canAdd = Boolean(currentMember && currentMember.role !== 'viewer' && !isClosed);
  const isPrivileged = currentMember?.role === 'admin' || currentMember?.role === 'manager';

  const activeGuests = allGuests.filter((g) => !g.is_voided);
  const totalActiveUnitsMilli = activeGuests.reduce((acc, g) => acc + g.units_milli, 0);
  const uniqueGuests = new Set(activeGuests.map((g) => g.guest_name.toLowerCase())).size;

  const filteredRows = allGuests.filter((g) => {
    if (statusTab === 'active' && g.is_voided) return false;
    if (statusTab === 'voided' && !g.is_voided) return false;
    if (hostFilter !== 'all' && g.host_member_id !== hostFilter) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Guest Meals"
        subtitle={`${activeMonthId} · Temporary guests remain separate from permanent members and charge to their host`}
        badge={
          <Badge tone={isClosed ? 'slate' : 'emerald'}>
            {isClosed ? 'Month Closed' : 'Open Month'}
          </Badge>
        }
        actions={
          canAdd && (
            <Button
              onClick={() => {
                setEditingEntry(null);
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Log Guest Meal
            </Button>
          )
        }
      />

      {actionError && (
        <AlertBanner tone="error" title="Guest action failed" description={actionError} />
      )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <StatCard
          label="Active Guest Units"
          value={formatMealUnits(totalActiveUnitsMilli)}
          hint="Counted in Total Meal Units"
          icon={<UserPlus className="h-4 w-4" />}
        />
        <StatCard
          label="Distinct Guests"
          value={String(uniqueGuests)}
          hint="Temporary labels (never permanent members)"
        />
        <StatCard
          label="Historical / Voided"
          value={String(allGuests.length - activeGuests.length)}
          hint="Preserved for audit trail"
        />
      </div>

      <Card className="space-y-4 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Tabs
            value={statusTab}
            onChange={setStatusTab}
            items={[
              { id: 'active', label: 'Active Guests', count: activeGuests.length },
              { id: 'voided', label: 'Voided', count: allGuests.length - activeGuests.length },
              { id: 'all', label: 'All History', count: allGuests.length },
            ]}
          />

          <select
            aria-label="Filter by host member"
            value={hostFilter}
            onChange={(e) => setHostFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="all">All Host Members</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                Host: {m.display_name}
              </option>
            ))}
          </select>
        </div>

        {monthQuery.isLoading ? (
          <SkeletonRow rows={4} />
        ) : (
          <ResponsiveTable
            rows={filteredRows}
            keyExtractor={(g) => g.id}
            emptyState={
              <EmptyState
                icon={<UserPlus className="h-5 w-5" />}
                title="No guest meals recorded"
                description="Log single-meal or multi-day guest visits here. Guest meals attribute to the host member."
              />
            }
            columns={[
              {
                key: 'date',
                header: 'Date & Slot',
                render: (g) => (
                  <div>
                    <span className="font-mono-num text-xs font-semibold text-slate-900">
                      {g.meal_date}
                    </span>
                    <span className="ml-1.5 text-xs capitalize text-slate-500">{g.meal_slot}</span>
                  </div>
                ),
              },
              {
                key: 'guest',
                header: 'Guest Label',
                render: (g) => (
                  <div>
                    <span className="font-semibold text-slate-900">{g.guest_name}</span>
                    {g.notes && <span className="block text-xs text-slate-500">{g.notes}</span>}
                  </div>
                ),
              },
              {
                key: 'host',
                header: 'Host Member',
                render: (g) => (
                  <Badge tone="teal">{memberNameMap.get(g.host_member_id) ?? 'Unknown'}</Badge>
                ),
              },
              {
                key: 'units',
                header: 'Units',
                align: 'right',
                render: (g) => (
                  <span className="font-mono-num font-semibold">{formatMealUnits(g.units_milli)}</span>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (g) => (
                  <Badge tone={g.is_voided ? 'rose' : 'emerald'}>
                    {g.is_voided ? 'Voided' : 'Active'}
                  </Badge>
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                align: 'right',
                render: (g) => {
                  const canEdit =
                    !isClosed &&
                    !g.is_voided &&
                    (isPrivileged || currentMember?.id === g.host_member_id);
                  return (
                    <div className="flex justify-end gap-1">
                      {canEdit && (
                        <button
                          type="button"
                          aria-label={`Edit guest ${g.guest_name} ${g.meal_date}`}
                          onClick={() => {
                            setEditingEntry(g);
                            setModalOpen(true);
                          }}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {!isClosed && !g.is_voided && isPrivileged && (
                        <button
                          type="button"
                          aria-label={`Void guest ${g.guest_name} ${g.meal_date}`}
                          onClick={() => setVoidTarget(g)}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Ban className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                },
              },
            ]}
          />
        )}
      </Card>

      <GuestMealModal
        open={modalOpen}
        editingEntry={editingEntry}
        activeMonthId={activeMonthId}
        members={members}
        onClose={() => {
          setModalOpen(false);
          setEditingEntry(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(voidTarget)}
        title={`Void Guest Meal: ${voidTarget?.guest_name ?? ''}`}
        description={`This removes ${voidTarget ? formatMealUnits(voidTarget.units_milli) : ''} guest unit(s) on ${voidTarget?.meal_date ?? ''} from meal consumption while preserving the voided audit record.`}
        confirmLabel="Void Guest Meal"
        requireReason
        loading={voidMutation.isPending}
        onCancel={() => setVoidTarget(null)}
        onConfirm={(reason) =>
          voidTarget && reason && voidMutation.mutate({ id: voidTarget.id, reason })
        }
      />
    </div>
  );
}
