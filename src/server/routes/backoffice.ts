import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  tenants,
  subscriptions,
  plans,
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
import { computeInvoiceStatus, hasPermission } from '../rbac.ts';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';

export const backofficeRouter = Router();

backofficeRouter.use(requireAuth);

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

    res.json({ students: result, classes: classRows, guardians: guardianRows });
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
      payments: payRows,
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

    res.json({
      employees: empRows.map((emp) => ({
        ...emp,
        assignments: assignRows
          .filter((a) => a.employeeId === emp.id)
          .map((a) => ({
            ...a,
            className: clsMap.get(a.classId) ?? '-',
            subjectName: subMap.get(a.subjectId) ?? '-',
          })),
      })),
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

    res.json({
      items: itemRows,
      stockMovements: moveRows.map((m) => ({
        ...m,
        itemName: itemMap.get(m.itemId)?.name ?? '-',
      })),
      distributions: enrichedDist,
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

const stockAdjustSchema = z.object({
  movementType: z.enum(['in', 'out']),
  quantity: z.number().int().positive(),
  note: z.string().min(3).max(200),
});

backofficeRouter.post('/items/:id/stock', requireMembership('distribution:write', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const itemId = Number(req.params.id);
  const parsed = stockAdjustSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(itemId)) {
    return res.status(400).json({ error: 'Data mutasi stok tidak valid.' });
  }

  try {
    const [item] = await db
      .select()
      .from(items)
      .where(and(eq(items.id, itemId), eq(items.tenantId, tenantId)))
      .limit(1);
    if (!item) return res.status(404).json({ error: 'Barang tidak ditemukan.' });

    const nextQty = parsed.data.movementType === 'in'
      ? item.stockQty + parsed.data.quantity
      : item.stockQty - parsed.data.quantity;

    if (nextQty < 0) {
      return res.status(400).json({
        error: `Stok tidak mencukupi. Stok tersedia saat ini: ${item.stockQty}, permintaan keluar: ${parsed.data.quantity}.`,
      });
    }

    await db.update(items).set({ stockQty: nextQty }).where(eq(items.id, itemId));
    await db.insert(stockMovements).values({
      tenantId,
      itemId,
      movementType: parsed.data.movementType,
      quantity: parsed.data.quantity,
      note: parsed.data.note,
      recordedByUserId: req.dbUser!.id,
    });

    res.json({ ok: true, stockQty: nextQty });
  } catch (err) {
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
  if (!parsed.success || !Number.isInteger(distId)) {
    return res.status(400).json({ error: 'Data serah terima tidak valid.' });
  }

  try {
    const [dist] = await db
      .select()
      .from(distributions)
      .where(and(eq(distributions.id, distId), eq(distributions.tenantId, tenantId)))
      .limit(1);
    if (!dist) return res.status(404).json({ error: 'Alokasi distribusi tidak ditemukan.' });

    const remainingAllocation = dist.allocatedQty - dist.takenQty;
    if (parsed.data.quantity > remainingAllocation) {
      return res.status(400).json({
        error: `Jumlah serah terima (${parsed.data.quantity}) melebihi sisa alokasi siswa (${remainingAllocation}).`,
      });
    }

    const [item] = await db
      .select()
      .from(items)
      .where(and(eq(items.id, dist.itemId), eq(items.tenantId, tenantId)))
      .limit(1);
    if (!item) return res.status(404).json({ error: 'Barang tidak ditemukan.' });

    // Strict PDD §06 Business Rule: distribution cannot exceed available stock!
    if (parsed.data.quantity > item.stockQty) {
      return res.status(400).json({
        error: `Stok "${item.name}" tidak mencukupi. Stok tersedia: ${item.stockQty}, dibutuhkan: ${parsed.data.quantity}. Tambah stok terlebih dahulu.`,
      });
    }

    const nextTaken = dist.takenQty + parsed.data.quantity;
    const nextStatus = nextTaken >= dist.allocatedQty ? 'completed' : 'partial';

    await db
      .update(items)
      .set({ stockQty: item.stockQty - parsed.data.quantity })
      .where(eq(items.id, item.id));

    await db.insert(stockMovements).values({
      tenantId,
      itemId: item.id,
      movementType: 'out',
      quantity: parsed.data.quantity,
      note: `Serah terima distribusi #${dist.id} (${parsed.data.officerName}) — ${parsed.data.receiptNote}`,
      recordedByUserId: req.dbUser!.id,
    });

    await db
      .update(distributions)
      .set({
        takenQty: nextTaken,
        status: nextStatus,
        lastTakenAt: new Date(),
        officerName: parsed.data.officerName,
        receiptNote: parsed.data.receiptNote,
        updatedAt: new Date(),
      })
      .where(eq(distributions.id, dist.id));

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'DISTRIBUTION_HANDOVER',
      entityType: 'distribution',
      entityId: String(dist.id),
      reason: parsed.data.receiptNote,
      metadata: { itemId: item.id, quantity: parsed.data.quantity, newTakenQty: nextTaken, newStatus: nextStatus },
    });

    res.json({ ok: true, takenQty: nextTaken, status: nextStatus });
  } catch (err) {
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

    const enrichedPayments = payRows.map((pay) => {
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
        studentName: st?.fullName ?? '-',
        studentNis: st?.nis ?? '-',
        className: cls?.name ?? '-',
        allocations: allocs,
      };
    });

    res.json({
      invoices: enrichedInvoices,
      payments: enrichedPayments,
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
    const stamp = Date.now().toString().slice(-4);

    const createdInvoices = await db
      .insert(invoices)
      .values(
        toCreateStudentIds.map((studentId, idx) => ({
          tenantId,
          studentId,
          academicYearId: ay.id,
          invoiceNumber: `INV-${d.periodMonth.replace('-', '')}-${stamp}${idx + 1}`,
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

  try {
    const invIds = d.allocations.map((a) => a.invoiceId);
    const targetInvoices = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.tenantId, tenantId), eq(invoices.studentId, d.studentId), inArray(invoices.id, invIds)));

    if (targetInvoices.length !== invIds.length) {
      return res.status(400).json({ error: 'Salah satu tagihan tujuan tidak ditemukan atau bukan milik siswa tersebut.' });
    }

    // Validate allocation does not exceed each invoice remaining balance
    for (const alloc of d.allocations) {
      const inv = targetInvoices.find((i) => i.id === alloc.invoiceId)!;
      if (inv.status === 'cancelled') {
        return res.status(400).json({ error: `Tagihan ${inv.invoiceNumber} sudah dibatalkan.` });
      }
      const remaining = Math.max(0, inv.netAmount - inv.paidAmount);
      if (alloc.allocatedAmount > remaining) {
        return res.status(400).json({
          error: `Alokasi Rp${alloc.allocatedAmount.toLocaleString('id-ID')} melebihi sisa tagihan ${inv.invoiceNumber} (Rp${remaining.toLocaleString('id-ID')}).`,
        });
      }
    }

    const totalAmount = d.allocations.reduce((acc, a) => acc + a.allocatedAmount, 0);
    const [profile] = await db.select().from(schoolProfiles).where(eq(schoolProfiles.tenantId, tenantId)).limit(1);
    const prefix = profile?.receiptPrefix || 'KWT';
    const receiptNumber = `${prefix}-${Date.now().toString().slice(-6)}`;

    const status = d.verifyImmediately ? 'verified' : 'pending_verification';

    const [createdPayment] = await db
      .insert(payments)
      .values({
        tenantId,
        studentId: d.studentId,
        receiptNumber,
        method: d.method,
        amount: totalAmount,
        paymentDate: d.paymentDate,
        proofReference: d.proofReference || (d.method === 'cash' ? 'TUNAI-BENDAHARA' : 'TRANSFER-MANUAL'),
        payerNote: d.payerNote,
        status,
        recordedByUserId: req.dbUser!.id,
        verifiedByUserId: d.verifyImmediately ? req.dbUser!.id : null,
        verifiedAt: d.verifyImmediately ? new Date() : null,
      })
      .returning();

    await db.insert(paymentAllocations).values(
      d.allocations.map((a) => ({
        tenantId,
        paymentId: createdPayment.id,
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
        await db
          .update(invoices)
          .set({ paidAmount: nextPaid, status: nextStatus, updatedAt: new Date() })
          .where(eq(invoices.id, inv.id));
      }
    }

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

    res.status(201).json({ payment: createdPayment });
  } catch (err) {
    console.error('Record payment failed:', err);
    res.status(500).json({ error: 'Gagal mencatat pembayaran manual.' });
  }
});

backofficeRouter.post('/payments/:id/verify', requireMembership('billing:verify_payment', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const paymentId = Number(req.params.id);
  if (!Number.isInteger(paymentId)) return res.status(400).json({ error: 'ID pembayaran tidak valid.' });

  try {
    const [pay] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.tenantId, tenantId)))
      .limit(1);
    if (!pay) return res.status(404).json({ error: 'Pembayaran tidak ditemukan.' });
    if (pay.status !== 'pending_verification') {
      return res.status(400).json({ error: `Pembayaran berstatus "${pay.status}", tidak dapat diverifikasi.` });
    }

    const allocs = await db
      .select()
      .from(paymentAllocations)
      .where(and(eq(paymentAllocations.tenantId, tenantId), eq(paymentAllocations.paymentId, pay.id)));

    for (const alloc of allocs) {
      const [inv] = await db
        .select()
        .from(invoices)
        .where(and(eq(invoices.id, alloc.invoiceId), eq(invoices.tenantId, tenantId)))
        .limit(1);
      if (!inv) continue;
      const remaining = Math.max(0, inv.netAmount - inv.paidAmount);
      if (alloc.allocatedAmount > remaining) {
        return res.status(400).json({
          error: `Verifikasi gagal: alokasi ke ${inv.invoiceNumber} melebihi sisa saldo (Rp${remaining.toLocaleString('id-ID')}).`,
        });
      }
      const nextPaid = inv.paidAmount + alloc.allocatedAmount;
      const nextStatus = computeInvoiceStatus({
        netAmount: inv.netAmount,
        paidAmount: nextPaid,
        dueDate: inv.dueDate,
      });
      await db
        .update(invoices)
        .set({ paidAmount: nextPaid, status: nextStatus, updatedAt: new Date() })
        .where(eq(invoices.id, inv.id));
    }

    await db
      .update(payments)
      .set({ status: 'verified', verifiedByUserId: req.dbUser!.id, verifiedAt: new Date() })
      .where(eq(payments.id, pay.id));

    // Notify linked verified guardians privately
    const links = await db
      .select()
      .from(studentGuardians)
      .where(and(eq(studentGuardians.tenantId, tenantId), eq(studentGuardians.studentId, pay.studentId)));
    for (const link of links) {
      if (!link.verifiedAt) continue;
      await db.insert(notifications).values({
        tenantId,
        targetType: 'guardian',
        targetGuardianId: link.guardianId,
        category: 'payment_status',
        title: `Pembayaran Diverifikasi — ${pay.receiptNumber}`,
        message: `Pembayaran sebesar Rp${pay.amount.toLocaleString('id-ID')} telah diverifikasi oleh bendahara. Kuitansi digital kini tersedia.`,
        createdByUserId: req.dbUser!.id,
      });
    }

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'PAYMENT_VERIFIED',
      entityType: 'payment',
      entityId: String(pay.id),
      metadata: { receiptNumber: pay.receiptNumber, amount: pay.amount },
    });

    res.json({ ok: true });
  } catch (err) {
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
  if (!parsed.success || !Number.isInteger(paymentId)) {
    return res.status(400).json({ error: parsed.success ? 'ID tidak valid.' : parsed.error.issues[0]?.message });
  }

  try {
    const [pay] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.tenantId, tenantId)))
      .limit(1);
    if (!pay) return res.status(404).json({ error: 'Pembayaran tidak ditemukan.' });
    if (pay.status !== 'pending_verification') {
      return res.status(400).json({ error: 'Hanya bukti berstatus Pending Verification yang dapat ditolak.' });
    }

    await db
      .update(payments)
      .set({ status: 'rejected', rejectionReason: parsed.data.reason.trim() })
      .where(eq(payments.id, pay.id));

    const links = await db
      .select()
      .from(studentGuardians)
      .where(and(eq(studentGuardians.tenantId, tenantId), eq(studentGuardians.studentId, pay.studentId)));
    for (const link of links) {
      if (!link.verifiedAt) continue;
      await db.insert(notifications).values({
        tenantId,
        targetType: 'guardian',
        targetGuardianId: link.guardianId,
        category: 'payment_status',
        title: `Bukti Transfer Ditolak — ${pay.receiptNumber}`,
        message: `Alasan bendahara: ${parsed.data.reason.trim()}. Silakan ajukan ulang bukti transfer yang valid di Portal Wali.`,
        createdByUserId: req.dbUser!.id,
      });
    }

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'PAYMENT_REJECTED',
      entityType: 'payment',
      entityId: String(pay.id),
      reason: parsed.data.reason.trim(),
      metadata: { receiptNumber: pay.receiptNumber, amount: pay.amount },
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Reject payment failed:', err);
    res.status(500).json({ error: 'Gagal menolak bukti pembayaran.' });
  }
});

backofficeRouter.post('/payments/:id/reverse', requireMembership('billing:reverse_payment', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const paymentId = Number(req.params.id);
  const parsed = reasonSchema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(paymentId)) {
    return res.status(400).json({ error: parsed.success ? 'ID tidak valid.' : parsed.error.issues[0]?.message });
  }

  try {
    const [pay] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.tenantId, tenantId)))
      .limit(1);
    if (!pay) return res.status(404).json({ error: 'Pembayaran tidak ditemukan.' });
    if (pay.status !== 'verified') {
      return res.status(400).json({ error: 'Hanya pembayaran terverifikasi yang dapat dikoreksi melalui reversal.' });
    }

    const allocs = await db
      .select()
      .from(paymentAllocations)
      .where(and(eq(paymentAllocations.tenantId, tenantId), eq(paymentAllocations.paymentId, pay.id)));

    for (const alloc of allocs) {
      const [inv] = await db
        .select()
        .from(invoices)
        .where(and(eq(invoices.id, alloc.invoiceId), eq(invoices.tenantId, tenantId)))
        .limit(1);
      if (!inv) continue;
      const restoredPaid = Math.max(0, inv.paidAmount - alloc.allocatedAmount);
      const nextStatus = computeInvoiceStatus({
        netAmount: inv.netAmount,
        paidAmount: restoredPaid,
        dueDate: inv.dueDate,
        currentStatus: inv.status,
      });
      await db
        .update(invoices)
        .set({ paidAmount: restoredPaid, status: nextStatus, updatedAt: new Date() })
        .where(eq(invoices.id, inv.id));
    }

    await db
      .update(payments)
      .set({
        status: 'reversed',
        reversalReason: parsed.data.reason.trim(),
        reversedAt: new Date(),
        reversedByUserId: req.dbUser!.id,
      })
      .where(eq(payments.id, pay.id));

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'PAYMENT_REVERSED',
      entityType: 'payment',
      entityId: String(pay.id),
      reason: parsed.data.reason.trim(),
      metadata: { receiptNumber: pay.receiptNumber, amount: pay.amount },
    });

    res.json({ ok: true });
  } catch (err) {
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
