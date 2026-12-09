import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  tenants,
  schoolProfiles,
  schoolClasses,
  subjects,
  employees,
  teacherAssignments,
  students,
  guardians,
  studentGuardians,
  enrollments,
  invoices,
  payments,
  paymentAllocations,
  distributions,
  items,
  notifications,
} from '../../db/schema.ts';
import { AuthRequest, requireAuth, requireMembership, writeAuditLog } from '../../middleware/auth.ts';
import { computeInvoiceStatus } from '../rbac.ts';
import { generateUniqueCode, HttpError, validateAndDecodeProofFile } from '../ids.ts';
import { and, desc, eq, inArray, isNotNull, or } from 'drizzle-orm';

export const portalsRouter = Router();
portalsRouter.use(requireAuth);

// ==================== TEACHER PORTAL (STRICT ASSIGNMENT SCOPING) ====================
portalsRouter.get('/teacher/overview', requireMembership('teacher:portal'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const employeeId = req.membership!.employeeId;

  if (!employeeId) {
    return res.status(403).json({ error: 'Akun guru belum terhubung dengan data pegawai.' });
  }

  try {
    const [empRow, assignRows, classRows, subjRows, enrRows, studentRows, notifRows] = await Promise.all([
      db.select().from(employees).where(and(eq(employees.id, employeeId), eq(employees.tenantId, tenantId))).limit(1),
      db
        .select()
        .from(teacherAssignments)
        .where(and(eq(teacherAssignments.tenantId, tenantId), eq(teacherAssignments.employeeId, employeeId))),
      db.select().from(schoolClasses).where(eq(schoolClasses.tenantId, tenantId)),
      db.select().from(subjects).where(eq(subjects.tenantId, tenantId)),
      db.select().from(enrollments).where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.status, 'active'))),
      db.select().from(students).where(and(eq(students.tenantId, tenantId), eq(students.status, 'active'))),
      db
        .select()
        .from(notifications)
        .where(and(eq(notifications.tenantId, tenantId), eq(notifications.category, 'announcement')))
        .orderBy(desc(notifications.createdAt))
        .limit(15),
    ]);

    const assignedClassIds = new Set(assignRows.map((a) => a.classId));
    const clsMap = new Map(classRows.map((c) => [c.id, c]));
    const subMap = new Map(subjRows.map((s) => [s.id, s]));
    const stMap = new Map(studentRows.map((s) => [s.id, s]));

    const assignments = assignRows.map((a) => {
      const cls = clsMap.get(a.classId);
      const sub = subMap.get(a.subjectId);
      const classStudentIds = enrRows.filter((e) => e.classId === a.classId).map((e) => e.studentId);
      return {
        ...a,
        className: cls?.name ?? '-',
        gradeLevel: cls?.gradeLevel ?? '-',
        roomName: cls?.roomName ?? '-',
        subjectName: sub?.name ?? '-',
        subjectCode: sub?.code ?? '-',
        studentCount: classStudentIds.length,
        students: classStudentIds
          .map((id) => stMap.get(id))
          .filter(Boolean)
          .map((st) => ({ id: st!.id, nis: st!.nis, fullName: st!.fullName, gender: st!.gender })),
      };
    });

    // Also return list of ALL classes (id + name only) so user can test RBAC guard against unassigned class!
    const unassignedClasses = classRows
      .filter((c) => !assignedClassIds.has(c.id))
      .map((c) => ({ id: c.id, name: c.name }));

    res.json({
      teacher: empRow[0] ?? null,
      assignments,
      unassignedClasses,
      announcements: notifRows.filter(
        (n) => n.targetType === 'school' || (n.targetType === 'class' && n.targetClassId && assignedClassIds.has(n.targetClassId))
      ),
    });
  } catch (err) {
    console.error('Teacher overview failed:', err);
    res.status(500).json({ error: 'Gagal memuat Portal Guru.' });
  }
});

// Explicit server-side RBAC check for Teacher accessing a specific class (PDD §09 test case)
portalsRouter.get('/teacher/classes/:classId/students', requireMembership('teacher:portal'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const employeeId = req.membership!.employeeId;
  const classId = Number(req.params.classId);

  if (!employeeId || !Number.isInteger(classId)) {
    return res.status(400).json({ error: 'Parameter kelas atau guru tidak valid.' });
  }

  try {
    const assignment = await db
      .select()
      .from(teacherAssignments)
      .where(
        and(
          eq(teacherAssignments.tenantId, tenantId),
          eq(teacherAssignments.employeeId, employeeId),
          eq(teacherAssignments.classId, classId)
        )
      )
      .limit(1);

    if (assignment.length === 0) {
      return res.status(403).json({
        error: 'Akses ditolak (RBAC Guru): Anda tidak memiliki penugasan mengajar atau wali kelas pada kelas ini.',
      });
    }

    const enrRows = await db
      .select()
      .from(enrollments)
      .where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.classId, classId), eq(enrollments.status, 'active')));

    const stIds = enrRows.map((e) => e.studentId);
    const stRows = stIds.length
      ? await db.select().from(students).where(and(eq(students.tenantId, tenantId), inArray(students.id, stIds)))
      : [];

    res.json({
      students: stRows.map((s) => ({ id: s.id, nis: s.nis, fullName: s.fullName, gender: s.gender })),
    });
  } catch (err) {
    console.error('Teacher class students check failed:', err);
    res.status(500).json({ error: 'Gagal memeriksa daftar siswa kelas.' });
  }
});

// ==================== STUDENT PORTAL ====================
portalsRouter.get('/student/overview', requireMembership('student:portal'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const studentId = req.membership!.studentId;

  if (!studentId) {
    return res.status(403).json({ error: 'Akun siswa belum terhubung ke profil siswa.' });
  }

  try {
    const [stRows, enrRows, classRows, assignRows, subjRows, empRows, notifRows, tenantRow] = await Promise.all([
      db.select().from(students).where(and(eq(students.id, studentId), eq(students.tenantId, tenantId))).limit(1),
      db.select().from(enrollments).where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.studentId, studentId), eq(enrollments.status, 'active'))).limit(1),
      db.select().from(schoolClasses).where(eq(schoolClasses.tenantId, tenantId)),
      db.select().from(teacherAssignments).where(eq(teacherAssignments.tenantId, tenantId)),
      db.select().from(subjects).where(eq(subjects.tenantId, tenantId)),
      db.select().from(employees).where(eq(employees.tenantId, tenantId)),
      db.select().from(notifications).where(and(eq(notifications.tenantId, tenantId), eq(notifications.category, 'announcement'))).orderBy(desc(notifications.createdAt)).limit(15),
      db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
    ]);

    const activeEnr = enrRows[0] ?? null;
    const activeClass = activeEnr ? classRows.find((c) => c.id === activeEnr.classId) ?? null : null;
    const subMap = new Map(subjRows.map((s) => [s.id, s]));
    const empMap = new Map(empRows.map((e) => [e.id, e]));

    const schedule = activeClass
      ? assignRows
          .filter((a) => a.classId === activeClass.id)
          .map((a) => ({
            id: a.id,
            subjectName: subMap.get(a.subjectId)?.name ?? '-',
            subjectCode: subMap.get(a.subjectId)?.code ?? '-',
            teacherName: empMap.get(a.employeeId)?.fullName ?? '-',
            scheduleLabel: a.scheduleLabel,
          }))
      : [];

    const announcements = notifRows.filter(
      (n) => n.targetType === 'school' || (n.targetType === 'class' && activeClass && n.targetClassId === activeClass.id)
    );

    res.json({
      school: tenantRow[0] ?? null,
      student: stRows[0]
        ? {
            id: stRows[0].id,
            nis: stRows[0].nis,
            nisn: stRows[0].nisn,
            fullName: stRows[0].fullName,
            achievements: stRows[0].achievements,
          }
        : null,
      activeClass,
      schedule,
      announcements,
    });
  } catch (err) {
    console.error('Student overview failed:', err);
    res.status(500).json({ error: 'Gagal memuat Portal Siswa.' });
  }
});

// ==================== PARENT PORTAL (M10 — MOBILE FIRST & STRICT VERIFIED CHILD SCOPING) ====================
portalsRouter.get('/parent/overview', requireMembership('parent:portal'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const guardianId = req.membership!.guardianId;

  if (!guardianId) {
    return res.status(403).json({ error: 'Akun wali belum terhubung dengan data wali murid.' });
  }

  try {
    const [grdRow, verifiedLinks, tenantRow, profileRow] = await Promise.all([
      db.select().from(guardians).where(and(eq(guardians.id, guardianId), eq(guardians.tenantId, tenantId))).limit(1),
      db
        .select()
        .from(studentGuardians)
        .where(
          and(
            eq(studentGuardians.tenantId, tenantId),
            eq(studentGuardians.guardianId, guardianId),
            isNotNull(studentGuardians.verifiedAt)
          )
        ),
      db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
      db.select().from(schoolProfiles).where(eq(schoolProfiles.tenantId, tenantId)).limit(1),
    ]);

    const linkedStudentIds = verifiedLinks.map((l) => l.studentId);
    if (linkedStudentIds.length === 0) {
      return res.json({
        guardian: grdRow[0] ?? null,
        school: tenantRow[0] ?? null,
        bankAccountInfo: profileRow[0]?.bankAccountInfo ?? '',
        children: [],
        notifications: [],
        otherStudentSampleId: null,
      });
    }

    const [childRows, enrRows, classRows, invRows, payRows, distRows, itemRows, notifRows, otherStudent] = await Promise.all([
      db.select().from(students).where(and(eq(students.tenantId, tenantId), inArray(students.id, linkedStudentIds))),
      db.select().from(enrollments).where(and(eq(enrollments.tenantId, tenantId), inArray(enrollments.studentId, linkedStudentIds), eq(enrollments.status, 'active'))),
      db.select().from(schoolClasses).where(eq(schoolClasses.tenantId, tenantId)),
      db.select().from(invoices).where(and(eq(invoices.tenantId, tenantId), inArray(invoices.studentId, linkedStudentIds))).orderBy(desc(invoices.periodMonth)),
      db.select().from(payments).where(and(eq(payments.tenantId, tenantId), inArray(payments.studentId, linkedStudentIds))).orderBy(desc(payments.createdAt)),
      db.select().from(distributions).where(and(eq(distributions.tenantId, tenantId), inArray(distributions.studentId, linkedStudentIds))),
      db.select().from(items).where(eq(items.tenantId, tenantId)),
      db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.tenantId, tenantId),
            or(
              eq(notifications.targetType, 'school'),
              eq(notifications.targetGuardianId, guardianId),
              eq(notifications.targetType, 'class')
            )
          )
        )
        .orderBy(desc(notifications.createdAt))
        .limit(40),
      // Fetch one unlinked student's ID only (no PII!) so UI can offer a live security verification test button
      db.select({ id: students.id }).from(students).where(eq(students.tenantId, tenantId)),
    ]);

    const clsMap = new Map(classRows.map((c) => [c.id, c]));
    const itemMap = new Map(itemRows.map((i) => [i.id, i]));
    const linkedClassIds = new Set(enrRows.map((e) => e.classId));

    const children = childRows.map((ch) => {
      const enr = enrRows.find((e) => e.studentId === ch.id);
      const cls = enr ? clsMap.get(enr.classId) : null;
      const chInvs = invRows
        .filter((i) => i.studentId === ch.id)
        .map((i) => ({
          ...i,
          liveStatus: computeInvoiceStatus({
            netAmount: i.netAmount,
            paidAmount: i.paidAmount,
            dueDate: i.dueDate,
            currentStatus: i.status,
          }),
          balance: Math.max(0, i.netAmount - i.paidAmount),
        }));
      const chPays = payRows
        .filter((p) => p.studentId === ch.id)
        .map(({ proofFileData, ...rest }) => ({
          ...rest,
          hasProofFile: Boolean(proofFileData && rest.proofFileMime),
        }));
      const chDists = distRows
        .filter((d) => d.studentId === ch.id)
        .map((d) => ({
          ...d,
          item: itemMap.get(d.itemId) ?? null,
          remainingQty: Math.max(0, d.allocatedQty - d.takenQty),
        }));

      return {
        id: ch.id,
        nis: ch.nis,
        nisn: ch.nisn,
        fullName: ch.fullName,
        gender: ch.gender,
        birthDate: ch.birthDate,
        achievements: ch.achievements,
        className: cls?.name ?? '-',
        gradeLevel: cls?.gradeLevel ?? '-',
        totalBalance: chInvs.filter((i) => i.liveStatus !== 'cancelled').reduce((acc, i) => acc + i.balance, 0),
        invoices: chInvs,
        payments: chPays,
        distributions: chDists,
      };
    });

    const filteredNotifs = notifRows.filter(
      (n) =>
        n.targetType === 'school' ||
        (n.targetType === 'guardian' && n.targetGuardianId === guardianId) ||
        (n.targetType === 'class' && n.targetClassId && linkedClassIds.has(n.targetClassId))
    );

    const unlinkedStudent = otherStudent.find((s) => !linkedStudentIds.includes(s.id));

    res.json({
      guardian: grdRow[0] ?? null,
      school: tenantRow[0] ?? null,
      bankAccountInfo: profileRow[0]?.bankAccountInfo ?? '',
      children,
      notifications: filteredNotifs,
      unlinkedStudentTestId: unlinkedStudent?.id ?? null,
    });
  } catch (err) {
    console.error('Parent overview failed:', err);
    res.status(500).json({ error: 'Gagal memuat Portal Wali Murid.' });
  }
});

// Explicit child detail endpoint with strict verified-guardian ownership check (PDD §09 test case!)
portalsRouter.get('/parent/children/:studentId', requireMembership('parent:portal'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const guardianId = req.membership!.guardianId;
  const studentId = Number(req.params.studentId);

  if (!guardianId || !Number.isInteger(studentId)) {
    return res.status(400).json({ error: 'Parameter anak tidak valid.' });
  }

  try {
    const link = await db
      .select()
      .from(studentGuardians)
      .where(
        and(
          eq(studentGuardians.tenantId, tenantId),
          eq(studentGuardians.guardianId, guardianId),
          eq(studentGuardians.studentId, studentId),
          isNotNull(studentGuardians.verifiedAt)
        )
      )
      .limit(1);

    if (link.length === 0) {
      return res.status(403).json({
        error: 'Akses ditolak (Isolasi Wali): Siswa tersebut tidak terhubung atau belum diverifikasi sebagai anak Anda.',
      });
    }

    const [st] = await db
      .select()
      .from(students)
      .where(and(eq(students.id, studentId), eq(students.tenantId, tenantId)))
      .limit(1);

    res.json({ student: st ?? null });
  } catch (err) {
    console.error('Parent child access check failed:', err);
    res.status(500).json({ error: 'Gagal memverifikasi akses anak.' });
  }
});

// Authenticated transfer proof download/preview scoped strictly to verified parent-child relationship
portalsRouter.get('/parent/payments/:id/proof', requireMembership('parent:portal'), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const guardianId = req.membership!.guardianId;
  const paymentId = Number(req.params.id);

  if (!guardianId || !Number.isInteger(paymentId) || paymentId <= 0) {
    return res.status(400).json({ error: 'ID pembayaran tidak valid.' });
  }

  try {
    const [pay] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.tenantId, tenantId)))
      .limit(1);
    if (!pay) {
      return res.status(404).json({ error: 'Bukti pembayaran tidak ditemukan.' });
    }

    const link = await db
      .select()
      .from(studentGuardians)
      .where(
        and(
          eq(studentGuardians.tenantId, tenantId),
          eq(studentGuardians.guardianId, guardianId),
          eq(studentGuardians.studentId, pay.studentId),
          isNotNull(studentGuardians.verifiedAt)
        )
      )
      .limit(1);

    if (link.length === 0) {
      return res.status(403).json({
        error: 'Akses ditolak (Isolasi Wali): Anda tidak berhak melihat bukti pembayaran siswa ini.',
      });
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
    console.error('Parent payment proof fetch failed:', err);
    res.status(500).json({ error: 'Gagal memuat file bukti transfer.' });
  }
});

const submitProofSchema = z.object({
  studentId: z.number().int().positive(),
  invoiceId: z.number().int().positive(),
  amount: z.number().int().positive(),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  proofReference: z.string().min(4, 'Masukkan nomor referensi transfer minimal 4 karakter').max(120),
  proofFileName: z.string().min(2, 'Pilih file bukti transfer terlebih dahulu').max(180),
  proofFileMime: z.string().min(3).max(80),
  proofFileData: z.string().min(16, 'File bukti transfer wajib diunggah'),
  payerNote: z.string().max(240).default(''),
});

portalsRouter.post('/parent/payments/submit-proof', requireMembership('parent:portal', true, true), async (req: AuthRequest, res) => {
  const tenantId = req.membership!.tenantId!;
  const guardianId = req.membership!.guardianId;
  if (!guardianId) {
    return res.status(403).json({ error: 'Akun wali belum terhubung dengan data wali murid.' });
  }

  const parsed = submitProofSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data bukti transfer tidak valid.' });
  }
  const d = parsed.data;

  try {
    const validatedFile = validateAndDecodeProofFile({
      fileName: d.proofFileName,
      mimeType: d.proofFileMime,
      base64Data: d.proofFileData,
    });

    // Verify parent-child ownership
    const link = await db
      .select()
      .from(studentGuardians)
      .where(
        and(
          eq(studentGuardians.tenantId, tenantId),
          eq(studentGuardians.guardianId, guardianId),
          eq(studentGuardians.studentId, d.studentId),
          isNotNull(studentGuardians.verifiedAt)
        )
      )
      .limit(1);
    if (link.length === 0) {
      return res.status(403).json({ error: 'Akses ditolak: Anda hanya dapat mengunggah bukti untuk anak yang terverifikasi.' });
    }

    const [profile] = await db.select().from(schoolProfiles).where(eq(schoolProfiles.tenantId, tenantId)).limit(1);
    const prefix = profile?.receiptPrefix || 'KWT';
    const receiptNumber = generateUniqueCode(prefix);

    const result = await db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.id, d.invoiceId), eq(invoices.tenantId, tenantId), eq(invoices.studentId, d.studentId)))
        .for('update')
        .limit(1);

      if (!inv) throw new HttpError(404, 'Tagihan tidak ditemukan.');
      if (inv.status === 'cancelled') throw new HttpError(400, 'Tagihan sudah dibatalkan.');

      const remaining = Math.max(0, inv.netAmount - inv.paidAmount);
      if (remaining === 0) throw new HttpError(400, 'Tagihan ini sudah lunas.');
      if (d.amount > remaining) {
        throw new HttpError(
          400,
          `Nominal transfer (Rp${d.amount.toLocaleString('id-ID')}) melebihi sisa tagihan (Rp${remaining.toLocaleString('id-ID')}).`
        );
      }

      // Saved strictly as pending_verification — does NOT change invoice.paidAmount until verified by treasurer!
      const [createdPayment] = await tx
        .insert(payments)
        .values({
          tenantId,
          studentId: d.studentId,
          receiptNumber,
          method: 'manual_transfer',
          amount: d.amount,
          paymentDate: d.paymentDate,
          proofReference: d.proofReference.trim(),
          proofFileName: validatedFile.cleanFileName,
          proofFileMime: validatedFile.mimeType,
          proofFileSize: validatedFile.sizeBytes,
          proofFileData: validatedFile.normalizedBase64,
          payerNote: d.payerNote.trim(),
          status: 'pending_verification',
          recordedByUserId: req.dbUser!.id,
        })
        .returning();

      await tx.insert(paymentAllocations).values({
        tenantId,
        paymentId: createdPayment.id,
        invoiceId: inv.id,
        allocatedAmount: d.amount,
      });

      return { createdPayment, invoiceNumber: inv.invoiceNumber };
    });

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'PARENT_PROOF_SUBMITTED',
      entityType: 'payment',
      entityId: String(result.createdPayment.id),
      metadata: {
        receiptNumber,
        invoiceNumber: result.invoiceNumber,
        amount: d.amount,
        proofFileMime: validatedFile.mimeType,
        proofFileSize: validatedFile.sizeBytes,
      },
    });

    const { proofFileData: _omit, ...safePayment } = result.createdPayment;
    res.status(201).json({
      payment: { ...safePayment, hasProofFile: true },
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Submit parent proof failed:', err);
    res.status(500).json({ error: 'Gagal mengirim bukti transfer manual.' });
  }
});
