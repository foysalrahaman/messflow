import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import {
  assertSafeTargetSpreadsheetId,
  buildStructuredSheetExport,
  computeSyncPayloadHash,
} from '@/lib/sheetsExport';
import type { Member } from '@/types/domain';

/**
 * Silently syncs the active month to the configured Google Sheet in the background
 * whenever an admin/manager updates meals, expenses, deposits, or settlements.
 */
export function AutoSheetsSync({
  activeMonthId,
  members,
}: {
  activeMonthId: string;
  members: Member[];
}) {
  const { repository, currentMember, isDemoMode } = useAuth();
  const queryClient = useQueryClient();
  const inFlightRef = useRef(false);

  const canAutoSync =
    !isDemoMode &&
    Boolean(currentMember) &&
    (currentMember?.role === 'admin' || currentMember?.role === 'manager');

  const settingsQuery = useQuery({
    queryKey: ['mess-settings'],
    queryFn: () => repository.getSettings(),
    enabled: canAutoSync,
  });

  const monthQuery = useQuery({
    queryKey: ['month-data', activeMonthId],
    queryFn: () => repository.getMonthData(activeMonthId),
    enabled: canAutoSync && Boolean(settingsQuery.data?.google_sheet_id),
  });

  useEffect(() => {
    if (!canAutoSync || !currentMember || !monthQuery.data) return;
    const rawSheetId = settingsQuery.data?.google_sheet_id?.trim();
    if (!rawSheetId) return;

    let safeId: string;
    try {
      safeId = assertSafeTargetSpreadsheetId(rawSheetId);
    } catch {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        if (cancelled || inFlightRef.current) return;
        inFlightRef.current = true;
        try {
          const structuredExport = buildStructuredSheetExport(
            monthQuery.data!,
            members,
            settingsQuery.data?.default_household_rule ?? 'equal_active',
          );
          const payloadHash = await computeSyncPayloadHash(structuredExport);
          const cacheKey = `messflow:auto_sync_hash:${activeMonthId}:${safeId}`;
          if (window.localStorage?.getItem(cacheKey) === payloadHash) {
            return;
          }

          const res = await repository.syncMonthToSheets(
            {
              monthId: activeMonthId,
              spreadsheetId: safeId,
              payloadHash,
              tabs: [
                { title: structuredExport.mealsTabName, rows: structuredExport.mealsRows },
                { title: structuredExport.depositsTabName, rows: structuredExport.depositsRows },
                { title: structuredExport.expensesTabName, rows: structuredExport.expensesRows },
                { title: structuredExport.settlementTabName, rows: structuredExport.settlementRows },
              ],
            },
            currentMember.id,
          );

          if (res.status === 'success' || res.status === 'skipped_duplicate') {
            window.localStorage?.setItem(cacheKey, payloadHash);
            void queryClient.invalidateQueries({ queryKey: ['sheets-sync-logs'] });
          }
        } catch {
          // Silent background sync: never disrupt user workflow on transient network failure
        } finally {
          inFlightRef.current = false;
        }
      })();
    }, 4000);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    canAutoSync,
    currentMember,
    activeMonthId,
    members,
    monthQuery.data,
    settingsQuery.data?.google_sheet_id,
    settingsQuery.data?.default_household_rule,
    repository,
    queryClient,
  ]);

  return null;
}
