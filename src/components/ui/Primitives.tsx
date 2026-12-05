import React, { useEffect } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react';
import { formatBdt } from '@/lib/money';

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className,
  children,
  ...props
}: ButtonProps) {
  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary: 'bg-[#762BFF] text-white hover:bg-[#6520E6] border-transparent shadow-xs',
    secondary: 'bg-white text-[#17213A] hover:bg-[#F3F5FB] border-[#E5EAF3] shadow-xs',
    danger: 'bg-[#EF4444] text-white hover:bg-red-600 border-transparent shadow-xs',
    ghost: 'bg-transparent text-[#71819F] hover:bg-[#F3F5FB] border-transparent',
  };
  const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'min-h-8 px-2.5 py-1.5 text-xs',
    md: 'min-h-9 px-3.5 py-2 text-sm',
    lg: 'min-h-11 px-4 py-2.5 text-sm',
  };

  return (
    <button
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-xl border font-semibold transition-all duration-150 active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-violet-500/35 disabled:cursor-not-allowed disabled:opacity-50',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
}

export type BadgeTone = 'slate' | 'emerald' | 'amber' | 'rose' | 'indigo' | 'teal';

export function Badge({
  tone = 'slate',
  children,
  className,
}: {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}) {
  const tones: Record<BadgeTone, string> = {
    slate: 'bg-slate-100 text-slate-700 border-slate-200/80',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    amber: 'bg-amber-50 text-amber-800 border-amber-200/80',
    rose: 'bg-rose-50 text-rose-700 border-rose-200/80',
    indigo: 'bg-violet-50 text-violet-700 border-violet-200/80',
    teal: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Card({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-2xl border border-[#E5EAF3] bg-white shadow-[0_2px_14px_-4px_rgba(15,23,42,0.05)] transition-shadow duration-200 hover:shadow-[0_6px_22px_-6px_rgba(118,43,255,0.10)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  badge,
  actions,
}: {
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">{title}</h1>
          {badge}
        </div>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export type StatTone = 'default' | 'blue' | 'lavender' | 'mint' | 'peach' | 'rose';

export function StatCard({
  label,
  value,
  hint,
  delta,
  deltaTone = 'slate',
  icon,
  highlighted = false,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  delta?: string;
  deltaTone?: BadgeTone;
  icon?: React.ReactNode;
  highlighted?: boolean;
  tone?: StatTone;
}) {
  const effectiveTone: StatTone = tone ?? (highlighted ? 'lavender' : 'default');
  const surfaceStyles: Record<StatTone, string> = {
    default: 'border-slate-200/80 bg-white dark:border-[#263248] dark:bg-[#151C2C]',
    blue: 'border-blue-200/60 bg-gradient-to-br from-[#dce6ff] via-[#e8efff] to-[#f3f6ff] dark:border-blue-500/30 dark:from-[#172554]/80 dark:via-[#1E293B] dark:to-[#151C2C]',
    lavender:
      'border-violet-200/60 bg-gradient-to-br from-[#e3d7ff] via-[#ece3ff] to-[#f6f1ff] dark:border-violet-500/35 dark:from-[#2E1065]/75 dark:via-[#1F1A38] dark:to-[#151C2C]',
    mint: 'border-emerald-200/60 bg-gradient-to-br from-[#c9f3d8] via-[#ddf9e7] to-[#effdf4] dark:border-emerald-500/30 dark:from-[#064E3B]/70 dark:via-[#122B27] dark:to-[#151C2C]',
    peach:
      'border-orange-200/60 bg-gradient-to-br from-[#fde5d8] via-[#feefe7] to-[#fff7f3] dark:border-amber-500/30 dark:from-[#451A03]/70 dark:via-[#291B14] dark:to-[#151C2C]',
    rose: 'border-rose-300 bg-gradient-to-br from-[#ffdce1] via-[#ffecef] to-[#fff6f7] dark:border-rose-500/40 dark:from-[#4C0519]/75 dark:via-[#2D1420] dark:to-[#151C2C]',
  };
  const orbColors: Record<StatTone, string> = {
    default: 'hidden',
    blue: 'bg-blue-400/15',
    lavender: 'bg-violet-400/20',
    mint: 'bg-emerald-400/20',
    peach: 'bg-orange-400/15',
    rose: 'bg-rose-400/20',
  };

  return (
    <Card className={cn('relative overflow-hidden p-4 sm:p-5', surfaceStyles[effectiveTone])}>
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute -right-5 -bottom-5 h-20 w-20 rounded-full blur-[1px]',
          orbColors[effectiveTone],
        )}
      />
      <div className="relative flex items-start justify-between gap-2">
        <span className="text-[13px] font-bold tracking-tight text-slate-800 dark:text-slate-100">{label}</span>
        {icon && (
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/75 text-slate-700 shadow-2xs">
            {icon}
          </div>
        )}
      </div>
      <div className="relative mt-2.5 flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-mono-num text-2xl font-bold tracking-tight text-slate-900">
          {value}
        </span>
        {delta && <Badge tone={deltaTone}>{delta}</Badge>}
      </div>
      {hint && <p className="relative mt-2 text-xs font-medium text-slate-600">{hint}</p>}
    </Card>
  );
}

export function CurrencyText({
  paisa,
  colorSemantic = false,
  className,
}: {
  paisa: number;
  colorSemantic?: boolean;
  className?: string;
}) {
  const toneClass = !colorSemantic
    ? 'text-slate-900 dark:text-slate-100'
    : paisa > 0
      ? 'text-emerald-700 dark:text-emerald-400'
      : paisa < 0
        ? 'text-rose-700 dark:text-rose-400'
        : 'text-slate-600 dark:text-slate-400';

  return <span className={cn('font-mono-num shrink-0 whitespace-nowrap font-semibold', toneClass, className)}>{formatBdt(paisa)}</span>;
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
}: {
  items: ReadonlyArray<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div
      role="tablist"
      className="flex flex-nowrap gap-1.5 overflow-x-auto rounded-2xl border border-slate-200/80 bg-slate-100/80 p-1.5 sm:flex-wrap"
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={cn(
              'inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all active:scale-[0.98]',
              active
                ? 'border-[#762BFF] bg-[#762BFF] text-white shadow-sm'
                : 'border-slate-300/90 bg-white text-slate-800 shadow-xs hover:border-violet-400 hover:bg-violet-50 hover:text-violet-800 dark:border-slate-600/80 dark:bg-slate-800/85 dark:text-slate-100 dark:hover:border-violet-500/60 dark:hover:bg-violet-500/20',
            )}
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.2 text-[10px]',
                  active ? 'bg-white/20 text-white' : 'bg-white text-slate-600',
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function AlertBanner({
  tone = 'info',
  title,
  description,
  action,
}: {
  tone?: 'info' | 'warning' | 'error' | 'success';
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  const styles = {
    info: {
      box: 'border-slate-200 bg-slate-50 text-slate-800',
      icon: <Info className="h-4 w-4 text-slate-600" />,
    },
    warning: {
      box: 'border-amber-200 bg-amber-50 text-amber-900',
      icon: <AlertTriangle className="h-4 w-4 text-amber-700" />,
    },
    error: {
      box: 'border-rose-200 bg-rose-50 text-rose-900',
      icon: <AlertCircle className="h-4 w-4 text-rose-700" />,
    },
    success: {
      box: 'border-emerald-200 bg-emerald-50 text-emerald-900',
      icon: <CheckCircle2 className="h-4 w-4 text-emerald-700" />,
    },
  }[tone];

  return (
    <div className={cn('flex flex-col gap-2 rounded-xl border px-4 py-3 sm:flex-row sm:items-center sm:justify-between', styles.box)}>
      <div className="flex min-w-0 items-start gap-2.5">
        <div className="mt-0.5 shrink-0">{styles.icon}</div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold break-words">{title}</p>
          {description && (
            <p className="mt-0.5 text-xs opacity-90 [overflow-wrap:anywhere]">{description}</p>
          )}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-[1px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-fade-in-up flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E5EAF3] bg-white shadow-xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2 id="modal-title" className="text-base font-semibold text-slate-900">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  requireReason = false,
  reasonLabel = 'Reason (Required for audit trail)',
  loading = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger';
  requireReason?: boolean;
  reasonLabel?: string;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: (reason?: string) => void;
}) {
  const [reason, setReason] = React.useState('');

  React.useEffect(() => {
    if (!open) setReason('');
  }, [open]);

  return (
    <Modal open={open} onClose={onCancel} title={title}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">{description}</p>
        {requireReason && (
          <FieldLabel htmlFor="confirm-reason" label={reasonLabel} required>
            <textarea
              id="confirm-reason"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this adjustment or reversal is needed..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
          </FieldLabel>
        )}
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <Button type="button" variant="secondary" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant}
            loading={loading}
            disabled={requireReason && reason.trim().length === 0}
            onClick={() => onConfirm(requireReason ? reason.trim() : undefined)}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 text-center">
      <div className="mb-3 rounded-full border border-slate-200 bg-white p-2.5 text-slate-500 shadow-2xs">
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 max-w-sm text-xs text-slate-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function SkeletonRow({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2.5" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-10 w-full animate-pulse rounded-lg bg-slate-100" />
      ))}
    </div>
  );
}

export function FieldLabel({
  htmlFor,
  label,
  required,
  hint,
  error,
  children,
}: {
  htmlFor: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-xs font-medium text-slate-700">
        {label}
        {required && <span className="ml-0.5 text-rose-600">*</span>}
      </label>
      {children}
      {hint && !error && <p className="text-[11px] text-slate-500">{hint}</p>}
      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  );
}

const AVATAR_TONES = [
  'bg-violet-100 text-violet-700',
  'bg-blue-100 text-blue-700',
  'bg-emerald-100 text-emerald-700',
  'bg-amber-100 text-amber-800',
];

export function MemberAvatar({
  member,
  size = 'sm',
  colorIndex = 0,
  className,
}: {
  member: { display_name: string; avatar_url?: string | null };
  size?: 'xs' | 'sm' | 'md' | 'lg';
  colorIndex?: number;
  className?: string;
}) {
  const sizes = {
    xs: 'h-6 w-6 text-[11px]',
    sm: 'h-7 w-7 text-xs',
    md: 'h-9 w-9 text-xs',
    lg: 'h-11 w-11 text-sm',
  }[size];

  if (member.avatar_url) {
    return (
      <img
        src={member.avatar_url}
        alt={member.display_name}
        className={cn(
          'shrink-0 rounded-full object-cover ring-2 ring-violet-200/80',
          sizes,
          className,
        )}
      />
    );
  }

  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full font-bold',
        sizes,
        AVATAR_TONES[Math.abs(colorIndex) % AVATAR_TONES.length],
        className,
      )}
    >
      {member.display_name.slice(0, 1).toUpperCase()}
    </div>
  );
}
