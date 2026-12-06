import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { RoleGuard } from '@/components/auth/RoleGuard';
import { Badge, Button, Card, EmptyState, FieldLabel, MemberAvatar, Modal, Tabs } from '@/components/ui/Primitives';
import { GuestsPage } from '@/pages/GuestsPage';
import { getCurrentMonthId } from '@/lib/calendar';
import { formatBdt, parseBdtToPaisa } from '@/lib/money';
import type { DeleteMemberResult, InactiveReason, Member, MemberRole } from '@/types/domain';

const INACTIVE_REASON_LABELS: Record<InactiveReason, string> = {
  meals_only: 'Meals Off (Shares Rent/Bills)',
  accessories_only: 'Accessories / Bills Off',
  all_facilities: 'All Facilities Paused',
  other: 'Other / Temporary Pause',
};

const memberSchema = z.object({
  display_name: z.string().trim().min(2, 'Display name must be at least 2 characters'),
  full_name: z.string().trim().min(2, 'Full name must be at least 2 characters'),
  email: z.string().trim().email('Invalid email address').or(z.literal('')),
  phone: z.string().trim(),
  role: z.enum(['admin', 'manager', 'member', 'viewer']),
  is_active: z.boolean(),
  inactive_reason: z.enum(['meals_only', 'accessories_only', 'all_facilities', 'other']).nullable().optional(),
  initial_opening_balance_bdt: z
    .string()
    .trim()
    .refine((val) => {
      if (!val) return true;
      try {
        parseBdtToPaisa(val);
        return true;
      } catch {
        return false;
      }
    }, 'Enter a valid BDT amount (up to 2 decimals)'),
  notes: z.string().trim(),
});

type MemberFormValues = z.infer<typeof memberSchema>;

function MemberFormModal({
  open,
  editingMember,
  onClose,
}: {
  open: boolean;
  editingMember: Member | null;
  onClose: () => void;
}) {
  const { repository, currentMember } = useAuth();
  const queryClient = useQueryClient();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<MemberFormValues>({
    resolver: zodResolver(memberSchema),
    values: editingMember
      ? {
          display_name: editingMember.display_name,
          full_name: editingMember.full_name,
          email: editingMember.email ?? '',
          phone: editingMember.phone ?? '',
          role: editingMember.role,
          is_active: editingMember.is_active,
          inactive_reason: editingMember.inactive_reason ?? 'meals_only',
          initial_opening_balance_bdt: (editingMember.initial_opening_balance_paisa / 100).toFixed(2),
          notes: editingMember.notes ?? '',
        }
      : {
          display_name: '',
          full_name: '',
          email: '',
          phone: '',
          role: 'member',
          is_active: true,
          inactive_reason: 'meals_only',
          initial_opening_balance_bdt: '0.00',
          notes: '',
        },
  });
  const watchedIsActive = watch('is_active');

  const onSubmit = async (values: MemberFormValues) => {
    if (!currentMember) return;
    setSubmitError(null);
    try {
      if (editingMember) {
        await repository.updateMember(
          {
            id: editingMember.id,
            display_name: values.display_name,
            full_name: values.full_name,
            email: values.email || null,
            phone: values.phone || null,
            role: values.role as MemberRole,
            is_active: values.is_active,
            inactive_reason: values.is_active ? null : (values.inactive_reason ?? 'meals_only'),
            notes: values.notes || null,
          },
          currentMember.id,
        );
      } else {
        const openingPaisa = values.initial_opening_balance_bdt
          ? parseBdtToPaisa(values.initial_opening_balance_bdt)
          : 0;
        await repository.createMember(
          {
            display_name: values.display_name,
            full_name: values.full_name,
            email: values.email || null,
            phone: values.phone || null,
            role: values.role as MemberRole,
            initial_opening_balance_paisa: openingPaisa,
            notes: values.notes || null,
          },
          currentMember.id,
        );
      }
      await queryClient.invalidateQueries({ queryKey: ['members'] });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save member.');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingMember ? `Edit Member: ${editingMember.display_name}` : 'Add Mess Member'}
      description={
        editingMember
          ? 'Update profile, role, or active status. Historical records are always preserved.'
          : 'Register a new permanent apartment/mess member.'
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldLabel htmlFor="member-display-name" label="Display Name" required error={errors.display_name?.message}>
            <input
              id="member-display-name"
              {...register('display_name')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              placeholder="e.g. Sabbir"
            />
          </FieldLabel>

          <FieldLabel htmlFor="member-full-name" label="Full Name" required error={errors.full_name?.message}>
            <input
              id="member-full-name"
              {...register('full_name')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              placeholder="Full legal name"
            />
          </FieldLabel>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldLabel htmlFor="member-email" label="Email (for Auth linking)" error={errors.email?.message}>
            <input
              id="member-email"
              type="email"
              {...register('email')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              placeholder="name@example.com"
            />
          </FieldLabel>

          <FieldLabel htmlFor="member-phone" label="Phone Number" error={errors.phone?.message}>
            <input
              id="member-phone"
              {...register('phone')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              placeholder="+8801..."
            />
          </FieldLabel>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldLabel htmlFor="member-role" label="Permission Role" required error={errors.role?.message}>
            <select
              id="member-role"
              {...register('role')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            >
              <option value="admin">Admin (Full access)</option>
              <option value="manager">Manager (Operations)</option>
              <option value="member">Member (Self-service)</option>
              <option value="viewer">Viewer (Read-only)</option>
            </select>
          </FieldLabel>

          {!editingMember ? (
            <FieldLabel
              htmlFor="member-opening-balance"
              label="Opening Balance (BDT)"
              error={errors.initial_opening_balance_bdt?.message}
            >
              <input
                id="member-opening-balance"
                {...register('initial_opening_balance_bdt')}
                className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                placeholder="0.00"
              />
            </FieldLabel>
          ) : (
            <FieldLabel htmlFor="member-status" label="Membership Status">
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
                <input type="checkbox" {...register('is_active')} className="h-4 w-4 accent-emerald-600" />
                <span>Active member</span>
              </label>
            </FieldLabel>
          )}
        </div>

        {editingMember && !watchedIsActive && (
          <FieldLabel
            htmlFor="member-inactive-reason"
            label="Inactive Reason / Suspended Facility"
            hint="Determines which facilities and community sections are paused while keeping 1-on-1 DMs active."
          >
            <select
              id="member-inactive-reason"
              {...register('inactive_reason')}
              className="w-full rounded-lg border border-amber-300 bg-amber-50/40 px-3 py-2 text-sm text-slate-800 focus:border-amber-500 focus:outline-none"
            >
              <option value="meals_only">Meals Off (Still shares rent, bills &amp; 1-on-1 chat)</option>
              <option value="accessories_only">Shared Accessories / Bills Off</option>
              <option value="all_facilities">All Facilities Paused (Community, Meals &amp; Bills off)</option>
              <option value="other">Other / Temporary Pause</option>
            </select>
          </FieldLabel>
        )}

        <FieldLabel htmlFor="member-notes" label="Notes" error={errors.notes?.message}>
          <textarea
            id="member-notes"
            rows={2}
            {...register('notes')}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            placeholder="Room info or optional notes"
          />
        </FieldLabel>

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
            {editingMember ? 'Save Changes' : 'Add Member'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function MembersPage({
  activeMonthId,
  members,
  isLoading,
}: {
  activeMonthId?: string;
  members: Member[];
  isLoading: boolean;
}) {
  const resolvedMonthId = activeMonthId ?? getCurrentMonthId();
  const [memberTab, setMemberTab] = useState<'permanent' | 'guests'>('permanent');
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Member | null>(null);
  const [deleteResult, setDeleteResult] = useState<DeleteMemberResult | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [linkTargets, setLinkTargets] = useState<Record<string, string>>({});
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 767px)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isAdmin = currentMember?.role === 'admin';
  const activeAdminCount = useMemo(
    () => members.filter((m) => m.role === 'admin' && m.is_active).length,
    [members],
  );

  const joinRequestsQuery = useQuery({
    queryKey: ['join-requests'],
    queryFn: () => repository.listJoinRequests(),
    enabled: isAdmin,
  });

  const pendingRequests = useMemo(
    () => (joinRequestsQuery.data ?? []).filter((r) => r.status === 'pending'),
    [joinRequestsQuery.data],
  );

  const unlinkedMembers = useMemo(
    () => members.filter((m) => !m.auth_user_id),
    [members],
  );

  const approveRequestMutation = useMutation({
    mutationFn: async ({
      requestId,
      targetMemberId,
    }: {
      requestId: string;
      targetMemberId?: string | null;
    }) => repository.approveJoinRequest(requestId, targetMemberId ?? null),
    onSuccess: async () => {
      setActionError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['members'] }),
        queryClient.invalidateQueries({ queryKey: ['join-requests'] }),
        queryClient.invalidateQueries({ queryKey: ['mess-notices'] }),
      ]);
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Approval failed.');
    },
  });

  const rejectRequestMutation = useMutation({
    mutationFn: async (requestId: string) => repository.rejectJoinRequest(requestId),
    onSuccess: async () => {
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['join-requests'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Rejection failed.');
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (statusFilter === 'active' && !m.is_active) return false;
      if (statusFilter === 'inactive' && m.is_active) return false;
      if (!q) return true;
      return (
        m.display_name.toLowerCase().includes(q) ||
        m.full_name.toLowerCase().includes(q) ||
        (m.email?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [members, search, statusFilter]);

  const toggleActiveMutation = useMutation({
    mutationFn: async (member: Member) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.updateMember(
        {
          id: member.id,
          display_name: member.display_name,
          full_name: member.full_name,
          email: member.email,
          phone: member.phone,
          role: member.role,
          is_active: !member.is_active,
          notes: member.notes,
        },
        currentMember.id,
      );
    },
    onSuccess: async () => {
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Status update failed.');
    },
  });

  const reorderMutation = useMutation({
    mutationFn: async (orderedIds: string[]) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.reorderMembers(orderedIds, currentMember.id);
    },
    onSuccess: async () => {
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Reorder failed.');
    },
  });

  const canReorder =
    currentMember?.role === 'admin' && statusFilter === 'all' && search.trim() === '';

  const moveMember = (memberId: string, direction: -1 | 1) => {
    const idx = members.findIndex((m) => m.id === memberId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= members.length) return;
    const nextOrder = members.map((m) => m.id);
    const [moved] = nextOrder.splice(idx, 1);
    nextOrder.splice(targetIdx, 0, moved);
    reorderMutation.mutate(nextOrder);
  };

  const deleteMutation = useMutation({
    mutationFn: async (memberId: string) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.deleteMemberIfUnused(memberId, currentMember.id);
    },
    onSuccess: async (res) => {
      setDeleteResult(res);
      if (res.deleted) {
        await queryClient.invalidateQueries({ queryKey: ['members'] });
        setDeleteTarget(null);
        setDeleteResult(null);
      }
    },
    onError: (err) => {
      setDeleteResult({
        deleted: false,
        reason: err instanceof Error ? err.message : 'Deletion failed.',
      });
    },
  });

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            {t('Members', 'মেম্বার')}
          </h1>
          <p className="text-xs text-slate-500">
            {t(
              'Manage permanent apartment members, roles, active status, and individual ledgers.',
              'মেম্বার, রোল, সক্রিয়/নিষ্ক্রিয় অবস্থা ও ব্যক্তিগত হিসাব পরিচালনা করুন।',
            )}
          </p>
        </div>

        {memberTab === 'permanent' && (
          <RoleGuard allowed={['admin']}>
            <Button
              onClick={() => {
                setEditingMember(null);
                setFormOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              {t('Add Member', 'মেম্বার যোগ করুন')}
            </Button>
          </RoleGuard>
        )}
      </div>

      <Tabs
        value={memberTab}
        onChange={setMemberTab}
        items={[
          { id: 'permanent', label: t('Permanent Members', 'স্থায়ী মেম্বার'), count: members.length },
          { id: 'guests', label: t('Guest Members / Add Guest', 'গেস্ট মেম্বার / গেস্ট যোগ') },
        ]}
      />

      {memberTab === 'guests' ? (
        <GuestsPage activeMonthId={resolvedMonthId} members={members} embedded />
      ) : (
        <>

      {isAdmin && pendingRequests.length > 0 && (
        <Card className="border-violet-200 bg-violet-50/40 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-violet-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Pending Member Requests ({pendingRequests.length})
              </h2>
            </div>
            <Badge tone="amber">Needs Approval</Badge>
          </div>

          <div className="space-y-2.5">
            {pendingRequests.map((req) => {
              const autoMatch = unlinkedMembers.find(
                (m) => m.display_name.toLowerCase() === req.display_name.toLowerCase(),
              );
              const selectedTarget =
                linkTargets[req.id] !== undefined ? linkTargets[req.id] : (autoMatch?.id ?? '');

              return (
                <div
                  key={req.id}
                  className="flex flex-col gap-3 rounded-xl border border-violet-200/80 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-0.5 text-xs">
                    <p className="font-bold text-slate-900">
                      {req.display_name}{' '}
                      <span className="font-normal text-slate-500">({req.full_name})</span>
                    </p>
                    <p className="text-slate-600">
                      {req.email}
                      {req.phone ? ` · ${req.phone}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Link target for ${req.display_name}`}
                      value={selectedTarget}
                      onChange={(e) =>
                        setLinkTargets((prev) => ({ ...prev, [req.id]: e.target.value }))
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                    >
                      <option value="">Create as New Member</option>
                      {unlinkedMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          Link to existing: {m.display_name}
                        </option>
                      ))}
                    </select>

                    <Button
                      size="sm"
                      loading={approveRequestMutation.isPending}
                      onClick={() =>
                        approveRequestMutation.mutate({
                          requestId: req.id,
                          targetMemberId: selectedTarget || null,
                        })
                      }
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve
                    </Button>

                    <Button
                      size="sm"
                      variant="secondary"
                      loading={rejectRequestMutation.isPending}
                      onClick={() => rejectRequestMutation.mutate(req.id)}
                    >
                      <X className="h-3.5 w-3.5" />
                      Reject
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or email..."
              aria-label="Search members"
              className="w-full rounded-lg border border-slate-300 py-1.5 pr-3 pl-9 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1">
            {(['all', 'active', 'inactive'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`cursor-pointer rounded-lg border px-3 py-1 text-xs font-semibold capitalize transition-all ${
                  statusFilter === tab
                    ? 'border-[#762BFF] bg-[#762BFF] text-white shadow-xs'
                    : 'border-slate-300/90 bg-white text-slate-700 shadow-2xs hover:border-violet-300 hover:bg-violet-50 hover:text-violet-800'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {actionError && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {actionError}
          </div>
        )}

        <div className="mt-4">
          {isLoading ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading members...</div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title="No matching members"
              description="Try clearing your search filter or add a new mess member."
            />
          ) : isMobile ? (
              <div className="space-y-3">
                {filtered.map((member, mIdx) => {
                  const isLastActiveAdmin =
                    member.role === 'admin' && member.is_active && activeAdminCount <= 1;
                  const lockTitle =
                    'Promote another member to Admin before deactivating or deleting the last Admin.';

                  return (
                    <div
                      key={member.id}
                      className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <MemberAvatar member={member} size="md" colorIndex={mIdx} />
                          <div className="min-w-0">
                            <Link
                              to={`/members/${member.id}`}
                              className="block truncate text-sm font-semibold text-slate-900 hover:text-emerald-700 hover:underline"
                            >
                              {member.display_name}
                            </Link>
                            <p className="mt-0.5 truncate text-xs text-slate-500">
                              {member.email ?? member.phone ?? 'No contact linked'}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Badge tone={member.role === 'admin' ? 'indigo' : 'slate'}>
                            {member.role}
                          </Badge>
                          <Badge tone={member.is_active ? 'emerald' : 'amber'}>
                            {member.is_active
                              ? 'Active'
                              : `Inactive${member.inactive_reason ? ` · ${INACTIVE_REASON_LABELS[member.inactive_reason]}` : ''}`}
                          </Badge>
                        </div>
                      </div>

                      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
                        <div className="space-y-0.5 text-slate-500">
                          <div>Joined: <span className="font-medium text-slate-700">{member.joined_on}</span></div>
                          <div>
                            Opening:{' '}
                            <span className="font-mono-num font-semibold text-slate-800">
                              {formatBdt(member.initial_opening_balance_paisa)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          {canReorder && (
                            <>
                              <button
                                type="button"
                                disabled={members[0]?.id === member.id || reorderMutation.isPending}
                                aria-label={`Move ${member.display_name} up`}
                                title="Move up"
                                onClick={() => moveMember(member.id, -1)}
                                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-violet-700 disabled:cursor-not-allowed disabled:opacity-30"
                              >
                                <ArrowUp className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                disabled={
                                  members[members.length - 1]?.id === member.id ||
                                  reorderMutation.isPending
                                }
                                aria-label={`Move ${member.display_name} down`}
                                title="Move down"
                                onClick={() => moveMember(member.id, 1)}
                                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-violet-700 disabled:cursor-not-allowed disabled:opacity-30"
                              >
                                <ArrowDown className="h-4 w-4" />
                              </button>
                            </>
                          )}
                          <Link
                            to={`/members/${member.id}`}
                            aria-label={`View ${member.display_name} history`}
                            className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          >
                            <Eye className="h-4 w-4" />
                          </Link>
                          <RoleGuard allowed={['admin']}>
                            <button
                              type="button"
                              aria-label={`Edit ${member.display_name}`}
                              onClick={() => {
                                setEditingMember(member);
                                setFormOpen(true);
                              }}
                              className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={isLastActiveAdmin}
                              title={isLastActiveAdmin ? lockTitle : undefined}
                              aria-label={
                                member.is_active
                                  ? `Deactivate ${member.display_name}`
                                  : `Activate ${member.display_name}`
                              }
                              onClick={() => toggleActiveMutation.mutate(member)}
                              className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              {member.is_active ? (
                                <UserX className="h-4 w-4" />
                              ) : (
                                <UserCheck className="h-4 w-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isLastActiveAdmin}
                              title={isLastActiveAdmin ? lockTitle : undefined}
                              aria-label={`Delete ${member.display_name}`}
                              onClick={() => {
                                setDeleteResult(null);
                                setDeleteTarget(member);
                              }}
                              className="rounded-md p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </RoleGuard>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
          ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-2.5 pr-4">Member</th>
                      <th className="px-3 py-2.5">Role</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Joined</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Initial Opening</th>
                      <th className="py-2.5 pl-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((member, mIdx) => (
                      <tr key={member.id} className="hover:bg-slate-50/70">
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-2.5">
                            <MemberAvatar member={member} size="md" colorIndex={mIdx} />
                            <div>
                              <Link
                                to={`/members/${member.id}`}
                                className="font-semibold text-slate-900 hover:text-emerald-700 hover:underline"
                              >
                                {member.display_name}
                              </Link>
                              <div className="text-xs whitespace-nowrap text-slate-500">
                                {member.email ?? member.phone ?? 'No contact linked'}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <Badge tone={member.role === 'admin' ? 'indigo' : 'slate'}>
                            {member.role}
                          </Badge>
                        </td>
                        <td className="px-3 py-3">
                          <Badge tone={member.is_active ? 'emerald' : 'amber'}>
                            {member.is_active
                              ? 'Active'
                              : `Inactive${member.inactive_reason ? ` · ${INACTIVE_REASON_LABELS[member.inactive_reason]}` : ''}`}
                          </Badge>
                        </td>
                        <td className="px-3 py-3 text-xs whitespace-nowrap text-slate-600">
                          {member.joined_on}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right text-xs whitespace-nowrap text-slate-700">
                          {formatBdt(member.initial_opening_balance_paisa)}
                        </td>
                        <td className="py-3 pl-3">
                        <div className="flex items-center justify-end gap-1">
                          {canReorder && (
                            <>
                              <button
                                type="button"
                                disabled={members[0]?.id === member.id || reorderMutation.isPending}
                                aria-label={`Move ${member.display_name} up`}
                                title="Move up (applies across Dashboard, Meals & Reports)"
                                onClick={() => moveMember(member.id, -1)}
                                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-violet-700 disabled:cursor-not-allowed disabled:opacity-30"
                              >
                                <ArrowUp className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                disabled={
                                  members[members.length - 1]?.id === member.id ||
                                  reorderMutation.isPending
                                }
                                aria-label={`Move ${member.display_name} down`}
                                title="Move down (applies across Dashboard, Meals & Reports)"
                                onClick={() => moveMember(member.id, 1)}
                                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-violet-700 disabled:cursor-not-allowed disabled:opacity-30"
                              >
                                <ArrowDown className="h-4 w-4" />
                              </button>
                            </>
                          )}
                          <Link
                            to={`/members/${member.id}`}
                            aria-label={`View ${member.display_name} history`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          >
                            <Eye className="h-4 w-4" />
                          </Link>

                          <RoleGuard allowed={['admin']}>
                            <button
                              type="button"
                              aria-label={`Edit ${member.display_name}`}
                              onClick={() => {
                                setEditingMember(member);
                                setFormOpen(true);
                              }}
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>

                            {(() => {
                              const isLastActiveAdmin =
                                member.role === 'admin' && member.is_active && activeAdminCount <= 1;
                              const lockTitle =
                                'Promote another member to Admin before deactivating or deleting the last Admin.';
                              return (
                                <>
                                  <button
                                    type="button"
                                    disabled={isLastActiveAdmin}
                                    title={isLastActiveAdmin ? lockTitle : undefined}
                                    aria-label={
                                      member.is_active
                                        ? `Deactivate ${member.display_name}`
                                        : `Activate ${member.display_name}`
                                    }
                                    onClick={() => toggleActiveMutation.mutate(member)}
                                    className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-35"
                                  >
                                    {member.is_active ? (
                                      <UserX className="h-4 w-4" />
                                    ) : (
                                      <UserCheck className="h-4 w-4" />
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isLastActiveAdmin}
                                    title={isLastActiveAdmin ? lockTitle : undefined}
                                    aria-label={`Delete ${member.display_name}`}
                                    onClick={() => {
                                      setDeleteResult(null);
                                      setDeleteTarget(member);
                                    }}
                                    className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-35"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </>
                              );
                            })()}
                          </RoleGuard>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      <MemberFormModal
        open={formOpen}
        editingMember={editingMember}
        onClose={() => setFormOpen(false)}
      />

      {/* Safe Deletion / Deactivation Confirmation Dialog */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteResult(null);
        }}
        title={`Remove Member: ${deleteTarget?.display_name ?? ''}`}
        description="Permanent deletion is permitted only if this member has zero historical records."
      >
        <div className="space-y-4">
          {!deleteResult ? (
            <p className="text-sm text-slate-600">
              If <span className="font-semibold text-slate-900">{deleteTarget?.display_name}</span>{' '}
              has any recorded meals, deposits, expenses, guests, or ledger entries, permanent
              deletion will be blocked to protect accounting integrity. You can safely mark them{' '}
              <strong>Inactive</strong> instead.
            </p>
          ) : (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <p className="font-semibold">Permanent Deletion Blocked</p>
                  <p className="mt-1">{deleteResult.reason}</p>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
            <Button
              variant="secondary"
              onClick={() => {
                setDeleteTarget(null);
                setDeleteResult(null);
              }}
            >
              Cancel
            </Button>

            {deleteTarget?.is_active && (
              <Button
                variant="secondary"
                loading={toggleActiveMutation.isPending}
                onClick={async () => {
                  if (!deleteTarget) return;
                  await toggleActiveMutation.mutateAsync(deleteTarget);
                  setDeleteTarget(null);
                  setDeleteResult(null);
                }}
              >
                Mark Inactive Instead
              </Button>
            )}

            {!deleteResult && (
              <Button
                variant="danger"
                loading={deleteMutation.isPending}
                onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
              >
                Attempt Permanent Delete
              </Button>
            )}
          </div>
        </div>
      </Modal>
        </>
      )}
    </div>
  );
}
