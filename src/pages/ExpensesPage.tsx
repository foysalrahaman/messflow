import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Ban, Check, Eye, Paperclip, Pencil, Plus, Receipt, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { RoleGuard } from '@/components/auth/RoleGuard';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  CurrencyText,
  EmptyState,
  FieldLabel,
  Modal,
  PageHeader,
  SkeletonRow,
  StatCard,
  Tabs,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { computeMonthAccounting } from '@/lib/accounting';
import { normalizeAppError } from '@/lib/errors';
import { formatBdt, parseBdtToPaisa } from '@/lib/money';
import type {
  Expense,
  ExpenseCategory,
  Member,
  PaymentMethod,
  PaymentSource,
  ReimbursementPayout,
} from '@/types/domain';

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  food_market: 'Food / Market',
  household_essentials: 'Household essentials',
  utilities: 'Utilities',
  cleaning: 'Cleaning',
  maintenance: 'Maintenance',
  other: 'Other',
};

const expenseSchema = z.object({
  description: z.string().trim().min(2, 'Title is required'),
  amount_bdt: z
    .string()
    .trim()
    .refine((v) => {
      try {
        return parseBdtToPaisa(v) > 0;
      } catch {
        return false;
      }
    }, 'Enter a positive BDT amount (max 2 decimals)'),
  category: z.enum([
    'food_market',
    'household_essentials',
    'utilities',
    'cleaning',
    'maintenance',
    'other',
  ]),
  allocation_rule: z.enum(['meal_rate', 'equal_active', 'meal_proportional']),
  expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid date required'),
  payment_source: z.enum(['central_fund', 'personal_member']),
  paid_by_member_id: z.string(),
  notes: z.string().trim(),
  receipt_path: z.string().trim(),
  correction_reason: z.string().trim(),
});

type ExpenseValues = z.infer<typeof expenseSchema>;

const reimburseSchema = z.object({
  amount_bdt: z
    .string()
    .trim()
    .refine((v) => {
      try {
        return parseBdtToPaisa(v) > 0;
      } catch {
        return false;
      }
    }, 'Enter a positive BDT amount'),
  payout_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid date required'),
  payment_method: z.enum(['cash', 'bkash', 'nagad', 'bank', 'other']),
  reference_note: z.string().trim(),
});

type ReimburseValues = z.infer<typeof reimburseSchema>;

interface ParsedExpenseLine {
  item: string;
  amountPaisa: number | null;
  raw: string;
}

/**
 * Safely evaluates basic arithmetic expressions (+, -, *, /, parentheses)
 * without using eval() or Function().
 */
function safeEvalArithmetic(expr: string): number | null {
  const normalized = expr.replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
  if (!normalized || !/^[0-9+\-*/().]+$/.test(normalized)) return null;

  let pos = 0;
  const parseExpr = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (pos < normalized.length && (normalized[pos] === '+' || normalized[pos] === '-')) {
      const op = normalized[pos++];
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;
    while (pos < normalized.length && (normalized[pos] === '*' || normalized[pos] === '/')) {
      const op = normalized[pos++];
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/') {
        if (right === 0) return null;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  };

  const parseFactor = (): number | null => {
    if (pos >= normalized.length) return null;
    if (normalized[pos] === '(') {
      pos++;
      const inner = parseExpr();
      if (inner === null || normalized[pos] !== ')') return null;
      pos++;
      return inner;
    }
    if (normalized[pos] === '+' || normalized[pos] === '-') {
      const sign = normalized[pos++] === '-' ? -1 : 1;
      const val = parseFactor();
      return val === null ? null : sign * val;
    }
    const start = pos;
    while (pos < normalized.length && /[0-9.]/.test(normalized[pos])) {
      pos++;
    }
    if (start === pos) return null;
    const num = Number(normalized.slice(start, pos));
    return Number.isFinite(num) ? num : null;
  };

  const result = parseExpr();
  if (result === null || pos !== normalized.length || !Number.isFinite(result)) return null;
  return result;
}

/**
 * Evaluates trailing `expr=` on any line inside the Description textarea
 * (e.g. "Rice - 65*5=" -> "Rice - 65*5=325").
 */
export function autoEvaluateInlineEquals(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const match = /^(.*?)([0-9][0-9\s.+\-*/×xX÷()]*)\s*=\s*$/.exec(line);
      if (!match) return line;
      const prefix = match[1];
      const expr = match[2];
      // Require at least one math operator so plain numbers don't auto-append
      if (!/[+\-*/×xX÷]/.test(expr)) return line;
      const value = safeEvalArithmetic(expr);
      if (value === null || value < 0) return line;
      const formatted = Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
      return `${prefix}${expr.trimEnd()}=${formatted}`;
    })
    .join('\n');
}

/**
 * Extracts optional itemized cost lines from multi-line expense descriptions
 * (e.g. "Rice 10kg - 650", "Chicken: 320.50", "Potato 120 tk").
 */
export function parseExpenseItemLines(notes: string | null | undefined): {
  lines: ParsedExpenseLine[];
  parsedSumPaisa: number;
  numericLineCount: number;
} {
  if (!notes || !notes.trim()) {
    return { lines: [], parsedSumPaisa: 0, numericLineCount: 0 };
  }
  const rawLines = notes
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const lines: ParsedExpenseLine[] = [];
  let parsedSumPaisa = 0;
  let numericLineCount = 0;

  for (const raw of rawLines) {
    const sepMatch = /^(.+?)(?:\s*[-:=–—]+\s*|\s+)(?:৳|tk|bdt)?\s*(\d+(?:\.\d{1,2})?)\s*(?:tk|taka|bdt|৳)?$/i.exec(
      raw,
    );
    if (sepMatch) {
      const itemLabel = sepMatch[1].trim();
      const numStr = sepMatch[2];
      try {
        const paisa = parseBdtToPaisa(numStr);
        if (paisa > 0 && itemLabel.length > 0) {
          lines.push({ item: itemLabel, amountPaisa: paisa, raw });
          parsedSumPaisa += paisa;
          numericLineCount += 1;
          continue;
        }
      } catch {
        // Fall through to plain line
      }
    }
    lines.push({ item: raw, amountPaisa: null, raw });
  }

  return { lines, parsedSumPaisa, numericLineCount };
}

function ExpenseFormModal({
  open,
  editingExpense,
  activeMonthId,
  members,
  onClose,
}: {
  open: boolean;
  editingExpense: Expense | null;
  activeMonthId: string;
  members: Member[];
  onClose: () => void;
}) {
  const { repository, currentMember } = useAuth();
  const queryClient = useQueryClient();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const today = new Date().toISOString().slice(0, 10);
  const defaultDate = today.startsWith(activeMonthId) ? today : `${activeMonthId}-01`;

  const {
    register,
    watch,
    setValue,
    reset,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ExpenseValues>({
    resolver: zodResolver(expenseSchema),
  });

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    setIdempotencyKey(crypto.randomUUID());
    if (editingExpense) {
      reset({
        description: editingExpense.description,
        amount_bdt: (editingExpense.amount_paisa / 100).toFixed(2),
        category: editingExpense.category,
        allocation_rule:
          editingExpense.allocation_rule === 'custom'
            ? 'equal_active'
            : editingExpense.allocation_rule,
        expense_date: editingExpense.expense_date,
        payment_source: editingExpense.payment_source,
        paid_by_member_id: editingExpense.paid_by_member_id ?? '',
        notes: editingExpense.notes ?? '',
        receipt_path: editingExpense.receipt_path ?? '',
        correction_reason: '',
      });
    } else {
      reset({
        description: '',
        amount_bdt: '',
        category: 'food_market',
        allocation_rule: 'meal_rate',
        expense_date: defaultDate,
        payment_source: 'central_fund',
        paid_by_member_id: currentMember?.id ?? members[0]?.id ?? '',
        notes: '',
        receipt_path: '',
        correction_reason: 'Initial entry',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingExpense, defaultDate, currentMember?.id, reset]);

  const watchedCategory = watch('category');
  const watchedSource = watch('payment_source');
  const watchedNotes = watch('notes');
  const isFood = watchedCategory === 'food_market';
  const parsedNotesSummary = useMemo(() => parseExpenseItemLines(watchedNotes), [watchedNotes]);

  const onSubmit = async (values: ExpenseValues) => {
    if (!currentMember) return;
    setSubmitError(null);
    if (values.payment_source === 'personal_member' && !values.paid_by_member_id) {
      setSubmitError('Select the member who paid personally.');
      return;
    }

    const amountPaisa = parseBdtToPaisa(values.amount_bdt);
    const rule = values.category === 'food_market' ? 'meal_rate' : values.allocation_rule === 'meal_rate' ? 'equal_active' : values.allocation_rule;

    try {
      if (editingExpense) {
        if (!values.correction_reason.trim()) {
          setSubmitError('A correction reason is required.');
          return;
        }
        await repository.correctExpense(
          {
            original_expense_id: editingExpense.id,
            idempotency_key: idempotencyKey,
            expense_date: values.expense_date,
            category: values.category,
            allocation_rule: rule,
            amount_paisa: amountPaisa,
            description: values.description,
            notes: values.notes || null,
            payment_source: values.payment_source as PaymentSource,
            paid_by_member_id:
              values.payment_source === 'personal_member' ? values.paid_by_member_id : null,
            receipt_path: values.receipt_path || null,
            reason: values.correction_reason,
          },
          currentMember.id,
        );
      } else {
        await repository.recordExpense(
          {
            idempotency_key: idempotencyKey,
            expense_date: values.expense_date,
            category: values.category,
            allocation_rule: rule,
            amount_paisa: amountPaisa,
            description: values.description,
            notes: values.notes || null,
            payment_source: values.payment_source as PaymentSource,
            paid_by_member_id:
              values.payment_source === 'personal_member' ? values.paid_by_member_id : null,
            receipt_path: values.receipt_path || null,
          },
          currentMember.id,
        );
      }

      setIdempotencyKey(crypto.randomUUID());
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['month-data'] }),
        queryClient.invalidateQueries({ queryKey: ['all-months-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['header-fb-notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['comm-unread-count'] }),
        queryClient.invalidateQueries({ queryKey: ['header-chat-preview'] }),
      ]);
      onClose();
    } catch (err) {
      setSubmitError(normalizeAppError(err).message);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingExpense ? `Edit Expense · ${editingExpense.expense_code}` : 'New Expense'}
      description={
        editingExpense
          ? 'Updates replace the prior entry cleanly in the audit trail.'
          : undefined
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <FieldLabel htmlFor="exp-desc" label="Title" required error={errors.description?.message}>
          <input
            id="exp-desc"
            {...register('description')}
            placeholder="e.g., Boro Bazar"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </FieldLabel>

        <FieldLabel htmlFor="exp-notes" label="Description">
          {(() => {
            const notesField = register('notes');
            return (
              <textarea
                id="exp-notes"
                rows={4}
                {...notesField}
                onChange={(e) => {
                  const isDelete =
                    (e.nativeEvent as InputEvent | undefined)?.inputType?.startsWith('delete') ?? false;
                  const evaluated = isDelete ? e.target.value : autoEvaluateInlineEquals(e.target.value);
                  if (evaluated !== e.target.value) {
                    setValue('notes', evaluated, { shouldDirty: true });
                  } else {
                    void notesField.onChange(e);
                  }
                }}
                placeholder={'Rice - 65*5=325\nChicken - 320\nVegetables - 140'}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            );
          })()}
          {parsedNotesSummary.numericLineCount > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700">
              <span>
                {parsedNotesSummary.numericLineCount} items ·{' '}
                <strong className="font-mono-num text-slate-900">
                  {formatBdt(parsedNotesSummary.parsedSumPaisa)}
                </strong>
              </span>
              <button
                type="button"
                onClick={() =>
                  setValue('amount_bdt', (parsedNotesSummary.parsedSumPaisa / 100).toFixed(2), {
                    shouldValidate: true,
                  })
                }
                className="rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800"
              >
                Apply to Amount ({formatBdt(parsedNotesSummary.parsedSumPaisa)})
              </button>
            </div>
          )}
        </FieldLabel>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FieldLabel htmlFor="exp-amt" label="Amount (BDT)" required error={errors.amount_bdt?.message}>
            <input
              id="exp-amt"
              {...register('amount_bdt')}
              placeholder="500.00"
              className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>

          <FieldLabel htmlFor="exp-date" label="Date" required error={errors.expense_date?.message}>
            <input
              id="exp-date"
              type="date"
              {...register('expense_date')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FieldLabel
            htmlFor="exp-cat"
            label="Category"
            required
            hint={isFood ? 'Included in Mill Rate' : 'Shared bill'}
          >
            <select
              id="exp-cat"
              {...register('category')}
              onChange={(e) => {
                const cat = e.target.value as ExpenseCategory;
                setValue('category', cat);
                setValue('allocation_rule', cat === 'food_market' ? 'meal_rate' : 'equal_active');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </FieldLabel>

          {!isFood && (
            <FieldLabel htmlFor="exp-rule" label="Non-Food Split Rule">
              <select
                id="exp-rule"
                {...register('allocation_rule')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="equal_active">Equal Split (Active Members)</option>
                <option value="meal_proportional">Proportional to Meal Units</option>
              </select>
            </FieldLabel>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FieldLabel
            htmlFor="exp-source"
            label="Payment Source"
            required
            hint={
              watchedSource === 'personal_member'
                ? 'Reimbursable from mess fund'
                : 'Deducted from mess cash'
            }
          >
            <select
              id="exp-source"
              {...register('payment_source')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="central_fund">Mess Fund</option>
              <option value="personal_member">Personal Payment</option>
            </select>
          </FieldLabel>

          {watchedSource === 'personal_member' && (
            <FieldLabel htmlFor="exp-payer" label="Member Who Paid" required>
              <select
                id="exp-payer"
                {...register('paid_by_member_id')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.display_name}
                  </option>
                ))}
              </select>
            </FieldLabel>
          )}
        </div>

        <FieldLabel htmlFor="exp-receipt" label="Receipt (Optional)">
          <div className="flex items-center gap-2">
            <input
              id="exp-receipt"
              {...register('receipt_path')}
              placeholder="Filename or link"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <label className="inline-flex cursor-pointer items-center rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">
              <Paperclip className="h-3.5 w-3.5" />
              <input
                type="file"
                accept="image/*,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) setValue('receipt_path', file.name);
                }}
              />
            </label>
          </div>
        </FieldLabel>

        {editingExpense && (
          <FieldLabel htmlFor="exp-reason" label="Correction Reason" required>
            <input
              id="exp-reason"
              {...register('correction_reason')}
              placeholder="Explain why this expense is being corrected"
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
            {editingExpense ? 'Save Changes' : 'Save Expense'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function PayReimbursementModal({
  target,
  activeMonthId,
  onClose,
}: {
  target: { memberId: string; memberName: string; unpaidPaisa: number } | null;
  activeMonthId: string;
  onClose: () => void;
}) {
  const { repository, currentMember } = useAuth();
  const queryClient = useQueryClient();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const today = new Date().toISOString().slice(0, 10);
  const defaultDate = today.startsWith(activeMonthId) ? today : `${activeMonthId}-01`;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ReimburseValues>({
    resolver: zodResolver(reimburseSchema),
    values: {
      amount_bdt: target ? (target.unpaidPaisa / 100).toFixed(2) : '',
      payout_date: defaultDate,
      payment_method: 'cash',
      reference_note: '',
    },
  });

  const onSubmit = async (values: ReimburseValues) => {
    if (!currentMember || !target) return;
    setSubmitError(null);
    try {
      await repository.payReimbursement(
        {
          idempotency_key: idempotencyKey,
          member_id: target.memberId,
          amount_paisa: parseBdtToPaisa(values.amount_bdt),
          payout_at: `${values.payout_date}T12:00:00.000Z`,
          payment_method: values.payment_method as PaymentMethod,
          reference_note: values.reference_note || null,
        },
        currentMember.id,
      );
      setIdempotencyKey(crypto.randomUUID());
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['month-data'] }),
        queryClient.invalidateQueries({ queryKey: ['all-months-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['header-fb-notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['comm-unread-count'] }),
        queryClient.invalidateQueries({ queryKey: ['header-chat-preview'] }),
      ]);
      onClose();
    } catch (err) {
      setSubmitError(normalizeAppError(err).message);
    }
  };

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={`Pay Reimbursement: ${target?.memberName ?? ''}`}
      description={`Unpaid personal expense payable: ${target ? formatBdt(target.unpaidPaisa) : ''}. Deducts Central Fund cash without double-counting expenses.`}
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FieldLabel htmlFor="rmb-amt" label="Payout Amount (BDT)" required error={errors.amount_bdt?.message}>
            <input
              id="rmb-amt"
              {...register('amount_bdt')}
              className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
          <FieldLabel htmlFor="rmb-date" label="Payout Date" required error={errors.payout_date?.message}>
            <input
              id="rmb-date"
              type="date"
              {...register('payout_date')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FieldLabel htmlFor="rmb-method" label="Method" required>
            <select
              id="rmb-method"
              {...register('payment_method')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="cash">Cash</option>
              <option value="bkash">bKash</option>
              <option value="nagad">Nagad</option>
              <option value="bank">Bank</option>
              <option value="other">Other</option>
            </select>
          </FieldLabel>
          <FieldLabel htmlFor="rmb-note" label="Reference / Note">
            <input
              id="rmb-note"
              {...register('reference_note')}
              placeholder="Optional note"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
        </div>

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
            Confirm Payout
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ExpenseDetailsModal({
  expense,
  memberNameMap,
  canEdit,
  onEdit,
  onClose,
}: {
  expense: Expense | null;
  memberNameMap: Map<string, string>;
  canEdit: boolean;
  onEdit: (expense: Expense) => void;
  onClose: () => void;
}) {
  if (!expense) return null;
  const parsed = parseExpenseItemLines(expense.notes);

  return (
    <Modal
      open={Boolean(expense)}
      onClose={onClose}
      title={expense.description}
      description={`${expense.expense_code} · ${expense.expense_date}`}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={expense.is_food_eligible ? 'teal' : 'indigo'}>
            {CATEGORY_LABELS[expense.category]}
          </Badge>
          {expense.payment_source === 'central_fund' ? (
            <Badge tone="slate">Central Mess Fund</Badge>
          ) : (
            <Badge tone="amber">
              Paid Personally by {memberNameMap.get(expense.paid_by_member_id ?? '') ?? 'Member'}
            </Badge>
          )}
          <Badge
            tone={
              expense.is_reversed
                ? 'rose'
                : expense.approval_status === 'pending'
                  ? 'amber'
                  : expense.approval_status === 'rejected'
                    ? 'rose'
                    : 'emerald'
            }
          >
            {expense.is_reversed ? 'Reversed' : expense.approval_status}
          </Badge>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Item Breakdown
          </p>

          {parsed.lines.length === 0 ? (
            <p className="text-sm text-slate-500">
              No breakdown recorded.
            </p>
          ) : (
            <ul className="divide-y divide-slate-200/80 rounded-lg border border-slate-200 bg-white">
              {parsed.lines.map((line, index) => (
                <li
                  key={`${index}-${line.raw}`}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                >
                  <span className="text-slate-800">
                    <span className="font-mono-num mr-2 text-xs text-slate-400">
                      {String(index + 1).padStart(2, '0')}.
                    </span>
                    {line.item}
                  </span>
                  <span className="font-mono-num shrink-0 font-medium text-slate-900">
                    {line.amountPaisa !== null ? formatBdt(line.amountPaisa) : '—'}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {parsed.numericLineCount > 0 && parsed.parsedSumPaisa !== expense.amount_paisa && (
            <div className="mt-2 flex items-center justify-between px-1 text-xs text-slate-500">
              <span>Items Subtotal ({parsed.numericLineCount})</span>
              <span className="font-mono-num">{formatBdt(parsed.parsedSumPaisa)}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3 dark:border-teal-500/30 dark:bg-teal-950/40">
          <span className="text-sm font-semibold text-teal-900 dark:text-teal-200">Total Amount</span>
          <span className="font-mono-num text-lg font-bold text-teal-900 dark:text-teal-300">
            {formatBdt(expense.amount_paisa)}
          </span>
        </div>

        {expense.receipt_path && (
          <div className="text-xs text-slate-600">
            <span className="font-semibold">Receipt:</span> {expense.receipt_path}
          </div>
        )}

        {expense.is_reversed && expense.reversal_reason && (
          <AlertBanner
            tone="warning"
            title="Expense Reversed"
            description={`Reason: ${expense.reversal_reason}`}
          />
        )}

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
          {canEdit && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                onClose();
                onEdit(expense);
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit / Correct
            </Button>
          )}
          <Button type="button" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function ExpensesPage({
  activeMonthId,
  members,
}: {
  activeMonthId: string;
  members: Member[];
}) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'expenses' | 'reimbursements' | 'archived'>('expenses');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'central_fund' | 'personal_member'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [detailExpense, setDetailExpense] = useState<Expense | null>(null);
  const [reverseExpenseTarget, setReverseExpenseTarget] = useState<Expense | null>(null);
  const [reverseReimbTarget, setReverseReimbTarget] = useState<ReimbursementPayout | null>(null);
  const [reimburseTarget, setReimburseTarget] = useState<{
    memberId: string;
    memberName: string;
    unpaidPaisa: number;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const monthQuery = useQuery({
    queryKey: ['month-data', activeMonthId],
    queryFn: () => repository.getMonthData(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const extraChargesQuery = useQuery({
    queryKey: ['extra-charges', activeMonthId],
    queryFn: () => repository.listExtraCharges(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const data = monthQuery.data;
  const isClosed = data?.month.status === 'closed';
  const canRecord = Boolean(currentMember && currentMember.role !== 'viewer' && !isClosed);
  const isPrivileged = currentMember?.role === 'admin' || currentMember?.role === 'manager';

  const accounting = useMemo(() => {
    if (!data) return null;
    return computeMonthAccounting({
      month: data.month,
      members,
      mealEntries: data.mealEntries,
      guestMealEntries: data.guestMealEntries,
      deposits: data.deposits,
      expenses: data.expenses,
      reimbursements: data.reimbursements,
      otherIncomes: data.otherIncomes,
      extraCharges: extraChargesQuery.data ?? [],
    });
  }, [data, members, extraChargesQuery.data]);

  const [keptReimbKeys, setKeptReimbKeys] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('messflow_kept_reimb_v1');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const keepInAccount = (memberId: string, unpaidPaisa: number) => {
    const key = `${activeMonthId}:${memberId}:${unpaidPaisa}`;
    setKeptReimbKeys((prev) => {
      if (prev.includes(key)) return prev;
      const next = [...prev, key];
      try {
        window.localStorage.setItem('messflow_kept_reimb_v1', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const unpaidMembers = useMemo(
    () =>
      (accounting?.memberSummaries ?? []).filter(
        (m) =>
          m.unpaidReimbursementPaisa > 0 &&
          !keptReimbKeys.includes(`${activeMonthId}:${m.memberId}:${m.unpaidReimbursementPaisa}`),
      ),
    [accounting, keptReimbKeys, activeMonthId],
  );

  const memberNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) map.set(m.id, m.display_name);
    return map;
  }, [members]);

  const approveMutation = useMutation({
    mutationFn: async (vars: { id: string; approve: boolean; reason?: string | null }) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.approveExpense(vars.id, vars.approve, currentMember.id, vars.reason);
    },
    onSuccess: async () => {
      setActionError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] }),
        queryClient.invalidateQueries({ queryKey: ['all-months-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['header-fb-notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['comm-unread-count'] }),
        queryClient.invalidateQueries({ queryKey: ['header-chat-preview'] }),
      ]);
    },
    onError: (err) => setActionError(normalizeAppError(err).message),
  });

  const reverseExpenseMutation = useMutation({
    mutationFn: async (vars: { id: string; reason: string }) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.reverseExpense(vars.id, vars.reason, currentMember.id);
    },
    onSuccess: async () => {
      setActionError(null);
      setReverseExpenseTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] });
    },
    onError: (err) => setActionError(normalizeAppError(err).message),
  });

  const restoreExpenseMutation = useMutation({
    mutationFn: async (expenseId: string) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.restoreExpense(expenseId, currentMember.id);
    },
    onSuccess: async () => {
      setActionError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] }),
        queryClient.invalidateQueries({ queryKey: ['all-months-summary'] }),
      ]);
    },
    onError: (err) => setActionError(normalizeAppError(err).message),
  });

  const deleteReversedExpenseMutation = useMutation({
    mutationFn: async (expenseId: string) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.deleteReversedExpense(expenseId, currentMember.id);
    },
    onSuccess: async () => {
      setActionError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] }),
        queryClient.invalidateQueries({ queryKey: ['audit-logs'] }),
      ]);
    },
    onError: (err) => setActionError(normalizeAppError(err).message),
  });

  const reverseReimbMutation = useMutation({
    mutationFn: async (vars: { id: string; reason: string }) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.reverseReimbursement(vars.id, vars.reason, currentMember.id);
    },
    onSuccess: async () => {
      setActionError(null);
      setReverseReimbTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] });
    },
    onError: (err) => setActionError(normalizeAppError(err).message),
  });

  const expenses = data?.expenses ?? [];
  const postedExpenses = useMemo(() => expenses.filter((e) => !e.is_reversed), [expenses]);
  const pendingExpenses = useMemo(
    () => postedExpenses.filter((e) => e.approval_status === 'pending'),
    [postedExpenses],
  );
  const archivedExpenses = useMemo(() => expenses.filter((e) => e.is_reversed), [expenses]);
  const isAdmin = currentMember?.role === 'admin';
  const isAdminOrManager = currentMember?.role === 'admin' || currentMember?.role === 'manager';

  const filteredExpenses = useMemo(() => {
    const baseList = tab === 'archived' && isAdminOrManager ? archivedExpenses : postedExpenses;
    const q = search.trim().toLowerCase();
    return baseList.filter((e) => {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (sourceFilter !== 'all' && e.payment_source !== sourceFilter) return false;
      if (!q) return true;
      const payer = e.paid_by_member_id ? (memberNameMap.get(e.paid_by_member_id) ?? '').toLowerCase() : 'central fund';
      return (
        e.expense_code.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        (e.notes?.toLowerCase().includes(q) ?? false) ||
        payer.includes(q)
      );
    });
  }, [tab, isAdminOrManager, archivedExpenses, postedExpenses, categoryFilter, sourceFilter, search, memberNameMap]);

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Expenses & Reimbursements', 'খরচ ও রিইম্বার্সমেন্ট')}
        subtitle={`${activeMonthId} · ${t('Food expenses enter the Mill Rate; personal payments create reimbursement payables', 'খাবারের খরচ মিল রেটে যোগ হয়; ব্যক্তিগত পেমেন্ট অ্যাকাউন্টে ক্রেডিট হয়')}`}
        badge={
          <Badge tone={isClosed ? 'slate' : 'emerald'}>
            {isClosed ? t('Month Closed', 'মাস ক্লোজড') : t('Open Month', 'চলতি মাস')}
          </Badge>
        }
        actions={
          canRecord && (
            <Button
              onClick={() => {
                setEditingExpense(null);
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              {t('Record Expense', 'খরচ যোগ করুন')}
            </Button>
          )
        }
      />

      {actionError && <AlertBanner tone="error" title="Expense action failed" description={actionError} />}

      {isAdmin && pendingExpenses.length > 0 && (
        <AlertBanner
          tone="warning"
          title={t(
            `${pendingExpenses.length} Expense Request(s) Pending Approval`,
            `${pendingExpenses.length}টি খরচের অনুরোধ অনুমোদনের অপেক্ষায়`,
          )}
          description={t(
            'Approve or reject pending member expenses below. Pending expenses do not affect official balances.',
            'নিচের অপেক্ষমাণ খরচগুলো অনুমোদন বা বাতিল করুন। অনুমোদনের আগে এগুলো অফিশিয়াল হিসাবে যোগ হবে না।',
          )}
        />
      )}

      {unpaidMembers.map((m) => (
        <AlertBanner
          key={m.memberId}
          tone="warning"
          title={`Personal Spend Credit: ${m.displayName} (${formatBdt(m.unpaidReimbursementPaisa)})`}
          description={`Already credited to ${m.displayName}'s mess account (+${formatBdt(m.unpaidReimbursementPaisa)}) · Only pay cash back if returning from Central Fund`}
          action={
            !isClosed && (
              <RoleGuard allowed={['admin', 'manager']}>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => keepInAccount(m.memberId, m.unpaidReimbursementPaisa)}
                  >
                    Keep in Account ✓
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setReimburseTarget({
                        memberId: m.memberId,
                        memberName: m.displayName,
                        unpaidPaisa: m.unpaidReimbursementPaisa,
                      })
                    }
                  >
                    Pay Cash Back
                  </Button>
                </div>
              </RoleGuard>
            )
          }
        />
      ))}

      {accounting && (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <StatCard
            label={t('Food / Market Pool', 'খাবার / বাজার খরচ')}
            value={formatBdt(accounting.eligibleFoodExpensePaisa)}
            hint={t('Included in Mill Rate', 'মিল রেটে অন্তর্ভুক্ত')}
            icon={<Receipt className="h-4 w-4" />}
          />
          <StatCard
            label={t('Household & Utilities Pool', 'হাউসহোল্ড ও ইউটিলিটিজ')}
            value={formatBdt(accounting.householdExpensePaisa)}
            hint={t('Allocated separately from Mill Rate', 'মিল রেটের বাইরে আলাদাভাবে বণ্টিত')}
          />
          <StatCard
            label={t('Total Approved Expenses', 'মোট অনুমোদিত খরচ')}
            value={formatBdt(accounting.totalExpensesPaisa)}
            hint={`${t('Central Fund paid', 'মেস ফান্ড থেকে')}: ${formatBdt(accounting.fundSummary.fundPaidExpensesPaisa)}`}
            highlighted
          />
        </div>
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: 'expenses', label: t('Expense Ledger', 'খরচের খাতা'), count: postedExpenses.length },
          {
            id: 'reimbursements',
            label: t('Reimbursement Payouts', 'টাকা ফেরত তালিকা'),
            count: data?.reimbursements.length ?? 0,
          },
          ...(isAdminOrManager
            ? [{ id: 'archived' as const, label: t('Archived / Reversed', 'আর্কাইভ / বাতিল'), count: archivedExpenses.length }]
            : []),
        ]}
      />

      <Card className="space-y-4 p-4">
        {tab === 'expenses' || tab === 'archived' ? (
          <>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative w-full lg:max-w-xs">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search title, code, or member..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pr-3 pl-9 text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter by category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="all">All Categories</option>
                  {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by payment source"
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value as typeof sourceFilter)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="all">All Sources</option>
                  <option value="central_fund">Central Fund</option>
                  <option value="personal_member">Personal Member</option>
                </select>
              </div>
            </div>

            {monthQuery.isLoading ? (
              <SkeletonRow rows={4} />
            ) : (
              <ResponsiveTable
                rows={filteredExpenses}
                keyExtractor={(e) => e.id}
                emptyState={
                  <EmptyState
                    icon={<Receipt className="h-5 w-5" />}
                    title="No expenses recorded"
                    description="Log market food purchases or household/utility expenses here."
                  />
                }
                columns={[
                  {
                    key: 'desc',
                    header: 'Expense',
                    render: (e) => {
                      const parsed = parseExpenseItemLines(e.notes);
                      return (
                        <div>
                          <button
                            type="button"
                            onClick={() => setDetailExpense(e)}
                            className="text-left font-semibold text-slate-900 hover:text-teal-700 hover:underline"
                          >
                            {e.description}
                          </button>
                          <span className="font-mono-num block text-[11px] text-slate-400">
                            {e.expense_code} · {e.expense_date}
                            {e.receipt_path ? ` · 📎 ${e.receipt_path}` : ''}
                          </span>
                          {parsed.lines.length > 0 && (
                            <span className="block max-w-xs truncate text-xs text-slate-500">
                              {parsed.lines.length} {parsed.lines.length === 1 ? 'item' : 'items'}
                            </span>
                          )}
                        </div>
                      );
                    },
                  },
                  {
                    key: 'cat',
                    header: 'Category',
                    render: (e) => (
                      <Badge tone={e.is_food_eligible ? 'teal' : 'indigo'}>
                        {CATEGORY_LABELS[e.category]}
                      </Badge>
                    ),
                  },
                  {
                    key: 'source',
                    header: 'Paid By',
                    render: (e) =>
                      e.payment_source === 'central_fund' ? (
                        <Badge tone="slate">Central Fund</Badge>
                      ) : (
                        <Badge tone="amber">
                          {memberNameMap.get(e.paid_by_member_id ?? '') ?? 'Member'} (Personal)
                        </Badge>
                      ),
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (e) => {
                      const daysLeft =
                        e.is_reversed && e.reversed_at
                          ? Math.max(
                              0,
                              7 - Math.floor((Date.now() - Date.parse(e.reversed_at)) / 86_400_000),
                            )
                          : null;
                      return (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            tone={
                              e.is_reversed
                                ? 'rose'
                                : e.approval_status === 'pending'
                                  ? 'amber'
                                  : e.approval_status === 'rejected'
                                    ? 'rose'
                                    : 'emerald'
                            }
                          >
                            {e.is_reversed
                              ? 'Reversed'
                              : e.approval_status === 'pending'
                                ? 'Pending Approval'
                                : e.approval_status === 'rejected'
                                  ? 'Rejected'
                                  : 'Approved'}
                          </Badge>
                          {e.rejection_reason && e.approval_status === 'rejected' && (
                            <span className="text-[10px] font-medium text-rose-500">
                              {e.rejection_reason}
                            </span>
                          )}
                          {daysLeft !== null && (
                            <span className="text-[10px] font-medium text-slate-400">
                              {t(`${daysLeft}d auto-delete`, `${daysLeft} দিনে অটো-ডিলিট`)}
                            </span>
                          )}
                        </div>
                      );
                    },
                  },
                  {
                    key: 'amount',
                    header: 'Amount',
                    align: 'right',
                    render: (e) => <CurrencyText paisa={e.amount_paisa} />,
                  },
                  {
                    key: 'actions',
                    header: 'Actions',
                    align: 'right',
                    render: (e) => (
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          aria-label={`See details ${e.expense_code}`}
                          onClick={() => setDetailExpense(e)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>See Details</span>
                        </button>
                        {!isClosed && !e.is_reversed && e.approval_status === 'pending' && isAdmin && (
                          <>
                            <button
                              type="button"
                              aria-label={`Approve ${e.expense_code}`}
                              onClick={() => approveMutation.mutate({ id: e.id, approve: true })}
                              className="rounded-md p-1.5 text-emerald-600 hover:bg-emerald-50"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Reject ${e.expense_code}`}
                              onClick={() => {
                                const reason = window.prompt(
                                  t('Optional rejection reason:', 'বাতিলের কারণ (ঐচ্ছিক):'),
                                );
                                if (reason === null) return;
                                approveMutation.mutate({
                                  id: e.id,
                                  approve: false,
                                  reason: reason.trim() || null,
                                });
                              }}
                              className="rounded-md p-1.5 text-rose-600 hover:bg-rose-50"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        {!isClosed && !e.is_reversed && isPrivileged && (
                          <>
                            <button
                              type="button"
                              aria-label={`Edit expense ${e.expense_code}`}
                              onClick={() => {
                                setEditingExpense(e);
                                setModalOpen(true);
                              }}
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Reverse expense ${e.expense_code}`}
                              onClick={() => setReverseExpenseTarget(e)}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        {!isClosed && e.is_reversed && isPrivileged && (
                          <button
                            type="button"
                            title="Restore reversed expense"
                            aria-label={`Restore expense ${e.expense_code}`}
                            disabled={restoreExpenseMutation.isPending}
                            onClick={() => restoreExpenseMutation.mutate(e.id)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-40"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            {t('Restore', 'ফিরিয়ে আনুন')}
                          </button>
                        )}
                        {currentMember?.role === 'admin' && !isClosed && e.is_reversed && (
                          <button
                            type="button"
                            title="Delete reversed entry permanently"
                            aria-label={`Delete reversed expense ${e.expense_code}`}
                            disabled={deleteReversedExpenseMutation.isPending}
                            onClick={() => deleteReversedExpenseMutation.mutate(e.id)}
                            className="cursor-pointer rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            )}
          </>
        ) : (
          <ResponsiveTable
            rows={data?.reimbursements ?? []}
            keyExtractor={(r) => r.id}
            emptyState={
              <EmptyState
                icon={<Receipt className="h-5 w-5" />}
                title="No reimbursement payouts yet"
                description="Reimbursements paid out from Central Mess Fund for personal purchases appear here."
              />
            }
            columns={[
              {
                key: 'code',
                header: 'Payout Code & Date',
                render: (r) => (
                  <div>
                    <span className="font-mono-num text-xs font-semibold">{r.payout_code}</span>
                    <span className="block text-xs text-slate-500">{r.payout_at.slice(0, 10)}</span>
                  </div>
                ),
              },
              {
                key: 'member',
                header: 'Member',
                render: (r) => (
                  <span className="font-semibold">
                    {memberNameMap.get(r.member_id) ?? 'Unknown'}
                  </span>
                ),
              },
              {
                key: 'method',
                header: 'Method & Note',
                render: (r) => (
                  <div>
                    <Badge tone="slate">{r.payment_method}</Badge>
                    {r.reference_note && (
                      <span className="ml-2 text-xs text-slate-500">{r.reference_note}</span>
                    )}
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (r) => (
                  <Badge tone={r.is_reversed ? 'rose' : 'emerald'}>
                    {r.is_reversed ? 'Reversed' : 'Paid'}
                  </Badge>
                ),
              },
              {
                key: 'amount',
                header: 'Amount',
                align: 'right',
                render: (r) => <CurrencyText paisa={r.amount_paisa} />,
              },
              {
                key: 'act',
                header: 'Actions',
                align: 'right',
                render: (r) =>
                  !isClosed &&
                  !r.is_reversed &&
                  isPrivileged && (
                    <button
                      type="button"
                      aria-label={`Reverse reimbursement ${r.payout_code}`}
                      onClick={() => setReverseReimbTarget(r)}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Ban className="h-3.5 w-3.5" />
                    </button>
                  ),
              },
            ]}
          />
        )}
      </Card>

      <ExpenseFormModal
        open={modalOpen}
        editingExpense={editingExpense}
        activeMonthId={activeMonthId}
        members={members}
        onClose={() => {
          setModalOpen(false);
          setEditingExpense(null);
        }}
      />

      <ExpenseDetailsModal
        expense={detailExpense}
        memberNameMap={memberNameMap}
        canEdit={Boolean(!isClosed && detailExpense && !detailExpense.is_reversed && isPrivileged)}
        onEdit={(exp) => {
          setEditingExpense(exp);
          setModalOpen(true);
        }}
        onClose={() => setDetailExpense(null)}
      />

      <PayReimbursementModal
        target={reimburseTarget}
        activeMonthId={activeMonthId}
        onClose={() => setReimburseTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(reverseExpenseTarget)}
        title={`Reverse Expense: ${reverseExpenseTarget?.expense_code ?? ''}`}
        description={`Reverses ${reverseExpenseTarget ? formatBdt(reverseExpenseTarget.amount_paisa) : ''} from the ${reverseExpenseTarget?.payment_source === 'central_fund' ? 'Central Mess Fund' : 'member reimbursement ledger'} while keeping full audit history.`}
        confirmLabel="Confirm Reversal"
        requireReason
        loading={reverseExpenseMutation.isPending}
        onCancel={() => setReverseExpenseTarget(null)}
        onConfirm={(reason) =>
          reverseExpenseTarget &&
          reason &&
          reverseExpenseMutation.mutate({ id: reverseExpenseTarget.id, reason })
        }
      />

      <ConfirmDialog
        open={Boolean(reverseReimbTarget)}
        title={`Reverse Reimbursement: ${reverseReimbTarget?.payout_code ?? ''}`}
        description="Restores the unpaid reimbursement balance and returns the cash inflow in the Central Fund ledger."
        confirmLabel="Confirm Reversal"
        requireReason
        loading={reverseReimbMutation.isPending}
        onCancel={() => setReverseReimbTarget(null)}
        onConfirm={(reason) =>
          reverseReimbTarget &&
          reason &&
          reverseReimbMutation.mutate({ id: reverseReimbTarget.id, reason })
        }
      />
    </div>
  );
}
