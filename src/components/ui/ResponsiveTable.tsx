import React from 'react';
import { cn } from '@/components/ui/Primitives';

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  render: (row: T) => React.ReactNode;
}

/**
 * Responsive data display:
 * - Desktop/Tablet (`md+`): clean full-width table.
 * - Mobile (`< md`): stacked touch-friendly cards with zero horizontal overflow.
 */
export function ResponsiveTable<T>({
  rows,
  columns,
  keyExtractor,
  mobileCardRender,
  emptyState,
}: {
  rows: readonly T[];
  columns: ReadonlyArray<TableColumn<T>>;
  keyExtractor: (row: T) => string;
  mobileCardRender?: (row: T) => React.ReactNode;
  emptyState?: React.ReactNode;
}) {
  if (rows.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }

  return (
    <div>
      {/* Desktop / Tablet / Print Table */}
      <div className="hidden md:block print:block">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={cn('px-3 py-2.5 first:pl-0 last:pr-0', col.align === 'right' && 'text-right')}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={keyExtractor(row)} className="hover:bg-slate-50/70">
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cn(
                      'px-3 py-3 first:pl-0 last:pr-0',
                      col.align === 'right' && 'text-right',
                    )}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Card Stack (Zero horizontal overflow) */}
      <div className="space-y-2.5 md:hidden print:hidden">
        {rows.map((row) =>
          mobileCardRender ? (
            <div key={keyExtractor(row)}>{mobileCardRender(row)}</div>
          ) : (
            <div
              key={keyExtractor(row)}
              className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs"
            >
              <dl className="space-y-2">
                {columns.map((col) => (
                  <div key={col.key} className="flex items-center justify-between gap-3 text-xs">
                    <dt className="font-medium text-slate-500">{col.header}</dt>
                    <dd className="text-right text-slate-900">{col.render(row)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ),
        )}
      </div>
    </div>
  );
}
