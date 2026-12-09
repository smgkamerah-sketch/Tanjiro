import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  tenants,
  subscriptions,
  plans,
  users,
  tenantMemberships,
  schoolProfiles,
  academicYears,
  semesters,
  schoolClasses,
  subjects,
  employees,
  teacherAssignments,
  students,
  guardians,
  studentGuardians,
  enrollments,
  items,
  stockMovements,
  distributions,
  invoices,
  payments,
  paymentAllocations,
  notifications,
  auditLogs,
  supportTickets,
} from '../../db/schema.ts';
import { AuthRequest, requireAuth, requireMembership, writeAuditLog } from '../../middleware/auth.ts';
import { computeInvoiceStatus, getRoleDisplayName, hasPermission } from '../rbac.ts';
import { generateUniqueCode, HttpError } from '../ids.ts';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';

export const backofficeRouter = Router();

backofficeRouter.use(requireAuth);

function parsePagination(query: Record<string, unknown>, pageKey = 'page', defaultLimit = 50, maxLimit = 200) {
  const rawPage = Number(query[pageKey]);
  const rawLimit = Number(query.limit);
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, maxLimit) : defaultLimit;
  return { page, limit };
}

function paginateList<T>(list: T[], page: number, limit: number) {
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;
  return {
    items: list.slice(start, start + limit),
    pagination: {
      page: safePage,
      limit,
      total,
      totalPages,
    },
  };
}

// ==================== M09: DASHBOARD & SPP REPORT ====================
backofficeRouter.get('/dashboard', requireMembership('dashboard:view'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const classIdFilter = req.query.classId ? Number(req.query.classId) : null;
  const periodMonthFilter = typeof req.query.periodMonth === 'string' && req.query.periodMonth !== 'all'
    ? req.query.periodMonth
    : null;

  try {
    const [
      tenantRow,
      subRows,
      allClasses,
      allStudents,
      allEnrollments,
      allEmployees,
      allInvoices,
      allPayments,
      allDistributions,
      allItems,
      activeAY,
    ] = await Promise.all([
      db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
      db
        .select({ sub: subscriptions, plan: plans })
        .from(subscriptions)
        .innerJoin(plans, eq(subscriptions.planId, plans.id))
        .where(eq(subscriptions.tenantId, tenantId))
        .limit(1),
      db.select().from(schoolClasses).where(eq(schoolClasses.tenantId, tenantId)),
      db.select().from(students).where(eq(students.tenantId, tenantId)),
      db.select().from(enrollments).where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.status, 'active'))),
      db.select().from(employees).where(and(eq(employees.tenantId, tenantId), eq(employees.isActive, true))),
      db.select().from(invoices).where(eq(invoices.tenantId, tenantId)),
      db.select().from(payments).where(eq(payments.tenantId, tenantId)),
      db.select().from(distributions).where(eq(distributions.tenantId, tenantId)),
      db.select().from(items).where(eq(items.tenantId, tenantId)),
      db.select().from(academicYears).where(and(eq(academicYears.tenantId, tenantId), eq(academicYears.isActive, true))).limit(1),
    ]);

    const enrollmentByStudent = new Map(allEnrollments.map((e) => [e.studentId, e.classId]));
    const activeStudents = allStudents.filter((s) => s.status === 'active');
    const scopedStudents = classIdFilter
      ? activeStudents.filter((s) => enrollmentByStudent.get(s.id) === classIdFilter)
      : activeStudents;
    const scopedStudentIds = new Set(scopedStudents.map((s) => s.id));

    // Recompute live status per PDD §06 (overdue check on positive balance past dueDate)
    const scopedInvoices = allInvoices
      .filter((inv) => inv.status !== 'cancelled')
      .filter((inv) => scopedStudentIds.has(inv.studentId))
      .filter((inv) => (periodMonthFilter ? inv.periodMonth === periodMonthFilter : true))
      .map((inv) => {
        const liveStatus = computeInvoiceStatus({
          netAmount: inv.netAmount,
          paidAmount: inv.paidAmount,
          dueDate: inv.dueDate,
          currentStatus: inv.status,
        });
        return { ...inv, liveStatus, balance: Math.max(0, inv.netAmount - inv.paidAmount) };
      });

    // Strict PDD §04 SPP Report rules:
    // 1. Separate student counts, invoice counts, and Rupiah nominal.
    // 2. Collection rate nominal = verified allocated payments / net billed amount in same period.
    // 3. NEVER count pending_verification payments as verified revenue!
    const totalNetNominal = scopedInvoices.reduce((acc, i) => acc + i.netAmount, 0);
    const verifiedAllocatedNominal = scopedInvoices.reduce((acc, i) => acc + i.paidAmount, 0);
    const remainingNominal = Math.max(0, totalNetNominal - verifiedAllocatedNominal);
    const collectionRateNominal = totalNetNominal > 0
      ? Number(((verifiedAllocatedNominal / totalNetNominal) * 100).toFixed(1))
      : 0;

    // Invoice-level counts
    const invoiceCounts = {
      total: scopedInvoices.length,
      paid: scopedInvoices.filter((i) => i.liveStatus === 'paid').length,
      partial: scopedInvoices.filter((i) => i.liveStatus === 'partial').length,
      unpaid: scopedInvoices.filter((i) => i.liveStatus === 'unpaid').length,
      overdue: scopedInvoices.filter((i) => i.liveStatus === 'overdue').length,
    };

    // Student-level settlement status (calculated separately per PDD!)
    const studentSettlement = { lunas: 0, belumBayar: 0, menunggak: 0, sebagian: 0 };
    for (const st of scopedStudents) {
      const stInvs = scopedInvoices.filter((i) => i.studentId === st.id);
      if (stInvs.length === 0) continue;
      if (stInvs.some((i) => i.liveStatus === 'overdue')) {
        studentSettlement.menunggak += 1;
      } else if (stInvs.every((i) => i.liveStatus === 'paid')) {
        studentSettlement.lunas += 1;
      } else if (stInvs.some((i) => i.liveStatus === 'partial' || i.paidAmount > 0)) {
        studentSettlement.sebagian += 1;
      } else {
        studentSettlement.belumBayar += 1;
      }
    }

    // Pending transfer proofs (explicitly separated from verified revenue!)
    const pendingPayments = allPayments.filter(
      (p) => p.status === 'pending_verification' && scopedStudentIds.has(p.studentId)
    );
    const pendingTransferNominal = pendingPayments.reduce((acc, p) => acc + p.amount, 0);

    // Distribution incomplete summary
    const scopedDistributions = allDistributions.filter((d) => scopedStudentIds.has(d.studentId));
    const incompleteDistributions = scopedDistributions.filter((d) => d.status !== 'completed');

    // Per-class breakdown for charts & table
    const classBreakdown = allClasses.map((cls) => {
      const clsStudentIds = new Set(
        activeStudents.filter((s) => enrollmentByStudent.get(s.id) === cls.id).map((s) => s.id)
      );
      const clsInvoices = scopedInvoices.filter((i) => clsStudentIds.has(i.studentId));
      const net = clsInvoices.reduce((acc, i) => acc + i.netAmount, 0);
      const paid = clsInvoices.reduce((acc, i) => acc + i.paidAmount, 0);
      const overdueCount = clsInvoices.filter((i) => i.liveStatus === 'overdue').length;
      const unpaidDist = allDistributions.filter((d) => clsStudentIds.has(d.studentId) && d.status !== 'completed').length;
      return {
        classId: cls.id,
        className: cls.name,
        studentCount: clsStudentIds.size,
        invoiceCount: clsInvoices.length,
        netNominal: net,
        verifiedNominal: paid,
        remainingNominal: Math.max(0, net - paid),
        collectionRate: net > 0 ? Number(((paid / net) * 100).toFixed(1)) : 0,
        overdueInvoices: overdueCount,
        incompleteDistributions: unpaidDist,
      };
    });

    const availablePeriods = Array.from(new Set(allInvoices.map((i) => i.periodMonth))).sort().reverse();

    res.json({
      tenant: tenantRow[0] ?? null,
      subscription: subRows[0] ?? null,
      activeAcademicYear: activeAY[0] ?? null,
      filters: {
        classes: allClasses,
        periods: availablePeriods,
      },
      metrics: {
        activeStudents: scopedStudents.length,
        activeEmployees: allEmployees.length,
        totalNetNominal,
        verifiedAllocatedNominal,
        remainingNominal,
        collectionRateNominal,
        pendingVerificationCount: pendingPayments.length,
        pendingTransferNominal,
        invoiceCounts,
        studentSettlement,
        distributionIncompleteCount: incompleteDistributions.length,
        lowStockItemsCount: allItems.filter((it) => it.stockQty <= 3).length,
      },
      classBreakdown,
    });
  } catch (err) {
    console.error('Backoffice dashboard failed:', err);
    res.status(500).json({ error: 'Gagal memuat dashboard sekolah.' });
  }
});

// ==================== M03: MASTER DATA ====================
backofficeRouter.get('/master', requireMembership('master:read'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  try {
    const [tenantRow, profileRow, ayRows, semRows, classRows, subjectRows, empRows] = await Promise.all([
      db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
      db.select().from(schoolProfiles).where(eq(schoolProfiles.tenantId, tenantId)).limit(1),
      db.select().from(academicYears).where(eq(academicYears.tenantId, tenantId)).orderBy(desc(academicYears.id)),
      db.select().from(semesters).where(eq(semesters.tenantId, tenantId)),
      db.select().from(schoolClasses).where(eq(schoolClasses.tenantId, tenantId)),
      db.select().from(subjects).where(eq(subjects.tenantId, tenantId)),
      db.select().from(employees).where(eq(employees.tenantId, tenantId)),
    ]);

    res.json({
      tenant: tenantRow[0] ?? null,
      profile: profileRow[0] ?? null,
      academicYears: ayRows,
      semesters: semRows,
      classes: classRows,
      subjects: subjectRows,
      employees: empRows,
    });
  } catch (err) {
    console.error('Fetch master data failed:', err);
    res.status(500).json({ error: 'Gagal memuat master data sekolah.' });
  }
});

const updateProfileSchema = z.object({
  vision: z.string().max(400),
  headmasterName: z.string().min(2).max(120),
  operationalHours: z.string().min(3).max(120),
  bankAccountInfo: z.string().min(5).max(300),
  receiptPrefix: z.string().min(2).max(12),
});

backofficeRouter.put('/master/profile', requireMembership('master:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Data profil sekolah tidak valid.' });
  }
  try {
    await db
      .insert(schoolProfiles)
      .values({ tenantId, ...parsed.data })
      .onConflictDoUpdate({
        target: schoolProfiles.tenantId,
        set: { ...parsed.data, updatedAt: new Date() },
      });
    res.json({ ok: true });
  } catch (err) {
    console.error('Update profile failed:', err);
    res.status(500).json({ error: 'Gagal memperbarui profil sekolah.' });
  }
});

const createClassSchema = z.object({
  name: z.string().min(1).max(30),
  gradeLevel: z.string().min(1).max(30),
  roomName: z.string().min(1).max(60),
  capacity: z.number().int().min(5).max(60),
  homeroomEmployeeId: z.number().int().positive().nullable().optional(),
});

backofficeRouter.post('/master/classes', requireMembership('master:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = createClassSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Data kelas tidak valid.' });
  }
  try {
    const [ay] = await db
      .select()
      .from(academicYears)
      .where(and(eq(academicYears.tenantId, tenantId), eq(academicYears.isActive, true)))
      .limit(1);
    if (!ay) return res.status(400).json({ error: 'Belum ada Tahun Ajaran aktif.' });

    const [cls] = await db
      .insert(schoolClasses)
      .values({
        tenantId,
        academicYearId: ay.id,
        name: parsed.data.name,
        gradeLevel: parsed.data.gradeLevel,
        roomName: parsed.data.roomName,
        capacity: parsed.data.capacity,
        homeroomEmployeeId: parsed.data.homeroomEmployeeId ?? null,
      })
      .returning();

    res.status(201).json({ class: cls });
  } catch (err) {
    console.error('Create class failed:', err);
    res.status(500).json({ error: 'Gagal menambahkan kelas.' });
  }
});

const createSubjectSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(100),
  curriculum: z.string().min(2).max(60),
  gradeLevel: z.string().min(1).max(30),
});

backofficeRouter.post('/master/subjects', requireMembership('master:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = createSubjectSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Data mata pelajaran tidak valid.' });
  }
  try {
    const [subj] = await db.insert(subjects).values({ tenantId, ...parsed.data }).returning();
    res.status(201).json({ subject: subj });
  } catch (err) {
    console.error('Create subject failed:', err);
    res.status(500).json({ error: 'Gagal menambahkan mata pelajaran.' });
  }
});

backofficeRouter.patch('/master/classes/:id', requireMembership('master:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const classId = Number(req.params.id);
  const parsed = createClassSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(classId) || classId <= 0) {
    return res.status(400).json({ error: 'Data pembaruan kelas tidak valid.' });
  }
  try {
    if (parsed.data.homeroomEmployeeId) {
      const [emp] = await db
        .select({ id: employees.id })
        .from(employees)
        .where(and(eq(employees.id, parsed.data.homeroomEmployeeId), eq(employees.tenantId, tenantId)))
        .limit(1);
      if (!emp) {
        return res.status(404).json({ error: 'Wali kelas yang dipilih tidak ditemukan pada sekolah ini.' });
      }
    }

    const [updated] = await db
      .update(schoolClasses)
      .set({
        name: parsed.data.name.trim(),
        gradeLevel: parsed.data.gradeLevel.trim(),
        roomName: parsed.data.roomName.trim(),
        capacity: parsed.data.capacity,
        homeroomEmployeeId: parsed.data.homeroomEmployeeId ?? null,
      })
      .where(and(eq(schoolClasses.id, classId), eq(schoolClasses.tenantId, tenantId)))
      .returning();

    if (!updated) {
      return res.status(404).json({ error: 'Kelas tidak ditemukan.' });
    }

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'CLASS_UPDATED',
      entityType: 'school_class',
      entityId: String(updated.id),
      metadata: { name: updated.name, gradeLevel: updated.gradeLevel, roomName: updated.roomName },
    });

    res.json({ class: updated });
  } catch (err) {
    console.error('Update class failed:', err);
    res.status(500).json({ error: 'Gagal memperbarui data kelas.' });
  }
});

backofficeRouter.patch('/master/subjects/:id', requireMembership('master:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const subjectId = Number(req.params.id);
  const parsed = createSubjectSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(subjectId) || subjectId <= 0) {
    return res.status(400).json({ error: 'Data pembaruan mata pelajaran tidak valid.' });
  }
  try {
    const [updated] = await db
      .update(subjects)
      .set({
        code: parsed.data.code.trim(),
        name: parsed.data.name.trim(),
        curriculum: parsed.data.curriculum.trim(),
        gradeLevel: parsed.data.gradeLevel.trim(),
      })
      .where(and(eq(subjects.id, subjectId), eq(subjects.tenantId, tenantId)))
      .returning();

    if (!updated) {
      return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
    }

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'SUBJECT_UPDATED',
      entityType: 'subject',
      entityId: String(updated.id),
      metadata: { code: updated.code, name: updated.name },
    });

    res.json({ subject: updated });
  } catch (err) {
    console.error('Update subject failed:', err);
    res.status(500).json({ error: 'Gagal memperbarui data mata pelajaran.' });
  }
});

// ==================== M04: STUDENTS & GUARDIANS & 360 PROFILE ====================
backofficeRouter.get('/students', requireMembership('students:read'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const canReadRestricted = hasPermission(req.membership!.role, 'students:restricted_read', req.membership!.customPermissions);
  try {
    const [studentRows, enrollmentRows, classRows, guardianRows, linkRows, invoiceRows] = await Promise.all([
      db.select().from(students).where(eq(students.tenantId, tenantId)).orderBy(students.nis),
      db.select().from(enrollments).where(eq(enrollments.tenantId, tenantId)),
      db.select().from(schoolClasses).where(eq(schoolClasses.tenantId, tenantId)),
      db.select().from(guardians).where(eq(guardians.tenantId, tenantId)),
      db.select().from(studentGuardians).where(eq(studentGuardians.tenantId, tenantId)),
      db.select().from(invoices).where(and(eq(invoices.tenantId, tenantId), ne(invoices.status, 'cancelled'))),
    ]);

    const classMap = new Map(classRows.map((c) => [c.id, c]));
    const guardianMap = new Map(guardianRows.map((g) => [g.id, g]));

    const result = studentRows.map((st) => {
      const activeEnr = enrollmentRows.find((e) => e.studentId === st.id && e.status === 'active');
      const cls = activeEnr ? classMap.get(activeEnr.classId) : null;
      const stLinks = linkRows
        .filter((l) => l.studentId === st.id)
        .map((l) => ({
          ...l,
          guardian: guardianMap.get(l.guardianId) ?? null,
        }));
      const stInvs = invoiceRows.filter((i) => i.studentId === st.id);
      const totalArrears = stInvs.reduce((acc, i) => acc + Math.max(0, i.netAmount - i.paidAmount), 0);

      return {
        ...st,
        restrictedNote: canReadRestricted ? st.restrictedNote : null,
        activeClass: cls ? { id: cls.id, name: cls.name, gradeLevel: cls.gradeLevel } : null,
        guardians: stLinks,
        totalArrears,
      };
    });

    const { page, limit } = parsePagination(req.query as Record<string, unknown>, 'page', 50, 200);
    const paged = paginateList(result, page, limit);

    res.json({
      students: paged.items,
      pagination: paged.pagination,
      classes: classRows,
      guardians: guardianRows,
    });
  } catch (err) {
    console.error('Fetch students failed:', err);
    res.status(500).json({ error: 'Gagal memuat data siswa.' });
  }
});

backofficeRouter.get('/students/:id', requireMembership('students:read'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const studentId = Number(req.params.id);
  if (!Number.isInteger(studentId) || studentId <= 0) {
    return res.status(400).json({ error: 'ID siswa tidak valid.' });
  }
  const canReadRestricted = hasPermission(req.membership!.role, 'students:restricted_read', req.membership!.customPermissions);

  try {
    const [st] = await db
      .select()
      .from(students)
      .where(and(eq(students.id, studentId), eq(students.tenantId, tenantId)))
      .limit(1);
    if (!st) {
      return res.status(404).json({ error: 'Siswa tidak ditemukan pada sekolah ini.' });
    }

    const [enrRows, ayRows, classRows, linkRows, guardianRows, invRows, payRows, distRows, itemRows] = await Promise.all([
      db.select().from(enrollments).where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.studentId, studentId))).orderBy(desc(enrollments.enrolledAt)),
      db.select().from(academicYears).where(eq(academicYears.tenantId, tenantId)),
      db.select().from(schoolClasses).where(eq(schoolClasses.tenantId, tenantId)),
      db.select().from(studentGuardians).where(and(eq(studentGuardians.tenantId, tenantId), eq(studentGuardians.studentId, studentId))),
      db.select().from(guardians).where(eq(guardians.tenantId, tenantId)),
      db.select().from(invoices).where(and(eq(invoices.tenantId, tenantId), eq(invoices.studentId, studentId))).orderBy(desc(invoices.periodMonth)),
      db.select().from(payments).where(and(eq(payments.tenantId, tenantId), eq(payments.studentId, studentId))).orderBy(desc(payments.createdAt)),
      db.select().from(distributions).where(and(eq(distributions.tenantId, tenantId), eq(distributions.studentId, studentId))),
      db.select().from(items).where(eq(items.tenantId, tenantId)),
    ]);

    const ayMap = new Map(ayRows.map((a) => [a.id, a.name]));
    const clsMap = new Map(classRows.map((c) => [c.id, c.name]));
    const grdMap = new Map(guardianRows.map((g) => [g.id, g]));
    const itemMap = new Map(itemRows.map((it) => [it.id, it]));

    res.json({
      student: {
        ...st,
        restrictedNote: canReadRestricted ? st.restrictedNote : null,
        canViewRestrictedNote: canReadRestricted,
      },
      enrollments: enrRows.map((e) => ({
        ...e,
        academicYearName: ayMap.get(e.academicYearId) ?? '-',
        className: clsMap.get(e.classId) ?? '-',
      })),
      guardians: linkRows.map((l) => ({
        ...l,
        guardian: grdMap.get(l.guardianId) ?? null,
      })),
      invoices: invRows.map((inv) => ({
        ...inv,
        liveStatus: computeInvoiceStatus({
          netAmount: inv.netAmount,
          paidAmount: inv.paidAmount,
          dueDate: inv.dueDate,
          currentStatus: inv.status,
        }),
        balance: Math.max(0, inv.netAmount - inv.paidAmount),
      })),
      payments: payRows.map(({ proofFileData, ...rest }) => ({
        ...rest,
        hasProofFile: Boolean(proofFileData && rest.proofFileMime),
      })),
      distributions: distRows.map((d) => ({
        ...d,
        item: itemMap.get(d.itemId) ?? null,
      })),
    });
  } catch (err) {
    console.error('Student 360 profile failed:', err);
    res.status(500).json({ error: 'Gagal memuat Student 360° Profile.' });
  }
});

const createStudentSchema = z.object({
  nis: z.string().min(3).max(30),
  nisn: z.string().min(4).max(30),
  fullName: z.string().min(2).max(120),
  gender: z.enum(['L', 'P']),
  birthDate: z.string().min(8).max(20),
  address: z.string().min(3).max(240),
  classId: z.number().int().positive(),
  guardianName: z.string().min(2).max(120),
  guardianRelation: z.enum(['Ayah', 'Ibu', 'Wali']),
  guardianPhone: z.string().min(6).max(30),
  guardianEmail: z.string().email(),
});

backofficeRouter.post('/students', requireMembership('students:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = createStudentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data siswa tidak lengkap.' });
  }
  const d = parsed.data;

  try {
    // Check subscription student capacity limit (PDD §06)
    const subRows = await db
      .select({ plan: plans })
      .from(subscriptions)
      .innerJoin(plans, eq(subscriptions.planId, plans.id))
      .where(eq(subscriptions.tenantId, tenantId))
      .limit(1);

    const activeCountRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(students)
      .where(and(eq(students.tenantId, tenantId), eq(students.status, 'active')));

    const maxStudents = subRows[0]?.plan.maxStudents ?? 200;
    const currentCount = activeCountRes[0]?.count ?? 0;
    if (currentCount >= maxStudents) {
      return res.status(403).json({
        error: `Kapasitas paket tercapai (${currentCount}/${maxStudents} siswa aktif). Silakan upgrade paket untuk menambah siswa baru.`,
      });
    }

    // Check unique NIS per tenant
    const dupNis = await db
      .select()
      .from(students)
      .where(and(eq(students.tenantId, tenantId), eq(students.nis, d.nis)))
      .limit(1);
    if (dupNis.length > 0) {
      return res.status(409).json({ error: `NIS "${d.nis}" sudah terdaftar di sekolah ini.` });
    }

    // Verify class belongs to same tenant
    const [cls] = await db
      .select()
      .from(schoolClasses)
      .where(and(eq(schoolClasses.id, d.classId), eq(schoolClasses.tenantId, tenantId)))
      .limit(1);
    if (!cls) {
      return res.status(404).json({ error: 'Kelas tujuan tidak ditemukan pada sekolah ini.' });
    }

    const [createdStudent] = await db
      .insert(students)
      .values({
        tenantId,
        nis: d.nis,
        nisn: d.nisn,
        fullName: d.fullName,
        gender: d.gender,
        birthDate: d.birthDate,
        address: d.address,
      })
      .returning();

    const [createdGuardian] = await db
      .insert(guardians)
      .values({
        tenantId,
        fullName: d.guardianName,
        relation: d.guardianRelation,
        phone: d.guardianPhone,
        email: d.guardianEmail,
        address: d.address,
      })
      .returning();

    await db.insert(studentGuardians).values({
      tenantId,
      studentId: createdStudent.id,
      guardianId: createdGuardian.id,
      relationship: d.guardianRelation,
      isPrimary: true,
      verifiedAt: new Date(),
      verifiedByUserId: req.dbUser!.id,
    });

    await db.insert(enrollments).values({
      tenantId,
      studentId: createdStudent.id,
      academicYearId: cls.academicYearId,
      classId: cls.id,
      status: 'active',
    });

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'STUDENT_CREATED',
      entityType: 'student',
      entityId: String(createdStudent.id),
      metadata: { nis: d.nis, fullName: d.fullName, className: cls.name },
    });

    res.status(201).json({ student: createdStudent });
  } catch (err) {
    console.error('Create student failed:', err);
    res.status(500).json({ error: 'Gagal menambahkan data siswa.' });
  }
});

const promoteOrMutateSchema = z.object({
  action: z.enum(['promote', 'mutate', 'graduate']),
  targetClassId: z.number().int().positive().optional(),
  reason: z.string().min(3).max(240),
});

backofficeRouter.post('/students/:id/lifecycle', requireMembership('students:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const studentId = Number(req.params.id);
  const parsed = promoteOrMutateSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(studentId)) {
    return res.status(400).json({ error: 'Data perubahan status siswa tidak valid.' });
  }

  try {
    const [st] = await db
      .select()
      .from(students)
      .where(and(eq(students.id, studentId), eq(students.tenantId, tenantId)))
      .limit(1);
    if (!st) return res.status(404).json({ error: 'Siswa tidak ditemukan.' });

    // Preserve enrollment history and NEVER erase existing arrears! (PDD §06)
    if (parsed.data.action === 'promote') {
      if (!parsed.data.targetClassId) {
        return res.status(400).json({ error: 'Kelas tujuan wajib dipilih untuk kenaikan/pindah kelas.' });
      }
      const [cls] = await db
        .select()
        .from(schoolClasses)
        .where(and(eq(schoolClasses.id, parsed.data.targetClassId), eq(schoolClasses.tenantId, tenantId)))
        .limit(1);
      if (!cls) return res.status(404).json({ error: 'Kelas tujuan tidak valid.' });

      await db
        .update(enrollments)
        .set({ status: 'promoted' })
        .where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.studentId, studentId), eq(enrollments.status, 'active')));

      await db.insert(enrollments).values({
        tenantId,
        studentId,
        academicYearId: cls.academicYearId,
        classId: cls.id,
        status: 'active',
      });
    } else {
      const nextStatus = parsed.data.action === 'graduate' ? 'graduated' : 'mutated';
      await db.update(students).set({ status: nextStatus }).where(eq(students.id, studentId));
      await db
        .update(enrollments)
        .set({ status: nextStatus })
        .where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.studentId, studentId), eq(enrollments.status, 'active')));
    }

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: `STUDENT_${parsed.data.action.toUpperCase()}`,
      entityType: 'student',
      entityId: String(studentId),
      reason: parsed.data.reason,
      metadata: { nis: st.nis, targetClassId: parsed.data.targetClassId ?? null },
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Student lifecycle update failed:', err);
    res.status(500).json({ error: 'Gagal memperbarui status kelas/siswa.' });
  }
});

const updateStudentSchema = z.object({
  nis: z.string().min(3).max(30),
  nisn: z.string().min(4).max(30),
  fullName: z.string().min(2).max(120),
  gender: z.enum(['L', 'P']),
  birthDate: z.string().min(8).max(20),
  address: z.string().min(3).max(240),
  achievements: z.array(z.string().min(1).max(160)).max(20).optional(),
});

backofficeRouter.patch('/students/:id', requireMembership('students:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const studentId = Number(req.params.id);
  const parsed = updateStudentSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(studentId) || studentId <= 0) {
    return res.status(400).json({ error: parsed.success ? 'ID siswa tidak valid.' : parsed.error.issues[0]?.message ?? 'Data siswa tidak valid.' });
  }
  const d = parsed.data;
  try {
    const [existing] = await db
      .select()
      .from(students)
      .where(and(eq(students.id, studentId), eq(students.tenantId, tenantId)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Siswa tidak ditemukan.' });

    if (d.nis.trim() !== existing.nis) {
      const dup = await db
        .select({ id: students.id })
        .from(students)
        .where(and(eq(students.tenantId, tenantId), eq(students.nis, d.nis.trim()), ne(students.id, studentId)))
        .limit(1);
      if (dup.length > 0) {
        return res.status(409).json({ error: `NIS "${d.nis.trim()}" sudah digunakan siswa lain di sekolah ini.` });
      }
    }

    const [updated] = await db
      .update(students)
      .set({
        nis: d.nis.trim(),
        nisn: d.nisn.trim(),
        fullName: d.fullName.trim(),
        gender: d.gender,
        birthDate: d.birthDate,
        address: d.address.trim(),
        achievements: d.achievements !== undefined ? d.achievements.map((a) => a.trim()).filter(Boolean) : existing.achievements,
      })
      .where(and(eq(students.id, studentId), eq(students.tenantId, tenantId)))
      .returning();

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'STUDENT_UPDATED',
      entityType: 'student',
      entityId: String(updated.id),
      metadata: { nis: updated.nis, fullName: updated.fullName },
    });

    res.json({ student: updated });
  } catch (err) {
    console.error('Update student failed:', err);
    res.status(500).json({ error: 'Gagal memperbarui data siswa.' });
  }
});

const updateGuardianSchema = z.object({
  fullName: z.string().min(2).max(120),
  relation: z.enum(['Ayah', 'Ibu', 'Wali']),
  phone: z.string().min(6).max(30),
  email: z.string().email(),
  address: z.string().min(3).max(240),
});

backofficeRouter.patch('/guardians/:id', requireMembership('students:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const guardianId = Number(req.params.id);
  const parsed = updateGuardianSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(guardianId) || guardianId <= 0) {
    return res.status(400).json({ error: 'Data pembaruan wali murid tidak valid.' });
  }
  try {
    const [updated] = await db
      .update(guardians)
      .set({
        fullName: parsed.data.fullName.trim(),
        relation: parsed.data.relation,
        phone: parsed.data.phone.trim(),
        email: parsed.data.email.trim().toLowerCase(),
        address: parsed.data.address.trim(),
      })
      .where(and(eq(guardians.id, guardianId), eq(guardians.tenantId, tenantId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Data wali murid tidak ditemukan.' });

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'GUARDIAN_UPDATED',
      entityType: 'guardian',
      entityId: String(updated.id),
      metadata: { fullName: updated.fullName, email: updated.email },
    });

    res.json({ guardian: updated });
  } catch (err) {
    console.error('Update guardian failed:', err);
    res.status(500).json({ error: 'Gagal memperbarui data wali murid.' });
  }
});

const verifyGuardianLinkSchema = z.object({
  verified: z.boolean(),
  relationship: z.enum(['Ayah', 'Ibu', 'Wali']).optional(),
});

backofficeRouter.patch('/student-guardians/:id/verify', requireMembership('students:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const linkId = Number(req.params.id);
  const parsed = verifyGuardianLinkSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(linkId) || linkId <= 0) {
    return res.status(400).json({ error: 'Parameter verifikasi relasi wali-anak tidak valid.' });
  }
  try {
    const [existing] = await db
      .select()
      .from(studentGuardians)
      .where(and(eq(studentGuardians.id, linkId), eq(studentGuardians.tenantId, tenantId)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Relasi wali-anak tidak ditemukan.' });

    const [updated] = await db
      .update(studentGuardians)
      .set({
        relationship: parsed.data.relationship ?? existing.relationship,
        verifiedAt: parsed.data.verified ? new Date() : null,
        verifiedByUserId: parsed.data.verified ? req.dbUser!.id : null,
      })
      .where(and(eq(studentGuardians.id, linkId), eq(studentGuardians.tenantId, tenantId)))
      .returning();

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: parsed.data.verified ? 'GUARDIAN_LINK_VERIFIED' : 'GUARDIAN_LINK_REVOKED',
      entityType: 'student_guardian',
      entityId: String(updated.id),
      metadata: { studentId: updated.studentId, guardianId: updated.guardianId, verified: parsed.data.verified },
    });

    res.json({ link: updated });
  } catch (err) {
    console.error('Verify guardian link failed:', err);
    res.status(500).json({ error: 'Gagal memperbarui status verifikasi relasi wali-anak.' });
  }
});

// ==================== M05: EMPLOYEES & TEACHER ASSIGNMENTS ====================
backofficeRouter.get('/employees', requireMembership('employees:read'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  try {
    const [empRows, assignRows, classRows, subjRows] = await Promise.all([
      db.select().from(employees).where(eq(employees.tenantId, tenantId)).orderBy(employees.fullName),
      db.select().from(teacherAssignments).where(eq(teacherAssignments.tenantId, tenantId)),
      db.select().from(schoolClasses).where(eq(schoolClasses.tenantId, tenantId)),
      db.select().from(subjects).where(eq(subjects.tenantId, tenantId)),
    ]);

    const clsMap = new Map(classRows.map((c) => [c.id, c.name]));
    const subMap = new Map(subjRows.map((s) => [s.id, s.name]));

    const enrichedEmployees = empRows.map((emp) => ({
      ...emp,
      assignments: assignRows
        .filter((a) => a.employeeId === emp.id)
        .map((a) => ({
          ...a,
          className: clsMap.get(a.classId) ?? '-',
          subjectName: subMap.get(a.subjectId) ?? '-',
        })),
    }));

    const { page, limit } = parsePagination(req.query as Record<string, unknown>, 'page', 50, 200);
    const paged = paginateList(enrichedEmployees, page, limit);

    res.json({
      employees: paged.items,
      pagination: paged.pagination,
      classes: classRows,
      subjects: subjRows,
    });
  } catch (err) {
    console.error('Fetch employees failed:', err);
    res.status(500).json({ error: 'Gagal memuat data guru dan pegawai.' });
  }
});

const createEmployeeSchema = z.object({
  nip: z.string().min(3).max(30),
  fullName: z.string().min(3).max(120),
  position: z.enum(['Guru', 'Kepala Sekolah', 'TU', 'Bendahara', 'Petugas Distribusi', 'Caraka']),
  employmentStatus: z.enum(['Tetap', 'Kontrak', 'Honorer']),
  phone: z.string().min(6).max(30),
  email: z.string().email(),
  joinDate: z.string().min(8).max(20),
});

backofficeRouter.post('/employees', requireMembership('employees:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = createEmployeeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Data pegawai tidak lengkap.' });
  }
  try {
    const [emp] = await db.insert(employees).values({ tenantId, ...parsed.data }).returning();
    res.status(201).json({ employee: emp });
  } catch (err) {
    console.error('Create employee failed:', err);
    res.status(500).json({ error: 'Gagal menambahkan pegawai.' });
  }
});

const createAssignmentSchema = z.object({
  employeeId: z.number().int().positive(),
  classId: z.number().int().positive(),
  subjectId: z.number().int().positive(),
  isHomeroom: z.boolean().default(false),
  scheduleLabel: z.string().min(3).max(80),
});

backofficeRouter.post('/assignments', requireMembership('employees:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = createAssignmentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Data penugasan guru tidak valid.' });
  }
  try {
    const [cls] = await db
      .select()
      .from(schoolClasses)
      .where(and(eq(schoolClasses.id, parsed.data.classId), eq(schoolClasses.tenantId, tenantId)))
      .limit(1);
    if (!cls) return res.status(404).json({ error: 'Kelas tidak ditemukan.' });

    const [created] = await db
      .insert(teacherAssignments)
      .values({
        tenantId,
        employeeId: parsed.data.employeeId,
        academicYearId: cls.academicYearId,
        classId: parsed.data.classId,
        subjectId: parsed.data.subjectId,
        isHomeroom: parsed.data.isHomeroom,
        scheduleLabel: parsed.data.scheduleLabel,
      })
      .returning();

    res.status(201).json({ assignment: created });
  } catch (err) {
    console.error('Create assignment failed:', err);
    res.status(500).json({ error: 'Gagal menyimpan penugasan guru.' });
  }
});

// ==================== M06: BOOKS & UNIFORMS DISTRIBUTION ====================
backofficeRouter.get('/distribution', requireMembership('distribution:read'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  try {
    const [itemRows, moveRows, distRows, studentRows, enrRows, classRows] = await Promise.all([
      db.select().from(items).where(eq(items.tenantId, tenantId)).orderBy(items.category, items.name),
      db.select().from(stockMovements).where(eq(stockMovements.tenantId, tenantId)).orderBy(desc(stockMovements.createdAt)).limit(30),
      db.select().from(distributions).where(eq(distributions.tenantId, tenantId)).orderBy(desc(distributions.updatedAt)),
      db.select().from(students).where(and(eq(students.tenantId, tenantId), eq(students.status, 'active'))),
      db.select().from(enrollments).where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.status, 'active'))),
      db.select().from(schoolClasses).where(eq(schoolClasses.tenantId, tenantId)),
    ]);

    const itemMap = new Map(itemRows.map((i) => [i.id, i]));
    const stMap = new Map(studentRows.map((s) => [s.id, s]));
    const clsMap = new Map(classRows.map((c) => [c.id, c.name]));
    const enrMap = new Map(enrRows.map((e) => [e.studentId, clsMap.get(e.classId) ?? '-']));

    const enrichedDist = distRows.map((d) => ({
      ...d,
      remainingQty: Math.max(0, d.allocatedQty - d.takenQty),
      item: itemMap.get(d.itemId) ?? null,
      student: stMap.get(d.studentId) ?? null,
      className: enrMap.get(d.studentId) ?? '-',
    }));

    const classRecap = classRows.map((cls) => {
      const clsStudentIds = new Set(enrRows.filter((e) => e.classId === cls.id).map((e) => e.studentId));
      const clsDists = distRows.filter((d) => clsStudentIds.has(d.studentId));
      return {
        classId: cls.id,
        className: cls.name,
        totalAllocations: clsDists.length,
        completed: clsDists.filter((d) => d.status === 'completed').length,
        partial: clsDists.filter((d) => d.status === 'partial').length,
        unclaimed: clsDists.filter((d) => d.status === 'unclaimed').length,
      };
    });

    const { page, limit } = parsePagination(req.query as Record<string, unknown>, 'page', 50, 200);
    const pagedDist = paginateList(enrichedDist, page, limit);

    res.json({
      items: itemRows,
      stockMovements: moveRows.map((m) => ({
        ...m,
        itemName: itemMap.get(m.itemId)?.name ?? '-',
      })),
      distributions: pagedDist.items,
      pagination: pagedDist.pagination,
      students: studentRows.map((s) => ({ ...s, className: enrMap.get(s.id) ?? '-' })),
      classRecap,
    });
  } catch (err) {
    console.error('Fetch distribution failed:', err);
    res.status(500).json({ error: 'Gagal memuat data distribusi buku dan seragam.' });
  }
});

const createItemSchema = z.object({
  code: z.string().min(2).max(24),
  name: z.string().min(3).max(120),
  category: z.enum(['buku', 'seragam']),
  sizeVariant: z.string().min(1).max(40),
  unitPrice: z.number().int().min(0),
  initialStock: z.number().int().min(0),
});

backofficeRouter.post('/items', requireMembership('distribution:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = createItemSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Data barang tidak valid.' });
  }
  const d = parsed.data;
  try {
    const [created] = await db
      .insert(items)
      .values({
        tenantId,
        code: d.code,
        name: d.name,
        category: d.category,
        sizeVariant: d.sizeVariant,
        unitPrice: d.unitPrice,
        stockQty: d.initialStock,
      })
      .returning();

    if (d.initialStock > 0) {
      await db.insert(stockMovements).values({
        tenantId,
        itemId: created.id,
        movementType: 'in',
        quantity: d.initialStock,
        note: 'Stok awal barang baru',
        recordedByUserId: req.dbUser!.id,
      });
    }

    res.status(201).json({ item: created });
  } catch (err) {
    console.error('Create item failed:', err);
    res.status(500).json({ error: 'Gagal menambahkan master barang.' });
  }
});

const updateItemSchema = z.object({
  code: z.string().min(2).max(24),
  name: z.string().min(3).max(120),
  category: z.enum(['buku', 'seragam']),
  sizeVariant: z.string().min(1).max(40),
  unitPrice: z.number().int().min(0),
});

backofficeRouter.patch('/items/:id', requireMembership('distribution:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const itemId = Number(req.params.id);
  const parsed = updateItemSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(itemId) || itemId <= 0) {
    return res.status(400).json({ error: 'Data pembaruan barang inventori tidak valid.' });
  }
  try {
    const [updated] = await db
      .update(items)
      .set({
        code: parsed.data.code.trim(),
        name: parsed.data.name.trim(),
        category: parsed.data.category,
        sizeVariant: parsed.data.sizeVariant.trim(),
        unitPrice: parsed.data.unitPrice,
      })
      .where(and(eq(items.id, itemId), eq(items.tenantId, tenantId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Barang tidak ditemukan.' });

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'ITEM_UPDATED',
      entityType: 'item',
      entityId: String(updated.id),
      metadata: { code: updated.code, name: updated.name, unitPrice: updated.unitPrice },
    });

    res.json({ item: updated });
  } catch (err) {
    console.error('Update item failed:', err);
    res.status(500).json({ error: 'Gagal memperbarui data barang.' });
  }
});

const stockAdjustSchema = z.object({
  movementType: z.enum(['in', 'out']),
  quantity: z.number().int().positive(),
  note: z.string().min(3).max(200),
});

backofficeRouter.post('/items/:id/stock', requireMembership('distribution:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const itemId = Number(req.params.id);
  const parsed = stockAdjustSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(itemId) || itemId <= 0) {
    return res.status(400).json({ error: 'Data mutasi stok tidak valid.' });
  }

  try {
    const nextQty = await db.transaction(async (tx) => {
      const [item] = await tx
        .select()
        .from(items)
        .where(and(eq(items.id, itemId), eq(items.tenantId, tenantId)))
        .for('update')
        .limit(1);
      if (!item) throw new HttpError(404, 'Barang tidak ditemukan.');

      const computedQty =
        parsed.data.movementType === 'in'
          ? item.stockQty + parsed.data.quantity
          : item.stockQty - parsed.data.quantity;

      if (computedQty < 0) {
        throw new HttpError(
          400,
          `Stok tidak mencukupi. Stok tersedia saat ini: ${item.stockQty}, permintaan keluar: ${parsed.data.quantity}.`
        );
      }

      await tx
        .update(items)
        .set({ stockQty: computedQty })
        .where(and(eq(items.id, itemId), eq(items.tenantId, tenantId)));

      await tx.insert(stockMovements).values({
        tenantId,
        itemId,
        movementType: parsed.data.movementType,
        quantity: parsed.data.quantity,
        note: parsed.data.note.trim(),
        recordedByUserId: req.dbUser!.id,
      });

      return computedQty;
    });

    res.json({ ok: true, stockQty: nextQty });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Stock adjustment failed:', err);
    res.status(500).json({ error: 'Gagal memperbarui stok barang.' });
  }
});

const allocateDistSchema = z.object({
  studentId: z.number().int().positive(),
  itemId: z.number().int().positive(),
  allocatedQty: z.number().int().positive().max(20),
});

backofficeRouter.post('/distributions/allocate', requireMembership('distribution:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = allocateDistSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Data alokasi distribusi tidak valid.' });
  }
  try {
    const [ay] = await db
      .select()
      .from(academicYears)
      .where(and(eq(academicYears.tenantId, tenantId), eq(academicYears.isActive, true)))
      .limit(1);
    if (!ay) return res.status(400).json({ error: 'Tahun ajaran aktif tidak ditemukan.' });

    const [st] = await db
      .select()
      .from(students)
      .where(and(eq(students.id, parsed.data.studentId), eq(students.tenantId, tenantId)))
      .limit(1);
    if (!st) return res.status(404).json({ error: 'Siswa tidak ditemukan di sekolah ini.' });

    const [it] = await db
      .select()
      .from(items)
      .where(and(eq(items.id, parsed.data.itemId), eq(items.tenantId, tenantId)))
      .limit(1);
    if (!it) return res.status(404).json({ error: 'Barang tidak ditemukan di sekolah ini.' });

    const [created] = await db
      .insert(distributions)
      .values({
        tenantId,
        studentId: st.id,
        academicYearId: ay.id,
        itemId: it.id,
        allocatedQty: parsed.data.allocatedQty,
        takenQty: 0,
        status: 'unclaimed',
      })
      .returning();

    res.status(201).json({ distribution: created });
  } catch (err) {
    console.error('Allocate distribution failed:', err);
    res.status(500).json({ error: 'Gagal mengalokasikan barang ke siswa.' });
  }
});

const handoverSchema = z.object({
  quantity: z.number().int().positive(),
  officerName: z.string().min(2).max(100),
  receiptNote: z.string().min(3).max(240),
});

backofficeRouter.post('/distributions/:id/handover', requireMembership('distribution:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const distId = Number(req.params.id);
  const parsed = handoverSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(distId) || distId <= 0) {
    return res.status(400).json({ error: 'Data serah terima tidak valid.' });
  }

  try {
    const result = await db.transaction(async (tx) => {
      // Lock distribution row first to serialize concurrent handovers on the same allocation
      const [dist] = await tx
        .select()
        .from(distributions)
        .where(and(eq(distributions.id, distId), eq(distributions.tenantId, tenantId)))
        .for('update')
        .limit(1);
      if (!dist) throw new HttpError(404, 'Alokasi distribusi tidak ditemukan.');

      const remainingAllocation = dist.allocatedQty - dist.takenQty;
      if (parsed.data.quantity > remainingAllocation) {
        throw new HttpError(
          400,
          `Jumlah serah terima (${parsed.data.quantity}) melebihi sisa alokasi siswa (${remainingAllocation}).`
        );
      }

      // Lock inventory item row and atomically guard against negative stock
      const [item] = await tx
        .select()
        .from(items)
        .where(and(eq(items.id, dist.itemId), eq(items.tenantId, tenantId)))
        .for('update')
        .limit(1);
      if (!item) throw new HttpError(404, 'Barang tidak ditemukan.');

      if (parsed.data.quantity > item.stockQty) {
        throw new HttpError(
          400,
          `Stok "${item.name}" tidak mencukupi. Stok tersedia: ${item.stockQty}, dibutuhkan: ${parsed.data.quantity}. Tambah stok terlebih dahulu.`
        );
      }

      const [updatedItem] = await tx
        .update(items)
        .set({ stockQty: sql`${items.stockQty} - ${parsed.data.quantity}` })
        .where(
          and(
            eq(items.id, item.id),
            eq(items.tenantId, tenantId),
            sql`${items.stockQty} >= ${parsed.data.quantity}`
          )
        )
        .returning({ id: items.id, stockQty: items.stockQty });

      if (!updatedItem) {
        throw new HttpError(409, 'Stok berubah secara bersamaan dan tidak mencukupi. Silakan muat ulang dan coba lagi.');
      }

      const nextTaken = dist.takenQty + parsed.data.quantity;
      const nextStatus = nextTaken >= dist.allocatedQty ? 'completed' : 'partial';

      await tx.insert(stockMovements).values({
        tenantId,
        itemId: item.id,
        movementType: 'out',
        quantity: parsed.data.quantity,
        note: `Serah terima distribusi #${dist.id} (${parsed.data.officerName.trim()}) — ${parsed.data.receiptNote.trim()}`,
        recordedByUserId: req.dbUser!.id,
      });

      await tx
        .update(distributions)
        .set({
          takenQty: nextTaken,
          status: nextStatus,
          lastTakenAt: new Date(),
          officerName: parsed.data.officerName.trim(),
          receiptNote: parsed.data.receiptNote.trim(),
          updatedAt: new Date(),
        })
        .where(and(eq(distributions.id, dist.id), eq(distributions.tenantId, tenantId)));

      return { distId: dist.id, itemId: item.id, nextTaken, nextStatus };
    });

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'DISTRIBUTION_HANDOVER',
      entityType: 'distribution',
      entityId: String(result.distId),
      reason: parsed.data.receiptNote.trim(),
      metadata: {
        itemId: result.itemId,
        quantity: parsed.data.quantity,
        newTakenQty: result.nextTaken,
        newStatus: result.nextStatus,
      },
    });

    res.json({ ok: true, takenQty: result.nextTaken, status: result.nextStatus });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Distribution handover failed:', err);
    res.status(500).json({ error: 'Gagal mencatat serah terima barang.' });
  }
});

// ==================== M07: BILLING & MANUAL PAYMENTS ====================
backofficeRouter.get('/billing', requireMembership('billing:read'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  try {
    const [invRows, payRows, allocRows, studentRows, enrRows, classRows, profileRow] = await Promise.all([
      db.select().from(invoices).where(eq(invoices.tenantId, tenantId)).orderBy(desc(invoices.createdAt)),
      db.select().from(payments).where(eq(payments.tenantId, tenantId)).orderBy(desc(payments.createdAt)),
      db.select().from(paymentAllocations).where(eq(paymentAllocations.tenantId, tenantId)),
      db.select().from(students).where(eq(students.tenantId, tenantId)),
      db.select().from(enrollments).where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.status, 'active'))),
      db.select().from(schoolClasses).where(eq(schoolClasses.tenantId, tenantId)),
      db.select().from(schoolProfiles).where(eq(schoolProfiles.tenantId, tenantId)).limit(1),
    ]);

    const stMap = new Map(studentRows.map((s) => [s.id, s]));
    const clsMap = new Map(classRows.map((c) => [c.id, c]));
    const enrMap = new Map(enrRows.map((e) => [e.studentId, clsMap.get(e.classId) ?? null]));
    const invMap = new Map(invRows.map((i) => [i.id, i]));

    const enrichedInvoices = invRows.map((inv) => {
      const liveStatus = computeInvoiceStatus({
        netAmount: inv.netAmount,
        paidAmount: inv.paidAmount,
        dueDate: inv.dueDate,
        currentStatus: inv.status,
      });
      const st = stMap.get(inv.studentId);
      const cls = enrMap.get(inv.studentId);
      return {
        ...inv,
        liveStatus,
        balance: Math.max(0, inv.netAmount - inv.paidAmount),
        studentName: st?.fullName ?? '-',
        studentNis: st?.nis ?? '-',
        classId: cls?.id ?? null,
        className: cls?.name ?? '-',
      };
    });

    const enrichedPayments = payRows.map(({ proofFileData, ...pay }) => {
      const st = stMap.get(pay.studentId);
      const cls = enrMap.get(pay.studentId);
      const allocs = allocRows
        .filter((a) => a.paymentId === pay.id)
        .map((a) => ({
          ...a,
          invoiceNumber: invMap.get(a.invoiceId)?.invoiceNumber ?? '-',
          invoiceTitle: invMap.get(a.invoiceId)?.title ?? '-',
        }));
      return {
        ...pay,
        hasProofFile: Boolean(proofFileData && pay.proofFileMime),
        studentName: st?.fullName ?? '-',
        studentNis: st?.nis ?? '-',
        className: cls?.name ?? '-',
        allocations: allocs,
      };
    });

    const invPageParams = parsePagination(req.query as Record<string, unknown>, 'invoicePage', 50, 200);
    const payPageParams = parsePagination(req.query as Record<string, unknown>, 'paymentPage', 50, 200);
    const pagedInvoices = paginateList(enrichedInvoices, invPageParams.page, invPageParams.limit);
    const pagedPayments = paginateList(enrichedPayments, payPageParams.page, payPageParams.limit);

    res.json({
      invoices: pagedInvoices.items,
      payments: pagedPayments.items,
      pagination: {
        invoices: pagedInvoices.pagination,
        payments: pagedPayments.pagination,
      },
      classes: classRows,
      students: studentRows.filter((s) => s.status === 'active').map((s) => ({
        ...s,
        className: enrMap.get(s.id)?.name ?? '-',
      })),
      schoolProfile: profileRow[0] ?? null,
      permissions: {
        canGenerate: hasPermission(req.membership!.role, 'billing:generate', req.membership!.customPermissions),
        canVerify: hasPermission(req.membership!.role, 'billing:verify_payment', req.membership!.customPermissions),
        canReverse: hasPermission(req.membership!.role, 'billing:reverse_payment', req.membership!.customPermissions),
      },
    });
  } catch (err) {
    console.error('Fetch billing failed:', err);
    res.status(500).json({ error: 'Gagal memuat data keuangan sekolah.' });
  }
});

// Authenticated transfer proof preview for Treasurer / School Backoffice (strictly tenant-scoped)
backofficeRouter.get('/payments/:id/proof', requireMembership('billing:read'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const paymentId = Number(req.params.id);
  if (!Number.isInteger(paymentId) || paymentId <= 0) {
    return res.status(400).json({ error: 'ID pembayaran tidak valid.' });
  }

  try {
    const [pay] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.tenantId, tenantId)))
      .limit(1);

    if (!pay) {
      return res.status(404).json({ error: 'Pembayaran tidak ditemukan pada sekolah ini.' });
    }
    if (!pay.proofFileData || !pay.proofFileMime) {
      return res.status(404).json({ error: 'File bukti transfer tidak tersedia untuk pembayaran ini.' });
    }

    const buffer = Buffer.from(pay.proofFileData, 'base64');
    const safeName = (pay.proofFileName || `bukti-${pay.receiptNumber}`).replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', pay.proofFileMime);
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(buffer);
  } catch (err) {
    console.error('Fetch backoffice payment proof failed:', err);
    res.status(500).json({ error: 'Gagal memuat file bukti transfer.' });
  }
});

const generateInvoiceSchema = z.object({
  mode: z.enum(['class', 'student']),
  classId: z.number().int().positive().optional(),
  studentId: z.number().int().positive().optional(),
  billingType: z.enum(['SPP', 'Uang Gedung', 'Kegiatan', 'Buku', 'Seragam']),
  periodMonth: z.string().regex(/^\d{4}-\d{2}$/, 'Periode harus berformat YYYY-MM (contoh: 2027-01)'),
  title: z.string().min(3).max(120),
  grossAmount: z.number().int().positive(),
  discountAmount: z.number().int().min(0).default(0),
  discountType: z.enum(['none', 'potongan', 'beasiswa', 'dispensasi']).default('none'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

backofficeRouter.post('/invoices/generate', requireMembership('billing:generate', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = generateInvoiceSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Parameter generate tagihan tidak valid.' });
  }
  const d = parsed.data;
  if (d.discountAmount > d.grossAmount) {
    return res.status(400).json({ error: 'Potongan/beasiswa tidak boleh melebihi nominal tagihan.' });
  }

  try {
    const [ay] = await db
      .select()
      .from(academicYears)
      .where(and(eq(academicYears.tenantId, tenantId), eq(academicYears.isActive, true)))
      .limit(1);
    if (!ay) return res.status(400).json({ error: 'Tahun ajaran aktif tidak ditemukan.' });

    let targetStudentIds: number[] = [];
    if (d.mode === 'student') {
      if (!d.studentId) return res.status(400).json({ error: 'Pilih siswa terlebih dahulu.' });
      const [st] = await db
        .select()
        .from(students)
        .where(and(eq(students.id, d.studentId), eq(students.tenantId, tenantId)))
        .limit(1);
      if (!st) return res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      targetStudentIds = [st.id];
    } else {
      if (!d.classId) return res.status(400).json({ error: 'Pilih kelas terlebih dahulu.' });
      const enrRows = await db
        .select()
        .from(enrollments)
        .where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.classId, d.classId), eq(enrollments.status, 'active')));
      targetStudentIds = enrRows.map((e) => e.studentId);
    }

    if (targetStudentIds.length === 0) {
      return res.status(400).json({ error: 'Tidak ada siswa aktif pada target yang dipilih.' });
    }

    // Strict PDD §06 Duplicate Prevention: one active invoice per student/period/billingType!
    const existingActive = await db
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.tenantId, tenantId),
          inArray(invoices.studentId, targetStudentIds),
          eq(invoices.periodMonth, d.periodMonth),
          eq(invoices.billingType, d.billingType),
          ne(invoices.status, 'cancelled')
        )
      );

    const existingStudentSet = new Set(existingActive.map((i) => i.studentId));
    const toCreateStudentIds = targetStudentIds.filter((id) => !existingStudentSet.has(id));

    if (toCreateStudentIds.length === 0) {
      return res.status(409).json({
        error: `Tagihan duplikat ditolak: seluruh siswa target sudah memiliki tagihan ${d.billingType} aktif pada periode ${d.periodMonth}.`,
      });
    }

    const netAmount = d.grossAmount - d.discountAmount;
    const status = computeInvoiceStatus({ netAmount, paidAmount: 0, dueDate: d.dueDate });

    const createdInvoices = await db
      .insert(invoices)
      .values(
        toCreateStudentIds.map((studentId) => ({
          tenantId,
          studentId,
          academicYearId: ay.id,
          invoiceNumber: generateUniqueCode('INV'),
          billingType: d.billingType,
          periodMonth: d.periodMonth,
          title: d.title,
          grossAmount: d.grossAmount,
          discountAmount: d.discountAmount,
          discountType: d.discountAmount > 0 ? d.discountType : 'none',
          netAmount,
          paidAmount: 0,
          dueDate: d.dueDate,
          status,
        }))
      )
      .returning();

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'INVOICES_GENERATED',
      entityType: 'invoice',
      entityId: createdInvoices.map((i) => i.id).join(','),
      metadata: {
        createdCount: createdInvoices.length,
        skippedDuplicates: existingStudentSet.size,
        billingType: d.billingType,
        periodMonth: d.periodMonth,
      },
    });

    res.status(201).json({
      createdCount: createdInvoices.length,
      skippedDuplicates: existingStudentSet.size,
      invoices: createdInvoices,
    });
  } catch (err) {
    console.error('Generate invoices failed:', err);
    res.status(500).json({ error: 'Gagal membuat tagihan sekolah.' });
  }
});

const recordPaymentSchema = z.object({
  studentId: z.number().int().positive(),
  method: z.enum(['cash', 'manual_transfer']),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  proofReference: z.string().max(120).default(''),
  payerNote: z.string().max(240).default(''),
  verifyImmediately: z.boolean().default(true),
  allocations: z
    .array(
      z.object({
        invoiceId: z.number().int().positive(),
        allocatedAmount: z.number().int().positive(),
      })
    )
    .min(1),
});

backofficeRouter.post('/payments/record', requireMembership('billing:verify_payment', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = recordPaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data pembayaran tidak valid.' });
  }
  const d = parsed.data;

  // Reject duplicate invoiceIds in allocations payload to prevent self-overcredit
  const uniqueInvIds = Array.from(new Set(d.allocations.map((a) => a.invoiceId)));
  if (uniqueInvIds.length !== d.allocations.length) {
    return res.status(400).json({ error: 'Alokasi tidak boleh mencantumkan tagihan yang sama lebih dari satu kali.' });
  }

  try {
    const [profile] = await db.select().from(schoolProfiles).where(eq(schoolProfiles.tenantId, tenantId)).limit(1);
    const prefix = profile?.receiptPrefix || 'KWT';
    const receiptNumber = generateUniqueCode(prefix);

    const { createdPayment, totalAmount } = await db.transaction(async (tx) => {
      // Lock target invoice rows in deterministic order to avoid deadlocks and race conditions
      const sortedInvIds = [...uniqueInvIds].sort((a, b) => a - b);
      const targetInvoices = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.tenantId, tenantId), eq(invoices.studentId, d.studentId), inArray(invoices.id, sortedInvIds)))
        .for('update');

      if (targetInvoices.length !== sortedInvIds.length) {
        throw new HttpError(400, 'Salah satu tagihan tujuan tidak ditemukan atau bukan milik siswa tersebut.');
      }

      for (const alloc of d.allocations) {
        const inv = targetInvoices.find((i) => i.id === alloc.invoiceId)!;
        if (inv.status === 'cancelled') {
          throw new HttpError(400, `Tagihan ${inv.invoiceNumber} sudah dibatalkan.`);
        }
        const remaining = Math.max(0, inv.netAmount - inv.paidAmount);
        if (alloc.allocatedAmount > remaining) {
          throw new HttpError(
            400,
            `Alokasi Rp${alloc.allocatedAmount.toLocaleString('id-ID')} melebihi sisa tagihan ${inv.invoiceNumber} (Rp${remaining.toLocaleString('id-ID')}).`
          );
        }
      }

      const computedTotal = d.allocations.reduce((acc, a) => acc + a.allocatedAmount, 0);
      const status = d.verifyImmediately ? 'verified' : 'pending_verification';

      const [paymentRow] = await tx
        .insert(payments)
        .values({
          tenantId,
          studentId: d.studentId,
          receiptNumber,
          method: d.method,
          amount: computedTotal,
          paymentDate: d.paymentDate,
          proofReference: d.proofReference || (d.method === 'cash' ? 'TUNAI-BENDAHARA' : 'TRANSFER-MANUAL'),
          payerNote: d.payerNote,
          status,
          recordedByUserId: req.dbUser!.id,
          verifiedByUserId: d.verifyImmediately ? req.dbUser!.id : null,
          verifiedAt: d.verifyImmediately ? new Date() : null,
        })
        .returning();

      await tx.insert(paymentAllocations).values(
        d.allocations.map((a) => ({
          tenantId,
          paymentId: paymentRow.id,
          invoiceId: a.invoiceId,
          allocatedAmount: a.allocatedAmount,
        }))
      );

      // Only verified payments reduce invoice balance!
      if (d.verifyImmediately) {
        for (const alloc of d.allocations) {
          const inv = targetInvoices.find((i) => i.id === alloc.invoiceId)!;
          const nextPaid = inv.paidAmount + alloc.allocatedAmount;
          const nextStatus = computeInvoiceStatus({
            netAmount: inv.netAmount,
            paidAmount: nextPaid,
            dueDate: inv.dueDate,
          });
          await tx
            .update(invoices)
            .set({ paidAmount: nextPaid, status: nextStatus, updatedAt: new Date() })
            .where(and(eq(invoices.id, inv.id), eq(invoices.tenantId, tenantId)));
        }
      }

      return { createdPayment: paymentRow, totalAmount: computedTotal };
    });

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: d.verifyImmediately ? 'PAYMENT_RECORDED_VERIFIED' : 'PAYMENT_RECORDED_PENDING',
      entityType: 'payment',
      entityId: String(createdPayment.id),
      metadata: { receiptNumber, method: d.method, totalAmount, allocations: d.allocations },
    });

    const { proofFileData: _omit, ...safePayment } = createdPayment;
    res.status(201).json({ payment: { ...safePayment, hasProofFile: false } });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Record payment failed:', err);
    res.status(500).json({ error: 'Gagal mencatat pembayaran manual.' });
  }
});

backofficeRouter.post('/payments/:id/verify', requireMembership('billing:verify_payment', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const paymentId = Number(req.params.id);
  if (!Number.isInteger(paymentId) || paymentId <= 0) {
    return res.status(400).json({ error: 'ID pembayaran tidak valid.' });
  }

  try {
    const verifiedPay = await db.transaction(async (tx) => {
      // Lock payment row atomically so concurrent verify requests cannot double-credit
      const [pay] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.id, paymentId), eq(payments.tenantId, tenantId)))
        .for('update')
        .limit(1);
      if (!pay) throw new HttpError(404, 'Pembayaran tidak ditemukan.');
      if (pay.status !== 'pending_verification') {
        throw new HttpError(409, `Pembayaran berstatus "${pay.status}", tidak dapat diverifikasi ulang.`);
      }

      const allocs = await tx
        .select()
        .from(paymentAllocations)
        .where(and(eq(paymentAllocations.tenantId, tenantId), eq(paymentAllocations.paymentId, pay.id)));

      // Lock all affected invoices before crediting
      const allocInvIds = Array.from(new Set(allocs.map((a) => a.invoiceId))).sort((a, b) => a - b);
      const lockedInvoices = allocInvIds.length
        ? await tx
            .select()
            .from(invoices)
            .where(and(eq(invoices.tenantId, tenantId), inArray(invoices.id, allocInvIds)))
            .for('update')
        : [];
      const invMap = new Map(lockedInvoices.map((i) => [i.id, i]));

      for (const alloc of allocs) {
        const inv = invMap.get(alloc.invoiceId);
        if (!inv) {
          throw new HttpError(404, 'Tagihan tujuan alokasi tidak ditemukan.');
        }
        if (inv.status === 'cancelled') {
          throw new HttpError(400, `Verifikasi gagal: tagihan ${inv.invoiceNumber} telah dibatalkan.`);
        }
        const remaining = Math.max(0, inv.netAmount - inv.paidAmount);
        if (alloc.allocatedAmount > remaining) {
          throw new HttpError(
            400,
            `Verifikasi gagal: alokasi ke ${inv.invoiceNumber} melebihi sisa saldo (Rp${remaining.toLocaleString('id-ID')}).`
          );
        }
        const nextPaid = inv.paidAmount + alloc.allocatedAmount;
        const nextStatus = computeInvoiceStatus({
          netAmount: inv.netAmount,
          paidAmount: nextPaid,
          dueDate: inv.dueDate,
        });
        await tx
          .update(invoices)
          .set({ paidAmount: nextPaid, status: nextStatus, updatedAt: new Date() })
          .where(and(eq(invoices.id, inv.id), eq(invoices.tenantId, tenantId)));
        inv.paidAmount = nextPaid;
        inv.status = nextStatus;
      }

      const [updatedPay] = await tx
        .update(payments)
        .set({ status: 'verified', verifiedByUserId: req.dbUser!.id, verifiedAt: new Date() })
        .where(
          and(
            eq(payments.id, pay.id),
            eq(payments.tenantId, tenantId),
            eq(payments.status, 'pending_verification')
          )
        )
        .returning({ id: payments.id, receiptNumber: payments.receiptNumber, amount: payments.amount, studentId: payments.studentId });

      if (!updatedPay) {
        throw new HttpError(409, 'Pembayaran sudah diproses oleh petugas lain.');
      }

      // Notify linked verified guardians privately inside transaction
      const links = await tx
        .select()
        .from(studentGuardians)
        .where(and(eq(studentGuardians.tenantId, tenantId), eq(studentGuardians.studentId, pay.studentId)));
      for (const link of links) {
        if (!link.verifiedAt) continue;
        await tx.insert(notifications).values({
          tenantId,
          targetType: 'guardian',
          targetGuardianId: link.guardianId,
          category: 'payment_status',
          title: `Pembayaran Diverifikasi — ${pay.receiptNumber}`,
          message: `Pembayaran sebesar Rp${pay.amount.toLocaleString('id-ID')} telah diverifikasi oleh bendahara. Kuitansi digital kini tersedia.`,
          createdByUserId: req.dbUser!.id,
        });
      }

      return updatedPay;
    });

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'PAYMENT_VERIFIED',
      entityType: 'payment',
      entityId: String(verifiedPay.id),
      metadata: { receiptNumber: verifiedPay.receiptNumber, amount: verifiedPay.amount },
    });

    res.json({ ok: true });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Verify payment failed:', err);
    res.status(500).json({ error: 'Gagal memverifikasi pembayaran.' });
  }
});

const reasonSchema = z.object({
  reason: z.string().min(5, 'Alasan wajib diisi minimal 5 karakter').max(300),
});

backofficeRouter.post('/payments/:id/reject', requireMembership('billing:verify_payment', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const paymentId = Number(req.params.id);
  const parsed = reasonSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(paymentId) || paymentId <= 0) {
    return res.status(400).json({ error: parsed.success ? 'ID tidak valid.' : parsed.error.issues[0]?.message });
  }

  try {
    const rejectedPay = await db.transaction(async (tx) => {
      const [pay] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.id, paymentId), eq(payments.tenantId, tenantId)))
        .for('update')
        .limit(1);
      if (!pay) throw new HttpError(404, 'Pembayaran tidak ditemukan.');
      if (pay.status !== 'pending_verification') {
        throw new HttpError(409, 'Hanya bukti berstatus Pending Verification yang dapat ditolak.');
      }

      const [updatedPay] = await tx
        .update(payments)
        .set({ status: 'rejected', rejectionReason: parsed.data.reason.trim() })
        .where(
          and(
            eq(payments.id, pay.id),
            eq(payments.tenantId, tenantId),
            eq(payments.status, 'pending_verification')
          )
        )
        .returning({ id: payments.id, receiptNumber: payments.receiptNumber, amount: payments.amount, studentId: payments.studentId });

      if (!updatedPay) {
        throw new HttpError(409, 'Status pembayaran sudah berubah. Muat ulang halaman.');
      }

      const links = await tx
        .select()
        .from(studentGuardians)
        .where(and(eq(studentGuardians.tenantId, tenantId), eq(studentGuardians.studentId, pay.studentId)));
      for (const link of links) {
        if (!link.verifiedAt) continue;
        await tx.insert(notifications).values({
          tenantId,
          targetType: 'guardian',
          targetGuardianId: link.guardianId,
          category: 'payment_status',
          title: `Bukti Transfer Ditolak — ${pay.receiptNumber}`,
          message: `Alasan bendahara: ${parsed.data.reason.trim()}. Silakan ajukan ulang bukti transfer yang valid di Portal Wali.`,
          createdByUserId: req.dbUser!.id,
        });
      }

      return updatedPay;
    });

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'PAYMENT_REJECTED',
      entityType: 'payment',
      entityId: String(rejectedPay.id),
      reason: parsed.data.reason.trim(),
      metadata: { receiptNumber: rejectedPay.receiptNumber, amount: rejectedPay.amount },
    });

    res.json({ ok: true });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Reject payment failed:', err);
    res.status(500).json({ error: 'Gagal menolak bukti pembayaran.' });
  }
});

backofficeRouter.post('/payments/:id/reverse', requireMembership('billing:reverse_payment', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const paymentId = Number(req.params.id);
  const parsed = reasonSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(paymentId) || paymentId <= 0) {
    return res.status(400).json({ error: parsed.success ? 'ID tidak valid.' : parsed.error.issues[0]?.message });
  }

  try {
    const reversedPay = await db.transaction(async (tx) => {
      const [pay] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.id, paymentId), eq(payments.tenantId, tenantId)))
        .for('update')
        .limit(1);
      if (!pay) throw new HttpError(404, 'Pembayaran tidak ditemukan.');
      if (pay.status !== 'verified') {
        throw new HttpError(409, 'Hanya pembayaran terverifikasi yang dapat dikoreksi melalui reversal.');
      }

      const allocs = await tx
        .select()
        .from(paymentAllocations)
        .where(and(eq(paymentAllocations.tenantId, tenantId), eq(paymentAllocations.paymentId, pay.id)));

      const allocInvIds = Array.from(new Set(allocs.map((a) => a.invoiceId))).sort((a, b) => a - b);
      const lockedInvoices = allocInvIds.length
        ? await tx
            .select()
            .from(invoices)
            .where(and(eq(invoices.tenantId, tenantId), inArray(invoices.id, allocInvIds)))
            .for('update')
        : [];
      const invMap = new Map(lockedInvoices.map((i) => [i.id, i]));

      for (const alloc of allocs) {
        const inv = invMap.get(alloc.invoiceId);
        if (!inv) continue;
        const restoredPaid = Math.max(0, inv.paidAmount - alloc.allocatedAmount);
        const nextStatus = computeInvoiceStatus({
          netAmount: inv.netAmount,
          paidAmount: restoredPaid,
          dueDate: inv.dueDate,
          currentStatus: inv.status,
        });
        await tx
          .update(invoices)
          .set({ paidAmount: restoredPaid, status: nextStatus, updatedAt: new Date() })
          .where(and(eq(invoices.id, inv.id), eq(invoices.tenantId, tenantId)));
        inv.paidAmount = restoredPaid;
        inv.status = nextStatus;
      }

      const [updatedPay] = await tx
        .update(payments)
        .set({
          status: 'reversed',
          reversalReason: parsed.data.reason.trim(),
          reversedAt: new Date(),
          reversedByUserId: req.dbUser!.id,
        })
        .where(
          and(
            eq(payments.id, pay.id),
            eq(payments.tenantId, tenantId),
            eq(payments.status, 'verified')
          )
        )
        .returning({ id: payments.id, receiptNumber: payments.receiptNumber, amount: payments.amount });

      if (!updatedPay) {
        throw new HttpError(409, 'Pembayaran sudah di-reversal sebelumnya.');
      }

      return updatedPay;
    });

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'PAYMENT_REVERSED',
      entityType: 'payment',
      entityId: String(reversedPay.id),
      reason: parsed.data.reason.trim(),
      metadata: { receiptNumber: reversedPay.receiptNumber, amount: reversedPay.amount },
    });

    res.json({ ok: true });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Reverse payment failed:', err);
    res.status(500).json({ error: 'Gagal memproses reversal pembayaran.' });
  }
});

backofficeRouter.post('/invoices/:id/cancel', requireMembership('billing:generate', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const invoiceId = Number(req.params.id);
  const parsed = reasonSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(invoiceId)) {
    return res.status(400).json({ error: parsed.success ? 'ID tidak valid.' : parsed.error.issues[0]?.message });
  }
  try {
    const [inv] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, tenantId)))
      .limit(1);
    if (!inv) return res.status(404).json({ error: 'Tagihan tidak ditemukan.' });
    if (inv.paidAmount > 0) {
      return res.status(400).json({ error: 'Tagihan yang sudah memiliki pembayaran terverifikasi harus di-reversal terlebih dahulu sebelum dibatalkan.' });
    }

    await db
      .update(invoices)
      .set({ status: 'cancelled', cancelReason: parsed.data.reason.trim(), updatedAt: new Date() })
      .where(eq(invoices.id, inv.id));

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'INVOICE_CANCELLED',
      entityType: 'invoice',
      entityId: String(inv.id),
      reason: parsed.data.reason.trim(),
      metadata: { invoiceNumber: inv.invoiceNumber },
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Cancel invoice failed:', err);
    res.status(500).json({ error: 'Gagal membatalkan tagihan.' });
  }
});

// ==================== M08: COMMUNICATIONS & REMINDERS ====================
backofficeRouter.get('/communications', requireMembership('communications:read'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  try {
    const [notifRows, classRows, guardianRows] = await Promise.all([
      db.select().from(notifications).where(eq(notifications.tenantId, tenantId)).orderBy(desc(notifications.createdAt)).limit(60),
      db.select().from(schoolClasses).where(eq(schoolClasses.tenantId, tenantId)),
      db.select().from(guardians).where(eq(guardians.tenantId, tenantId)),
    ]);

    const clsMap = new Map(classRows.map((c) => [c.id, c.name]));
    const grdMap = new Map(guardianRows.map((g) => [g.id, g.fullName]));

    res.json({
      notifications: notifRows.map((n) => ({
        ...n,
        targetLabel:
          n.targetType === 'school'
            ? 'Seluruh Sekolah'
            : n.targetType === 'class'
              ? `Kelas ${clsMap.get(n.targetClassId ?? -1) ?? '-'}`
              : `Pribadi: ${grdMap.get(n.targetGuardianId ?? -1) ?? 'Wali Murid'}`,
      })),
      classes: classRows,
      canSend: hasPermission(req.membership!.role, 'communications:send', req.membership!.customPermissions),
    });
  } catch (err) {
    console.error('Fetch communications failed:', err);
    res.status(500).json({ error: 'Gagal memuat riwayat komunikasi.' });
  }
});

const announcementSchema = z.object({
  targetType: z.enum(['school', 'class']),
  targetClassId: z.number().int().positive().nullable().optional(),
  title: z.string().min(4).max(140),
  message: z.string().min(8).max(1000),
});

backofficeRouter.post('/announcements', requireMembership('communications:send', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = announcementSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Judul dan isi pengumuman wajib diisi.' });
  }
  try {
    const [created] = await db
      .insert(notifications)
      .values({
        tenantId,
        targetType: parsed.data.targetType,
        targetClassId: parsed.data.targetType === 'class' ? parsed.data.targetClassId ?? null : null,
        channel: 'in_app',
        category: 'announcement',
        title: parsed.data.title,
        message: parsed.data.message,
        createdByUserId: req.dbUser!.id,
      })
      .returning();

    res.status(201).json({ notification: created });
  } catch (err) {
    console.error('Create announcement failed:', err);
    res.status(500).json({ error: 'Gagal mengirim pengumuman.' });
  }
});

const sppReminderSchema = z.object({
  scheduleType: z.enum(['before_due', 'after_due']),
  invoiceIds: z.array(z.number().int().positive()).optional(),
});

backofficeRouter.post('/reminders/spp', requireMembership('communications:send', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = sppReminderSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Parameter jadwal reminder tidak valid.' });
  }

  try {
    const allInvs = parsed.data.invoiceIds && parsed.data.invoiceIds.length > 0
      ? await db
          .select()
          .from(invoices)
          .where(and(eq(invoices.tenantId, tenantId), inArray(invoices.id, parsed.data.invoiceIds)))
      : await db.select().from(invoices).where(eq(invoices.tenantId, tenantId));

    const [stRows, linkRows, existingNotifs] = await Promise.all([
      db.select().from(students).where(eq(students.tenantId, tenantId)),
      db.select().from(studentGuardians).where(eq(studentGuardians.tenantId, tenantId)),
      db
        .select({ dedupeKey: notifications.dedupeKey })
        .from(notifications)
        .where(and(eq(notifications.tenantId, tenantId), eq(notifications.category, 'spp_reminder'))),
    ]);

    const stMap = new Map(stRows.map((s) => [s.id, s]));
    const existingKeys = new Set(existingNotifs.map((n) => n.dedupeKey).filter(Boolean));

    let sentCount = 0;
    let skippedPaidOrCancelled = 0;
    let skippedDuplicate = 0;
    let skippedUnverifiedGuardian = 0;

    for (const inv of allInvs) {
      const liveStatus = computeInvoiceStatus({
        netAmount: inv.netAmount,
        paidAmount: inv.paidAmount,
        dueDate: inv.dueDate,
        currentStatus: inv.status,
      });
      const balance = Math.max(0, inv.netAmount - inv.paidAmount);

      // Strict PDD §06 Reminder Rule 1: Stop if paid or cancelled or zero balance!
      if (liveStatus === 'paid' || liveStatus === 'cancelled' || balance === 0) {
        skippedPaidOrCancelled += 1;
        continue;
      }

      // Filter by scheduleType if bulk run without explicit invoiceIds
      if (!parsed.data.invoiceIds?.length) {
        if (parsed.data.scheduleType === 'after_due' && liveStatus !== 'overdue') continue;
        if (parsed.data.scheduleType === 'before_due' && liveStatus === 'overdue') continue;
      }

      // Strict PDD §06 Reminder Rule 2: Prevent duplicate reminders!
      const dedupeKey = `spp:${inv.id}:${parsed.data.scheduleType}`;
      if (existingKeys.has(dedupeKey)) {
        skippedDuplicate += 1;
        continue;
      }

      // Strict PDD §06 Reminder Rule 3: Send privately to verified linked guardian ONLY!
      const verifiedLinks = linkRows.filter((l) => l.studentId === inv.studentId && l.verifiedAt !== null);
      if (verifiedLinks.length === 0) {
        skippedUnverifiedGuardian += 1;
        continue;
      }

      const st = stMap.get(inv.studentId);
      const label = parsed.data.scheduleType === 'after_due' ? 'Pengingat Tunggakan' : 'Pengingat Jatuh Tempo';

      for (const link of verifiedLinks) {
        await db.insert(notifications).values({
          tenantId,
          targetType: 'guardian',
          targetGuardianId: link.guardianId,
          channel: 'in_app',
          category: 'spp_reminder',
          title: `${label} ${inv.title} — ${st?.fullName ?? 'Siswa'}`,
          message: `Tagihan ${inv.invoiceNumber} atas nama ${st?.fullName ?? 'Siswa'} memiliki sisa saldo Rp${balance.toLocaleString('id-ID')} (jatuh tempo ${inv.dueDate}). Dikirim pribadi via In-App Portal Wali.`,
          dedupeKey,
          createdByUserId: req.dbUser!.id,
        });
      }
      existingKeys.add(dedupeKey);
      sentCount += 1;
    }

    res.json({
      sentCount,
      skippedPaidOrCancelled,
      skippedDuplicate,
      skippedUnverifiedGuardian,
    });
  } catch (err) {
    console.error('Send SPP reminders failed:', err);
    res.status(500).json({ error: 'Gagal menjalankan jadwal reminder SPP.' });
  }
});

// ==================== AUDIT LOG & SUPPORT ====================
backofficeRouter.get('/audit-logs', requireMembership('audit:read'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  try {
    const logs = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.tenantId, tenantId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(80);
    res.json({ auditLogs: logs });
  } catch (err) {
    console.error('Fetch audit logs failed:', err);
    res.status(500).json({ error: 'Gagal memuat audit log sekolah.' });
  }
});

const createTicketSchema = z.object({
  subject: z.string().min(4).max(120),
  message: z.string().min(10).max(1000),
});

backofficeRouter.post('/support-tickets', requireMembership('dashboard:view', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = createTicketSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Subjek dan pesan dukungan wajib diisi.' });
  }
  try {
    const [tk] = await db
      .insert(supportTickets)
      .values({
        tenantId,
        createdByEmail: req.dbUser!.email,
        subject: parsed.data.subject,
        message: parsed.data.message,
      })
      .returning();
    res.status(201).json({ ticket: tk });
  } catch (err) {
    console.error('Create support ticket failed:', err);
    res.status(500).json({ error: 'Gagal mengirim tiket dukungan.' });
  }
});

// ==================== M02: SCHOOL ADMIN MEMBERSHIP MANAGEMENT ====================
const ASSIGNABLE_SCHOOL_ROLES = [
  'school_admin',
  'principal',
  'tu_staff',
  'treasurer',
  'distribution_officer',
  'teacher',
  'student',
  'parent',
] as const;

backofficeRouter.get('/memberships', requireMembership('settings:write'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  try {
    const [rows, empRows, studentRows, guardianRows] = await Promise.all([
      db
        .select({
          membership: tenantMemberships,
          user: {
            id: users.id,
            uid: users.uid,
            email: users.email,
            displayName: users.displayName,
          },
        })
        .from(tenantMemberships)
        .innerJoin(users, eq(tenantMemberships.userId, users.id))
        .where(eq(tenantMemberships.tenantId, tenantId))
        .orderBy(desc(tenantMemberships.createdAt)),
      db.select({ id: employees.id, fullName: employees.fullName, position: employees.position }).from(employees).where(eq(employees.tenantId, tenantId)),
      db.select({ id: students.id, fullName: students.fullName, nis: students.nis }).from(students).where(eq(students.tenantId, tenantId)),
      db.select({ id: guardians.id, fullName: guardians.fullName, email: guardians.email }).from(guardians).where(eq(guardians.tenantId, tenantId)),
    ]);

    const empMap = new Map(empRows.map((e) => [e.id, e]));
    const stMap = new Map(studentRows.map((s) => [s.id, s]));
    const grdMap = new Map(guardianRows.map((g) => [g.id, g]));

    const { page, limit } = parsePagination(req.query as Record<string, unknown>, 'page', 50, 200);
    const enriched = rows.map(({ membership, user }) => ({
      id: membership.id,
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      isPendingInvite: user.uid.startsWith('pending:'),
      role: membership.role,
      roleDisplayName: getRoleDisplayName(membership.role),
      label: membership.label,
      isActive: membership.isActive,
      isCurrentSession: membership.id === req.membership!.id,
      employeeId: membership.employeeId,
      studentId: membership.studentId,
      guardianId: membership.guardianId,
      linkedEntityName: membership.employeeId
        ? empMap.get(membership.employeeId)?.fullName ?? null
        : membership.studentId
          ? stMap.get(membership.studentId)?.fullName ?? null
          : membership.guardianId
            ? grdMap.get(membership.guardianId)?.fullName ?? null
            : null,
      createdAt: membership.createdAt,
    }));

    const paged = paginateList(enriched, page, limit);

    res.json({
      memberships: paged.items,
      pagination: paged.pagination,
      employees: empRows,
      students: studentRows,
      guardians: guardianRows,
    });
  } catch (err) {
    console.error('Fetch memberships failed:', err);
    res.status(500).json({ error: 'Gagal memuat daftar akses & keanggotaan sekolah.' });
  }
});

const inviteMembershipSchema = z.object({
  email: z.string().email('Alamat email tidak valid').max(160),
  displayName: z.string().min(2).max(120).optional(),
  role: z.enum(ASSIGNABLE_SCHOOL_ROLES),
  label: z.string().max(120).optional(),
  employeeId: z.number().int().positive().nullable().optional(),
  studentId: z.number().int().positive().nullable().optional(),
  guardianId: z.number().int().positive().nullable().optional(),
});

backofficeRouter.post('/memberships', requireMembership('settings:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const parsed = inviteMembershipSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data undangan keanggotaan tidak valid.' });
  }
  const d = parsed.data;
  const normalizedEmail = d.email.trim().toLowerCase();

  try {
    // Verify linked entity belongs to the exact same tenant
    if (d.employeeId) {
      const [emp] = await db
        .select({ id: employees.id })
        .from(employees)
        .where(and(eq(employees.id, d.employeeId), eq(employees.tenantId, tenantId)))
        .limit(1);
      if (!emp) return res.status(404).json({ error: 'Pegawai yang dihubungkan tidak ditemukan pada sekolah ini.' });
    }
    if (d.studentId) {
      const [st] = await db
        .select({ id: students.id })
        .from(students)
        .where(and(eq(students.id, d.studentId), eq(students.tenantId, tenantId)))
        .limit(1);
      if (!st) return res.status(404).json({ error: 'Siswa yang dihubungkan tidak ditemukan pada sekolah ini.' });
    }
    if (d.guardianId) {
      const [grd] = await db
        .select({ id: guardians.id })
        .from(guardians)
        .where(and(eq(guardians.id, d.guardianId), eq(guardians.tenantId, tenantId)))
        .limit(1);
      if (!grd) return res.status(404).json({ error: 'Wali murid yang dihubungkan tidak ditemukan pada sekolah ini.' });
    }

    const [tenantRow] = await db.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);

    const created = await db.transaction(async (tx) => {
      // Find existing user by email or create a pending invited user row (claimed automatically on first Google login)
      const existingUsers = await tx.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
      let targetUser = existingUsers[0];
      if (!targetUser) {
        const [insertedUser] = await tx
          .insert(users)
          .values({
            uid: `pending:${normalizedEmail}`,
            email: normalizedEmail,
            displayName: d.displayName?.trim() || normalizedEmail.split('@')[0],
          })
          .returning();
        targetUser = insertedUser;
      }

      const duplicate = await tx
        .select({ id: tenantMemberships.id })
        .from(tenantMemberships)
        .where(
          and(
            eq(tenantMemberships.userId, targetUser.id),
            eq(tenantMemberships.tenantId, tenantId),
            eq(tenantMemberships.role, d.role),
            eq(tenantMemberships.isActive, true)
          )
        )
        .limit(1);
      if (duplicate.length > 0) {
        throw new HttpError(409, `Akun ${normalizedEmail} sudah memiliki peran aktif "${getRoleDisplayName(d.role)}" pada sekolah ini.`);
      }

      const [membership] = await tx
        .insert(tenantMemberships)
        .values({
          userId: targetUser.id,
          tenantId,
          role: d.role,
          label: d.label?.trim() || `${getRoleDisplayName(d.role)} — ${tenantRow?.name ?? 'Sekolah'}`,
          employeeId: d.role === 'teacher' ? d.employeeId ?? null : d.employeeId ?? null,
          studentId: d.role === 'student' ? d.studentId ?? null : null,
          guardianId: d.role === 'parent' ? d.guardianId ?? null : null,
          isActive: true,
        })
        .returning();

      return { membership, targetUser };
    });

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'MEMBERSHIP_INVITED',
      entityType: 'tenant_membership',
      entityId: String(created.membership.id),
      metadata: { email: normalizedEmail, role: d.role },
    });

    res.status(201).json({ membership: created.membership });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Invite membership failed:', err);
    res.status(500).json({ error: 'Gagal menambahkan keanggotaan pengguna.' });
  }
});

const updateMembershipSchema = z.object({
  isActive: z.boolean().optional(),
  role: z.enum(ASSIGNABLE_SCHOOL_ROLES).optional(),
  label: z.string().min(2).max(120).optional(),
  employeeId: z.number().int().positive().nullable().optional(),
  studentId: z.number().int().positive().nullable().optional(),
  guardianId: z.number().int().positive().nullable().optional(),
});

backofficeRouter.patch('/memberships/:id', requireMembership('settings:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const membershipId = Number(req.params.id);
  const parsed = updateMembershipSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(membershipId) || membershipId <= 0) {
    return res.status(400).json({ error: 'Parameter pembaruan keanggotaan tidak valid.' });
  }

  // Prevent school admin from locking themselves out
  if (membershipId === req.membership!.id && parsed.data.isActive === false) {
    return res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akses keanggotaan yang sedang Anda gunakan.' });
  }

  try {
    const [existing] = await db
      .select()
      .from(tenantMemberships)
      .where(and(eq(tenantMemberships.id, membershipId), eq(tenantMemberships.tenantId, tenantId)))
      .limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Keanggotaan tidak ditemukan pada sekolah ini.' });
    }

    if (parsed.data.employeeId) {
      const [emp] = await db.select({ id: employees.id }).from(employees).where(and(eq(employees.id, parsed.data.employeeId), eq(employees.tenantId, tenantId))).limit(1);
      if (!emp) return res.status(404).json({ error: 'Pegawai tidak ditemukan pada sekolah ini.' });
    }
    if (parsed.data.studentId) {
      const [st] = await db.select({ id: students.id }).from(students).where(and(eq(students.id, parsed.data.studentId), eq(students.tenantId, tenantId))).limit(1);
      if (!st) return res.status(404).json({ error: 'Siswa tidak ditemukan pada sekolah ini.' });
    }
    if (parsed.data.guardianId) {
      const [grd] = await db.select({ id: guardians.id }).from(guardians).where(and(eq(guardians.id, parsed.data.guardianId), eq(guardians.tenantId, tenantId))).limit(1);
      if (!grd) return res.status(404).json({ error: 'Wali murid tidak ditemukan pada sekolah ini.' });
    }

    const [updated] = await db
      .update(tenantMemberships)
      .set({
        isActive: parsed.data.isActive ?? existing.isActive,
        role: parsed.data.role ?? existing.role,
        label: parsed.data.label?.trim() ?? existing.label,
        employeeId: parsed.data.employeeId !== undefined ? parsed.data.employeeId : existing.employeeId,
        studentId: parsed.data.studentId !== undefined ? parsed.data.studentId : existing.studentId,
        guardianId: parsed.data.guardianId !== undefined ? parsed.data.guardianId : existing.guardianId,
      })
      .where(and(eq(tenantMemberships.id, membershipId), eq(tenantMemberships.tenantId, tenantId)))
      .returning();

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: parsed.data.isActive === false ? 'MEMBERSHIP_DEACTIVATED' : 'MEMBERSHIP_UPDATED',
      entityType: 'tenant_membership',
      entityId: String(updated.id),
      metadata: { role: updated.role, isActive: updated.isActive },
    });

    res.json({ membership: updated });
  } catch (err) {
    console.error('Update membership failed:', err);
    res.status(500).json({ error: 'Gagal memperbarui status keanggotaan.' });
  }
});
