export type MemberRole = 'admin' | 'manager' | 'member' | 'viewer';
export type InactiveReason = 'meals_only' | 'accessories_only' | 'all_facilities' | 'other';
export type MealSlot = 'breakfast' | 'lunch' | 'dinner';
export type PaymentMethod = 'cash' | 'bkash' | 'nagad' | 'bank' | 'other';
export type ExpenseCategory =
  | 'food_market'
  | 'household_essentials'
  | 'utilities'
  | 'cleaning'
  | 'maintenance'
  | 'other';
export type AllocationRule = 'meal_rate' | 'equal_active' | 'meal_proportional' | 'custom';
export type PaymentSource = 'central_fund' | 'personal_member';
export type ApprovalStatus = 'approved' | 'pending' | 'rejected';

export interface MessSettings {
  id: 1;
  mess_name: string;
  currency_code: string;
  breakfast_units_milli: number;
  lunch_units_milli: number;
  dinner_units_milli: number;
  default_household_rule: 'equal_active' | 'meal_proportional';
  member_self_meal_edit: boolean;
  daily_meal_cutoff_time: string | null;
  target_meal_rate_paisa?: number | null;
  google_sheet_id: string | null;
  message_edit_window_minutes?: number;
  daily_meal_summary_enabled?: boolean;
  daily_meal_summary_hour?: number;
  updated_at: string;
}

export interface Member {
  id: string;
  display_name: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  role: MemberRole;
  auth_user_id: string | null;
  is_active: boolean;
  inactive_reason?: InactiveReason | null;
  joined_on: string;
  left_on: string | null;
  initial_opening_balance_paisa: number;
  notes: string | null;
  room_number?: string | null;
  avatar_url?: string | null;
  sort_order?: number;
  created_at: string;
  updated_at: string;
}

export interface AccountingMonth {
  id: string; // YYYY-MM
  year: number;
  month: number;
  start_date: string;
  end_date: string;
  status: 'open' | 'closed';
  fund_opening_balance_paisa: number;
  closed_at: string | null;
  closed_by: string | null;
}

export interface MealEntry {
  id: string;
  month_id: string;
  member_id: string;
  meal_date: string;
  meal_slot: MealSlot;
  units_milli: number;
  is_active: boolean;
  updated_by: string | null;
  updated_at: string;
}

export interface GuestMealEntry {
  id: string;
  month_id: string;
  host_member_id: string;
  guest_name: string;
  meal_date: string;
  meal_slot: MealSlot;
  units_milli: number;
  notes: string | null;
  is_voided: boolean;
  recorded_by: string;
  created_at: string;
}

export interface Deposit {
  id: string;
  transaction_code: string;
  idempotency_key: string;
  month_id: string;
  member_id: string;
  amount_paisa: number;
  deposit_at: string;
  payment_method: PaymentMethod;
  reference_code?: string | null;
  reference_note: string | null;
  supersedes_deposit_id?: string | null;
  approval_status?: ApprovalStatus;
  approved_by?: string | null;
  approved_at?: string | null;
  rejection_reason?: string | null;
  recorded_by: string;
  is_reversed: boolean;
  reversed_at: string | null;
  reversed_by: string | null;
  reversal_reason: string | null;
  created_at: string;
}

export interface Expense {
  id: string;
  expense_code: string;
  idempotency_key: string;
  month_id: string;
  expense_date: string;
  category: ExpenseCategory;
  is_food_eligible: boolean;
  allocation_rule: AllocationRule;
  amount_paisa: number;
  description: string;
  notes?: string | null;
  payment_source: PaymentSource;
  paid_by_member_id: string | null;
  approval_status: ApprovalStatus;
  approved_by: string | null;
  approved_at: string | null;
  rejection_reason?: string | null;
  receipt_path: string | null;
  supersedes_expense_id?: string | null;
  recorded_by: string;
  is_reversed: boolean;
  reversed_at: string | null;
  reversed_by: string | null;
  reversal_reason: string | null;
  created_at: string;
}

export interface ReimbursementPayout {
  id: string;
  payout_code: string;
  idempotency_key: string;
  month_id: string;
  member_id: string;
  amount_paisa: number;
  payout_at: string;
  payment_method: PaymentMethod;
  reference_note: string | null;
  recorded_by: string;
  is_reversed: boolean;
  reversed_at?: string | null;
  reversed_by?: string | null;
  reversal_reason?: string | null;
  created_at: string;
}

export interface FundOtherIncome {
  id: string;
  income_code: string;
  idempotency_key: string;
  month_id: string;
  amount_paisa: number;
  income_at: string;
  source_label: string;
  note: string | null;
  recorded_by: string;
  is_reversed: boolean;
  reversed_at: string | null;
  reversed_by: string | null;
  reversal_reason: string | null;
  created_at: string;
}

export interface MemberLedgerEntry {
  id: string;
  month_id: string;
  member_id: string;
  entry_type: string;
  signed_amount_paisa: number;
  source_table: string;
  source_id: string;
  occurred_at: string;
  recorded_by: string;
  note: string | null;
}

export interface FundLedgerEntry {
  id: string;
  month_id: string;
  entry_type: string;
  direction: 'inflow' | 'outflow';
  amount_paisa: number;
  source_table: string;
  source_id: string;
  occurred_at: string;
  recorded_by: string;
  note: string | null;
}

export interface SettlementTransaction {
  id: string;
  settlement_code: string;
  idempotency_key: string;
  month_id: string;
  source_month_id?: string | null;
  member_id: string;
  direction: 'member_to_fund' | 'fund_to_member';
  amount_paisa: number;
  payment_method: PaymentMethod;
  reference_note: string | null;
  settled_at: string;
  recorded_by: string;
  is_reversed: boolean;
  created_at: string;
}

export interface MonthlyClosing {
  month_id: string;
  total_regular_units_milli: number;
  total_guest_units_milli: number;
  total_meal_units_milli: number;
  eligible_food_expense_paisa: number;
  household_expense_paisa: number;
  total_deposits_paisa: number;
  total_other_income_paisa: number;
  total_fund_expenses_paisa: number;
  total_reimbursements_paid_paisa: number;
  fund_opening_paisa: number;
  fund_closing_paisa: number;
  notes: string | null;
  closed_by: string;
  closed_at: string;
}

export interface PeriodMemberOpening {
  month_id: string;
  member_id: string;
  opening_credit_paisa: number;
}

export interface SheetsSyncLog {
  id: string;
  month_id: string | null;
  spreadsheet_id: string | null;
  payload_hash: string | null;
  status: 'success' | 'failed' | 'skipped_duplicate';
  sheet_tabs_updated: string[];
  error_message: string | null;
  triggered_by: string | null;
  created_at: string;
}

export interface RecurringBill {
  id: string;
  title: string;
  amount_paisa: number;
  due_day: number; // 1..31
  is_active: boolean;
  created_at: string;
}

export interface NoticeReply {
  id: string;
  member_id: string;
  member_name: string;
  message: string;
  created_at: string;
}

export interface MessNotice {
  id: string;
  title: string;
  body: string;
  target_member_id: string | null;
  created_by: string;
  read_by_member_ids: string[];
  read_at_by_member?: Record<string, string>;
  replies: NoticeReply[];
  created_at: string;
}

export interface AuditLog {
  id: string;
  table_name: string;
  record_id: string;
  action: string;
  actor_member_id: string | null;
  reason: string | null;
  created_at: string;
}

export interface DeleteMemberResult {
  deleted: boolean;
  reason?: string;
  dependencies?: Record<string, number>;
}

export type JoinRequestStatus = 'pending' | 'approved' | 'rejected';

export interface MemberJoinRequest {
  id: string;
  auth_user_id: string | null;
  display_name: string;
  full_name: string;
  email: string;
  phone: string | null;
  status: JoinRequestStatus;
  target_member_id: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface BillPayment {
  id: string;
  bill_id: string;
  month_id: string;
  member_id: string;
  amount_paisa: number;
  paid_at: string;
  marked_by: string | null;
  thanked_seen_at: string | null;
}

export interface ExtraMemberCharge {
  id: string;
  month_id: string;
  member_id: string;
  charge_date: string;
  title: string;
  amount_paisa: number;
  created_by: string | null;
  created_at: string;
}

// ============================================================================
// Communication Center & Automated Notifications (Phase 02–04)
// ============================================================================

export interface ChatMessageEdit {
  id: string;
  message_id: string;
  previous_body: string;
  new_body: string;
  edited_by: string;
  edited_at: string;
}

export interface ChatMessageReaction {
  id: string;
  message_id: string;
  member_id: string;
  emoji: string;
  created_at: string;
}

export interface ChatMessageRead {
  message_id: string;
  member_id: string;
  read_at: string;
}

export interface ChatMessage {
  id: string;
  sender_id: string;
  recipient_id?: string | null;
  body: string;
  reply_to_id: string | null;
  is_edited: boolean;
  edited_at: string | null;
  is_deleted: boolean;
  deleted_at: string | null;
  deleted_by: string | null;
  created_at: string;
  updated_at: string;
  edits?: ChatMessageEdit[];
  reactions?: ChatMessageReaction[];
  read_by_member_ids?: string[];
}

export type AnnouncementCategory = 'general' | 'billing' | 'meals' | 'rules' | 'urgent';

export interface AnnouncementReply {
  id: string;
  announcement_id: string;
  member_id: string;
  message: string;
  created_at: string;
}

export interface MessAnnouncement {
  id: string;
  title: string;
  body: string;
  category: AnnouncementCategory;
  is_pinned: boolean;
  created_by: string;
  edited_at: string | null;
  created_at: string;
  updated_at: string;
  read_by_member_ids: string[];
  replies: AnnouncementReply[];
}

export type PollStatus = 'pending_approval' | 'active' | 'closed' | 'rejected';

export interface PollOption {
  id: string;
  poll_id: string;
  label: string;
  sort_order: number;
}

export interface PollVote {
  id: string;
  poll_id: string;
  option_id: string;
  member_id: string;
  created_at: string;
}

export interface MessPoll {
  id: string;
  question: string;
  description: string | null;
  status: PollStatus;
  allow_multiple: boolean;
  is_anonymous: boolean;
  allow_vote_change: boolean;
  closes_at: string | null;
  created_by: string;
  approved_by: string | null;
  approved_at: string | null;
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
  options: PollOption[];
  votes: PollVote[];
}

export type NotificationType =
  | 'bill_reminder'
  | 'daily_meal_summary'
  | 'announcement'
  | 'poll'
  | 'chat'
  | 'system'
  | 'deposit_approval'
  | 'expense_approval'
  | 'transaction_approved'
  | 'transaction_rejected';

export interface NotificationPreference {
  member_id: string;
  in_app_enabled: boolean;
  push_enabled: boolean;
  bill_reminders_enabled: boolean;
  daily_meal_summary_enabled: boolean;
  chat_mentions_enabled: boolean;
  announcements_enabled: boolean;
  polls_enabled: boolean;
  updated_at: string;
}

export interface InAppNotification {
  id: string;
  member_id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  dedup_key: string | null;
  metadata: Record<string, unknown>;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface PushSubscriptionRecord {
  id: string;
  member_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}
