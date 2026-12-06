import type {
  AccountingMonth,
  AnnouncementCategory,
  AuditLog,
  BillPayment,
  ChatMessage,
  DeleteMemberResult,
  Deposit,
  Expense,
  ExpenseCategory,
  ExtraMemberCharge,
  FundLedgerEntry,
  FundOtherIncome,
  GuestMealEntry,
  InactiveReason,
  InAppNotification,
  MealEntry,
  MealSlot,
  Member,
  MemberJoinRequest,
  MemberLedgerEntry,
  MemberRole,
  MessAnnouncement,
  MessNotice,
  MessPoll,
  MessSettings,
  MonthlyClosing,
  NotificationPreference,
  NotificationType,
  PaymentMethod,
  PaymentSource,
  PushSubscriptionRecord,
  RecurringBill,
  ReimbursementPayout,
  SettlementTransaction,
  SheetsSyncLog,
} from '@/types/domain';

export interface CreateMemberInput {
  display_name: string;
  full_name: string;
  email?: string | null;
  phone?: string | null;
  role: MemberRole;
  joined_on?: string;
  initial_opening_balance_paisa?: number;
  notes?: string | null;
}

export interface UpdateMemberInput {
  id: string;
  display_name: string;
  full_name: string;
  email?: string | null;
  phone?: string | null;
  role: MemberRole;
  is_active: boolean;
  inactive_reason?: InactiveReason | null;
  left_on?: string | null;
  notes?: string | null;
}

export interface MemberHistoryBundle {
  meals: MealEntry[];
  guestMeals: GuestMealEntry[];
  deposits: Deposit[];
  expenses: Expense[];
  ledgerEntries: MemberLedgerEntry[];
}

export interface MonthDataBundle {
  month: AccountingMonth;
  mealEntries: MealEntry[];
  guestMealEntries: GuestMealEntry[];
  deposits: Deposit[];
  expenses: Expense[];
  reimbursements: ReimbursementPayout[];
  otherIncomes: FundOtherIncome[];
  fundLedgerEntries: FundLedgerEntry[];
  settlements: SettlementTransaction[];
  memberOpenings: Record<string, number>;
  closingSnapshot: MonthlyClosing | null;
}

export interface RecordSettlementInput {
  idempotency_key: string;
  month_id: string;
  source_month_id?: string;
  member_id: string;
  direction: 'member_to_fund' | 'fund_to_member';
  amount_paisa: number;
  payment_method: PaymentMethod;
  reference_note?: string | null;
}

export interface AddGuestMealInput {
  host_member_id: string;
  guest_name: string;
  meal_date: string;
  meal_slot: MealSlot;
  units_milli: number;
  notes?: string | null;
}

export interface UpdateGuestMealInput {
  id: string;
  host_member_id: string;
  guest_name: string;
  meal_date: string;
  meal_slot: MealSlot;
  units_milli: number;
  notes?: string | null;
  reason: string;
}

export interface AddGuestStayInput {
  host_member_id: string;
  guest_name: string;
  start_date: string;
  end_date: string;
  meal_slots: MealSlot[];
  units_milli: number;
  notes?: string | null;
}

export interface RecordDepositInput {
  idempotency_key: string;
  member_id: string;
  amount_paisa: number;
  deposit_at: string;
  payment_method: PaymentMethod;
  reference_code?: string | null;
  reference_note?: string | null;
}

export interface CorrectDepositInput extends RecordDepositInput {
  original_deposit_id: string;
  reason: string;
}

export interface RecordOtherIncomeInput {
  idempotency_key: string;
  amount_paisa: number;
  income_at: string;
  source_label: string;
  note?: string | null;
}

export interface RecordExpenseInput {
  idempotency_key: string;
  expense_date: string;
  category: ExpenseCategory;
  allocation_rule: 'meal_rate' | 'equal_active' | 'meal_proportional' | 'custom';
  amount_paisa: number;
  description: string;
  notes?: string | null;
  payment_source: PaymentSource;
  paid_by_member_id?: string | null;
  receipt_path?: string | null;
}

export interface CorrectExpenseInput extends RecordExpenseInput {
  original_expense_id: string;
  reason: string;
}

export interface PayReimbursementInput {
  idempotency_key: string;
  member_id: string;
  amount_paisa: number;
  payout_at: string;
  payment_method: PaymentMethod;
  reference_note?: string | null;
}

export interface UpdateSettingsInput {
  mess_name: string;
  breakfast_units_milli: number;
  lunch_units_milli: number;
  dinner_units_milli: number;
  default_household_rule: 'equal_active' | 'meal_proportional';
  member_self_meal_edit: boolean;
  target_meal_rate_paisa?: number | null;
  google_sheet_id?: string | null;
}

export interface SyncSheetsInput {
  monthId: string;
  spreadsheetId: string;
  payloadHash: string;
  tabs: Array<{ title: string; rows: string[][] }>;
}

export interface SyncSheetsResult {
  status: 'success' | 'failed' | 'skipped_duplicate';
  message: string;
  tabsUpdated?: string[];
}

export interface MessRepository {
  readonly mode: 'supabase' | 'local';
  getSettings(): Promise<MessSettings>;
  updateSettings(input: UpdateSettingsInput, actorMemberId: string): Promise<MessSettings>;
  listMembers(): Promise<Member[]>;
  getMemberById(memberId: string): Promise<Member | null>;
  createMember(input: CreateMemberInput, actorMemberId: string): Promise<Member>;
  updateMember(input: UpdateMemberInput, actorMemberId: string): Promise<Member>;
  deleteMemberIfUnused(memberId: string, actorMemberId: string): Promise<DeleteMemberResult>;
  reorderMembers(orderedMemberIds: string[], actorMemberId: string): Promise<void>;
  listMonths(): Promise<AccountingMonth[]>;
  ensureMonth(monthId: string): Promise<AccountingMonth>;
  getMonthData(monthId: string): Promise<MonthDataBundle>;
  getAllMonthsSummaryData(): Promise<{
    months: AccountingMonth[];
    mealEntries: MealEntry[];
    guestMealEntries: GuestMealEntry[];
    deposits: Deposit[];
    expenses: Expense[];
    reimbursements: ReimbursementPayout[];
    otherIncomes: FundOtherIncome[];
    settlements: SettlementTransaction[];
    memberOpeningsByMonth: Record<string, Record<string, number>>;
  }>;
  setMealEntry(
    mealDate: string,
    memberId: string,
    mealSlot: MealSlot,
    isActive: boolean,
    actorMemberId: string,
    unitsMilliOverride?: number,
  ): Promise<MealEntry>;
  bulkSetDayMeals(
    mealDate: string,
    memberId: string,
    mode: 'all' | 'none',
    actorMemberId: string,
  ): Promise<MealEntry[]>;
  addGuestMeal(input: AddGuestMealInput, actorMemberId: string): Promise<GuestMealEntry>;
  addGuestStay(input: AddGuestStayInput, actorMemberId: string): Promise<GuestMealEntry[]>;
  updateGuestMeal(input: UpdateGuestMealInput, actorMemberId: string): Promise<GuestMealEntry>;
  voidGuestMeal(guestMealId: string, reason: string, actorMemberId: string): Promise<GuestMealEntry>;
  recordDeposit(input: RecordDepositInput, actorMemberId: string): Promise<Deposit>;
  approveDeposit(
    depositId: string,
    approve: boolean,
    actorMemberId: string,
    reason?: string | null,
  ): Promise<Deposit>;
  correctDeposit(input: CorrectDepositInput, actorMemberId: string): Promise<Deposit>;
  reverseDeposit(depositId: string, reason: string, actorMemberId: string): Promise<Deposit>;
  restoreDeposit(depositId: string, actorMemberId: string): Promise<Deposit>;
  deleteReversedDeposit(depositId: string, actorMemberId: string): Promise<void>;
  recordOtherIncome(input: RecordOtherIncomeInput, actorMemberId: string): Promise<FundOtherIncome>;
  reverseOtherIncome(incomeId: string, reason: string, actorMemberId: string): Promise<FundOtherIncome>;
  recordExpense(input: RecordExpenseInput, actorMemberId: string): Promise<Expense>;
  correctExpense(input: CorrectExpenseInput, actorMemberId: string): Promise<Expense>;
  approveExpense(
    expenseId: string,
    approve: boolean,
    actorMemberId: string,
    reason?: string | null,
  ): Promise<Expense>;
  reverseExpense(expenseId: string, reason: string, actorMemberId: string): Promise<Expense>;
  restoreExpense(expenseId: string, actorMemberId: string): Promise<Expense>;
  deleteReversedExpense(expenseId: string, actorMemberId: string): Promise<void>;
  payReimbursement(input: PayReimbursementInput, actorMemberId: string): Promise<ReimbursementPayout>;
  reverseReimbursement(reimbursementId: string, reason: string, actorMemberId: string): Promise<ReimbursementPayout>;
  closeMonth(monthId: string, notes: string | null, actorMemberId: string): Promise<MonthlyClosing>;
  recordSettlement(input: RecordSettlementInput, actorMemberId: string): Promise<SettlementTransaction>;
  getMemberHistory(memberId: string): Promise<MemberHistoryBundle>;
  listAuditLogs(limit?: number): Promise<AuditLog[]>;
  listSheetsSyncLogs(limit?: number): Promise<SheetsSyncLog[]>;
  syncMonthToSheets(input: SyncSheetsInput, actorMemberId: string): Promise<SyncSheetsResult>;
  listRecurringBills(): Promise<RecurringBill[]>;
  saveRecurringBill(
    input: { id?: string; title: string; amount_paisa: number; due_day: number; is_active: boolean },
    actorMemberId: string,
  ): Promise<RecurringBill>;
  deleteRecurringBill(billId: string, actorMemberId: string): Promise<void>;
  listNotices(): Promise<MessNotice[]>;
  createNotice(
    input: { title: string; body: string; target_member_id?: string | null },
    actorMemberId: string,
  ): Promise<MessNotice>;
  markNoticeRead(noticeId: string, memberId: string): Promise<void>;
  replyToNotice(noticeId: string, message: string, memberId: string): Promise<MessNotice>;
  listJoinRequests(): Promise<MemberJoinRequest[]>;
  submitJoinRequest(input: {
    display_name: string;
    full_name: string;
    email: string;
    phone?: string | null;
  }): Promise<MemberJoinRequest>;
  approveJoinRequest(requestId: string, targetMemberId?: string | null): Promise<Member>;
  rejectJoinRequest(requestId: string): Promise<void>;
  listBillPayments(monthId: string): Promise<BillPayment[]>;
  toggleBillPayment(
    input: {
      bill_id: string;
      month_id: string;
      member_id: string;
      amount_paisa: number;
      paid: boolean;
    },
    actorMemberId: string,
  ): Promise<void>;
  markBillThankYouSeen(paymentId: string): Promise<void>;
  listExtraCharges(monthId: string): Promise<ExtraMemberCharge[]>;
  addExtraCharge(
    input: { member_id: string; charge_date: string; title: string; amount_paisa: number },
    actorMemberId: string,
  ): Promise<ExtraMemberCharge>;
  deleteExtraCharge(chargeId: string, actorMemberId: string): Promise<void>;
  updateMyProfile(
    input: {
      display_name: string;
      full_name: string;
      phone?: string | null;
      room_number?: string | null;
      avatar_url?: string | null;
    },
    actorMemberId: string,
  ): Promise<Member>;

  // Communication Center: Chat
  listChatMessages(limit?: number): Promise<ChatMessage[]>;
  sendChatMessage(
    input: { body: string; reply_to_id?: string | null; recipient_id?: string | null },
    actorMemberId: string,
  ): Promise<ChatMessage>;
  editChatMessage(
    messageId: string,
    newBody: string,
    actorMemberId: string,
  ): Promise<ChatMessage>;
  deleteChatMessage(messageId: string, actorMemberId: string): Promise<ChatMessage>;
  toggleChatReaction(
    messageId: string,
    emoji: string,
    actorMemberId: string,
  ): Promise<void>;
  markChatMessagesRead(messageIds: string[], memberId: string): Promise<void>;

  // Communication Center: Announcements
  listAnnouncements(): Promise<MessAnnouncement[]>;
  createAnnouncement(
    input: {
      title: string;
      body: string;
      category: AnnouncementCategory;
      is_pinned?: boolean;
    },
    actorMemberId: string,
  ): Promise<MessAnnouncement>;
  updateAnnouncement(
    id: string,
    input: {
      title?: string;
      body?: string;
      category?: AnnouncementCategory;
      is_pinned?: boolean;
    },
    actorMemberId: string,
  ): Promise<MessAnnouncement>;
  deleteAnnouncement(id: string, actorMemberId: string): Promise<void>;
  markAnnouncementRead(announcementId: string, memberId: string): Promise<void>;
  replyToAnnouncement(
    announcementId: string,
    message: string,
    memberId: string,
  ): Promise<MessAnnouncement>;

  // Communication Center: Polls
  listPolls(): Promise<MessPoll[]>;
  createPoll(
    input: {
      question: string;
      description?: string | null;
      options: string[];
      allow_multiple?: boolean;
      is_anonymous?: boolean;
      allow_vote_change?: boolean;
      closes_at?: string | null;
    },
    actorMemberId: string,
  ): Promise<MessPoll>;
  reviewPoll(
    pollId: string,
    approve: boolean,
    actorMemberId: string,
    rejectionReason?: string | null,
  ): Promise<MessPoll>;
  castPollVote(
    pollId: string,
    optionIds: string[],
    memberId: string,
  ): Promise<void>;
  closePoll(pollId: string, actorMemberId: string): Promise<MessPoll>;

  // Automated Notifications & Preferences
  listInAppNotifications(memberId: string, limit?: number): Promise<InAppNotification[]>;
  createInAppNotification(input: {
    member_id: string;
    type: NotificationType;
    title: string;
    body: string;
    link?: string | null;
    dedup_key?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<InAppNotification | null>;
  markNotificationsRead(memberId: string, notificationIds?: string[]): Promise<void>;
  getNotificationPreferences(memberId: string): Promise<NotificationPreference>;
  saveNotificationPreferences(
    memberId: string,
    prefs: Partial<Omit<NotificationPreference, 'member_id' | 'updated_at'>>,
  ): Promise<NotificationPreference>;
  savePushSubscription(
    memberId: string,
    sub: { endpoint: string; p256dh: string; auth: string; user_agent?: string | null },
  ): Promise<PushSubscriptionRecord>;
  removePushSubscription(memberId: string, endpoint: string): Promise<void>;
  updateCommunicationSettings(
    input: {
      message_edit_window_minutes: number;
      daily_meal_summary_enabled: boolean;
      daily_meal_summary_hour: number;
    },
    actorMemberId: string,
  ): Promise<MessSettings>;
}
