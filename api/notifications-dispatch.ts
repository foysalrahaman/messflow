import { createClient } from '@supabase/supabase-js';
import {
  computeDailyMealSummaryNotifications,
  computeDueBillReminders,
  getDhakaDateTimeParts,
} from '../src/lib/notifications';
import type {
  BillPayment,
  GuestMealEntry,
  MealEntry,
  Member,
  MessSettings,
  NotificationPreference,
  RecurringBill,
} from '../src/types/domain';

interface VercelRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
}

interface VercelResponse {
  status(code: number): VercelResponse;
  json(payload: unknown): void;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.authorization;
  const bearer = Array.isArray(authHeader) ? authHeader[0] : authHeader;

  if (cronSecret && bearer !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({
      error: 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for scheduled dispatch.',
    });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const dhaka = getDhakaDateTimeParts();

  try {
    const [settingsRes, membersRes, billsRes, paymentsRes, mealsRes, guestsRes, prefsRes] =
      await Promise.all([
        supabase.from('mess_settings').select('*').limit(1).single(),
        supabase.from('members').select('*').eq('is_active', true),
        supabase.from('recurring_bills').select('*').eq('is_active', true),
        supabase.from('bill_payments').select('*').eq('month_id', dhaka.monthId),
        supabase.from('meal_entries').select('*').eq('meal_date', dhaka.dateStr),
        supabase.from('guest_meal_entries').select('*').eq('meal_date', dhaka.dateStr),
        supabase.from('notification_preferences').select('*'),
      ]);

    const settings = settingsRes.data as MessSettings;
    const members = (membersRes.data ?? []) as Member[];
    const bills = (billsRes.data ?? []) as RecurringBill[];
    const billPayments = (paymentsRes.data ?? []) as BillPayment[];
    const mealEntries = (mealsRes.data ?? []) as MealEntry[];
    const guestMealEntries = (guestsRes.data ?? []) as GuestMealEntry[];
    const prefsByMember = new Map<string, NotificationPreference>();
    for (const p of (prefsRes.data ?? []) as NotificationPreference[]) {
      prefsByMember.set(p.member_id, p);
    }

    const billNotifs = computeDueBillReminders({
      bills,
      billPayments,
      members,
      monthId: dhaka.monthId,
    });

    const summaryNotifs = computeDailyMealSummaryNotifications({
      members,
      mealEntries,
      guestMealEntries,
      settings,
    });

    const candidates = [...billNotifs, ...summaryNotifs];
    let insertedCount = 0;
    let skippedCount = 0;

    for (const item of candidates) {
      const pref = prefsByMember.get(item.member_id);
      if (pref && !pref.in_app_enabled) {
        skippedCount += 1;
        continue;
      }
      if (item.type === 'bill_reminder' && pref && !pref.bill_reminders_enabled) {
        skippedCount += 1;
        continue;
      }
      if (item.type === 'daily_meal_summary' && pref && !pref.daily_meal_summary_enabled) {
        skippedCount += 1;
        continue;
      }

      const { data: inserted, error } = await supabase
        .from('in_app_notifications')
        .insert({
          member_id: item.member_id,
          type: item.type,
          title: item.title,
          body: item.body,
          link: item.link,
          dedup_key: item.dedup_key,
          metadata: item.metadata,
        })
        .select('id')
        .maybeSingle();

      if (error) {
        if (error.code === '23505') {
          skippedCount += 1;
          continue;
        }
        await supabase.from('notification_deliveries').insert({
          member_id: item.member_id,
          channel: 'in_app',
          status: 'failed',
          dedup_key: item.dedup_key,
          error_message: error.message,
        });
        continue;
      }

      if (inserted) {
        insertedCount += 1;
        await supabase.from('notification_deliveries').insert({
          notification_id: inserted.id,
          member_id: item.member_id,
          channel: 'in_app',
          status: 'sent',
          dedup_key: item.dedup_key,
          sent_at: new Date().toISOString(),
        });
      }
    }

    return res.status(200).json({
      ok: true,
      dhakaDate: dhaka.dateStr,
      dhakaHour: dhaka.hour,
      candidates: candidates.length,
      insertedCount,
      skippedCount,
    });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Notification dispatch failed',
    });
  }
}
