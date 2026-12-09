import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// M01 — Plans & Tenants & Subscriptions
export const plans = pgTable('plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  targetAudience: text('target_audience').notNull(),
  monthlyPrice: integer('monthly_price').notNull(),
  yearlyPrice: integer('yearly_price').notNull(),
  maxStudents: integer('max_students').notNull(),
  features: jsonb('features').$type<{
    billing: boolean;
    distribution: boolean;
    parentPortal: boolean;
    attendance: boolean;
    academics: boolean;
    cbt: boolean;
    ppdb: boolean;
  }>().notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const tenants = pgTable('tenants', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  jenjang: text('jenjang').notNull(), // TK, SD, SMP, SMA, SMK
  npsn: text('npsn').notNull(),
  address: text('address').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  brandColor: text('brand_color').notNull().default('#1B7A9E'),
  status: text('status').notNull().default('active'), // trial, active, grace_period, read_only, suspended
  gracePeriodDays: integer('grace_period_days').notNull().default(14),
  readOnlyOnExpire: boolean('read_only_on_expire').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const subscriptions = pgTable('subscriptions', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  planId: integer('plan_id')
    .references(() => plans.id)
    .notNull(),
  billingCycle: text('billing_cycle').notNull().default('monthly'), // monthly, yearly
  status: text('status').notNull().default('active'), // trial, active, grace_period, read_only, suspended
  trialEndsAt: text('trial_ends_at'),
  currentPeriodStart: text('current_period_start').notNull(),
  currentPeriodEnd: text('current_period_end').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const subscriptionInvoices = pgTable('subscription_invoices', {
  id: serial('id').primaryKey(),
  subscriptionId: integer('subscription_id')
    .references(() => subscriptions.id)
    .notNull(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  invoiceNumber: text('invoice_number').notNull().unique(),
  periodLabel: text('period_label').notNull(),
  amount: integer('amount').notNull(),
  dueDate: text('due_date').notNull(),
  status: text('status').notNull().default('unpaid'), // unpaid, pending_verification, paid, rejected
  proofNote: text('proof_note'),
  proofRef: text('proof_ref'),
  verifiedByUserId: integer('verified_by_user_id'),
  verifiedAt: timestamp('verified_at'),
  rejectionReason: text('rejection_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// M02 — Users & Multi-Role Tenant Memberships
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  phone: text('phone'),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  lastLoginAt: timestamp('last_login_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const tenantMemberships = pgTable('tenant_memberships', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  tenantId: integer('tenant_id').references(() => tenants.id),
  role: text('role').notNull(), // saas_owner, school_admin, principal, tu_staff, treasurer, distribution_officer, teacher, student, parent
  label: text('label').notNull(),
  customPermissions: jsonb('custom_permissions').$type<string[]>().notNull().default([]),
  employeeId: integer('employee_id'),
  studentId: integer('student_id'),
  guardianId: integer('guardian_id'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// M03 — Master Data
export const schoolProfiles = pgTable('school_profiles', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull()
    .unique(),
  vision: text('vision').notNull().default(''),
  headmasterName: text('headmaster_name').notNull().default(''),
  operationalHours: text('operational_hours').notNull().default('Senin - Jumat, 07:00 - 15:00 WIB'),
  bankAccountInfo: text('bank_account_info').notNull().default(''),
  receiptPrefix: text('receipt_prefix').notNull().default('KWT'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const academicYears = pgTable('academic_years', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  name: text('name').notNull(), // e.g., 2026/2027
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  isActive: boolean('is_active').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const semesters = pgTable('semesters', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  academicYearId: integer('academic_year_id')
    .references(() => academicYears.id)
    .notNull(),
  name: text('name').notNull(), // Ganjil, Genap
  isActive: boolean('is_active').notNull().default(false),
});

export const employees = pgTable('employees', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  nip: text('nip').notNull(),
  fullName: text('full_name').notNull(),
  position: text('position').notNull(), // Guru, Kepala Sekolah, TU, Bendahara, Petugas Distribusi, Caraka
  employmentStatus: text('employment_status').notNull().default('Tetap'), // Tetap, Kontrak, Honorer
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  joinDate: text('join_date').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const schoolClasses = pgTable('school_classes', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  academicYearId: integer('academic_year_id')
    .references(() => academicYears.id)
    .notNull(),
  name: text('name').notNull(),
  gradeLevel: text('grade_level').notNull(),
  roomName: text('room_name').notNull(),
  homeroomEmployeeId: integer('homeroom_employee_id').references(() => employees.id),
  capacity: integer('capacity').notNull().default(30),
});

export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  curriculum: text('curriculum').notNull().default('Kurikulum Merdeka'),
  gradeLevel: text('grade_level').notNull(),
});

export const teacherAssignments = pgTable('teacher_assignments', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  employeeId: integer('employee_id')
    .references(() => employees.id)
    .notNull(),
  academicYearId: integer('academic_year_id')
    .references(() => academicYears.id)
    .notNull(),
  classId: integer('class_id')
    .references(() => schoolClasses.id)
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id)
    .notNull(),
  isHomeroom: boolean('is_homeroom').notNull().default(false),
  scheduleLabel: text('schedule_label').notNull().default('Senin, 07:30 - 09:00'),
});

// M04 — Students, Guardians & Enrollments
export const students = pgTable(
  'students',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id)
      .notNull(),
    nis: text('nis').notNull(),
    nisn: text('nisn').notNull(),
    fullName: text('full_name').notNull(),
    gender: text('gender').notNull(), // L, P
    birthDate: text('birth_date').notNull(),
    address: text('address').notNull(),
    status: text('status').notNull().default('active'), // active, graduated, mutated, archived
    achievements: jsonb('achievements').$type<string[]>().notNull().default([]),
    restrictedNote: text('restricted_note').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('students_tenant_nis_idx').on(table.tenantId, table.nis)]
);

export const guardians = pgTable('guardians', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  fullName: text('full_name').notNull(),
  relation: text('relation').notNull(), // Ayah, Ibu, Wali
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  address: text('address').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const studentGuardians = pgTable('student_guardians', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  studentId: integer('student_id')
    .references(() => students.id)
    .notNull(),
  guardianId: integer('guardian_id')
    .references(() => guardians.id)
    .notNull(),
  relationship: text('relationship').notNull(),
  isPrimary: boolean('is_primary').notNull().default(true),
  verifiedAt: timestamp('verified_at'),
  verifiedByUserId: integer('verified_by_user_id'),
});

export const enrollments = pgTable('enrollments', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  studentId: integer('student_id')
    .references(() => students.id)
    .notNull(),
  academicYearId: integer('academic_year_id')
    .references(() => academicYears.id)
    .notNull(),
  classId: integer('class_id')
    .references(() => schoolClasses.id)
    .notNull(),
  status: text('status').notNull().default('active'), // active, promoted, mutated, graduated
  enrolledAt: timestamp('enrolled_at').defaultNow().notNull(),
});

// M06 — Books & Uniforms Distribution
export const items = pgTable('items', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(), // buku, seragam
  sizeVariant: text('size_variant').notNull(),
  unitPrice: integer('unit_price').notNull().default(0),
  stockQty: integer('stock_qty').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const stockMovements = pgTable('stock_movements', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  itemId: integer('item_id')
    .references(() => items.id)
    .notNull(),
  movementType: text('movement_type').notNull(), // in, out, adjustment
  quantity: integer('quantity').notNull(),
  note: text('note').notNull(),
  recordedByUserId: integer('recorded_by_user_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const distributions = pgTable('distributions', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  studentId: integer('student_id')
    .references(() => students.id)
    .notNull(),
  academicYearId: integer('academic_year_id')
    .references(() => academicYears.id)
    .notNull(),
  itemId: integer('item_id')
    .references(() => items.id)
    .notNull(),
  allocatedQty: integer('allocated_qty').notNull(),
  takenQty: integer('taken_qty').notNull().default(0),
  status: text('status').notNull().default('unclaimed'), // unclaimed, partial, completed
  lastTakenAt: timestamp('last_taken_at'),
  officerName: text('officer_name'),
  receiptNote: text('receipt_note'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// M07 — School Billing & Manual Payments
export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  studentId: integer('student_id')
    .references(() => students.id)
    .notNull(),
  academicYearId: integer('academic_year_id')
    .references(() => academicYears.id)
    .notNull(),
  invoiceNumber: text('invoice_number').notNull(),
  billingType: text('billing_type').notNull(), // SPP, Uang Gedung, Kegiatan, Buku, Seragam
  periodMonth: text('period_month').notNull(), // YYYY-MM or '2026-TA'
  title: text('title').notNull(),
  grossAmount: integer('gross_amount').notNull(),
  discountAmount: integer('discount_amount').notNull().default(0),
  discountType: text('discount_type').notNull().default('none'), // none, potongan, beasiswa, dispensasi
  netAmount: integer('net_amount').notNull(),
  paidAmount: integer('paid_amount').notNull().default(0),
  dueDate: text('due_date').notNull(), // YYYY-MM-DD
  status: text('status').notNull().default('unpaid'), // unpaid, partial, paid, overdue, cancelled
  cancelReason: text('cancel_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  studentId: integer('student_id')
    .references(() => students.id)
    .notNull(),
  receiptNumber: text('receipt_number').notNull(),
  method: text('method').notNull(), // cash, manual_transfer
  amount: integer('amount').notNull(),
  paymentDate: text('payment_date').notNull(), // YYYY-MM-DD
  proofReference: text('proof_reference').notNull().default(''),
  proofFileName: text('proof_file_name'),
  proofFileMime: text('proof_file_mime'),
  proofFileSize: integer('proof_file_size'),
  proofFileData: text('proof_file_data'),
  payerNote: text('payer_note').notNull().default(''),
  status: text('status').notNull().default('pending_verification'), // pending_verification, verified, rejected, reversed
  recordedByUserId: integer('recorded_by_user_id'),
  verifiedByUserId: integer('verified_by_user_id'),
  verifiedAt: timestamp('verified_at'),
  rejectionReason: text('rejection_reason'),
  reversalReason: text('reversal_reason'),
  reversedAt: timestamp('reversed_at'),
  reversedByUserId: integer('reversed_by_user_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const paymentAllocations = pgTable('payment_allocations', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  paymentId: integer('payment_id')
    .references(() => payments.id)
    .notNull(),
  invoiceId: integer('invoice_id')
    .references(() => invoices.id)
    .notNull(),
  allocatedAmount: integer('allocated_amount').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// M08 — Reminders, Announcements & Notifications
export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  targetType: text('target_type').notNull(), // school, class, guardian, user
  targetClassId: integer('target_class_id'),
  targetGuardianId: integer('target_guardian_id'),
  targetUserId: integer('target_user_id'),
  channel: text('channel').notNull().default('in_app'),
  category: text('category').notNull(), // announcement, spp_reminder, distribution_reminder, payment_status
  title: text('title').notNull(),
  message: text('message').notNull(),
  dedupeKey: text('dedupe_key'),
  isRead: boolean('is_read').notNull().default(false),
  createdByUserId: integer('created_by_user_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Audit Log & Support Tickets
export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id').references(() => tenants.id),
  actorUserId: integer('actor_user_id'),
  actorEmail: text('actor_email').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  reason: text('reason'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const supportTickets = pgTable('support_tickets', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  createdByEmail: text('created_by_email').notNull(),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  status: text('status').notNull().default('open'), // open, in_progress, resolved
  ownerReply: text('owner_reply'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
