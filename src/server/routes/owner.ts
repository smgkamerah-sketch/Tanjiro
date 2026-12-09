import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  tenants,
  plans,
  subscriptions,
  subscriptionInvoices,
  students,
  schoolProfiles,
  academicYears,
  semesters,
  tenantMemberships,
  supportTickets,
  auditLogs,
} from '../../db/schema.ts';
import { AuthRequest, requireAuth, requireMembership, writeAuditLog } from '../../middleware/auth.ts';
import { generateUniqueCode } from '../ids.ts';
import { and, desc, eq, sql } from 'drizzle-orm';

export const ownerRouter = Router();

ownerRouter.use(requireAuth, requireMembership('owner:manage', false));

ownerRouter.get('/overview', async (_req: AuthRequest, res) => {
  try {
    const [allTenants, allPlans, allSubs, allSubInvoices, studentCounts, tickets, recentAudit] = await Promise.all([
      db.select().from(tenants).orderBy(desc(tenants.createdAt)),
      db.select().from(plans).orderBy(plans.monthlyPrice),
      db.select().from(subscriptions),
      db.select().from(subscriptionInvoices).orderBy(desc(subscriptionInvoices.createdAt)),
      db
        .select({
          tenantId: students.tenantId,
          count: sql<number>`count(*)::int`,
        })
        .from(students)
        .where(eq(students.status, 'active'))
        .groupBy(students.tenantId),
      db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(30),
    ]);

    const countMap = new Map(studentCounts.map((r) => [r.tenantId, r.count]));
    const planMap = new Map(allPlans.map((p) => [p.id, p]));
    const subMap = new Map(allSubs.map((s) => [s.tenantId, s]));

    const enrichedTenants = allTenants.map((t) => {
      const sub = subMap.get(t.id);
      const plan = sub ? planMap.get(sub.planId) : undefined;
      return {
        ...t,
        activeStudentCount: countMap.get(t.id) ?? 0,
        subscription: sub ?? null,
        plan: plan ?? null,
      };
    });

    const verifiedRevenue = allSubInvoices
      .filter((inv) => inv.status === 'paid')
      .reduce((acc, inv) => acc + inv.amount, 0);

    const pendingVerificationCount = allSubInvoices.filter((inv) => inv.status === 'pending_verification').length;

    res.json({
      stats: {
        totalTenants: allTenants.length,
        activeTenants: allTenants.filter((t) => t.status === 'active').length,
        trialTenants: allTenants.filter((t) => t.status === 'trial').length,
        restrictedTenants: allTenants.filter((t) => ['grace_period', 'read_only', 'suspended'].includes(t.status)).length,
        totalStudentsAcrossPlatform: studentCounts.reduce((acc, r) => acc + r.count, 0),
        verifiedSubscriptionRevenue: verifiedRevenue,
        pendingVerificationInvoices: pendingVerificationCount,
        openSupportTickets: tickets.filter((t) => t.status !== 'resolved').length,
      },
      tenants: enrichedTenants,
      plans: allPlans,
      subscriptionInvoices: allSubInvoices.map((inv) => ({
        ...inv,
        tenantName: allTenants.find((t) => t.id === inv.tenantId)?.name ?? 'Sekolah',
      })),
      supportTickets: tickets.map((tk) => ({
        ...tk,
        tenantName: allTenants.find((t) => t.id === tk.tenantId)?.name ?? 'Sekolah',
      })),
      auditLogs: recentAudit,
    });
  } catch (err) {
    console.error('Owner overview failed:', err);
    res.status(500).json({ error: 'Gagal memuat ringkasan platform SaaS.' });
  }
});

const createTenantSchema = z.object({
  name: z.string().min(3).max(120),
  slug: z
    .string()
    .min(3)
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'Slug hanya boleh huruf kecil, angka, dan tanda hubung'),
  jenjang: z.enum(['TK', 'SD', 'SMP', 'SMA', 'SMK']),
  npsn: z.string().min(4).max(20),
  address: z.string().min(5).max(240),
  phone: z.string().min(6).max(30),
  email: z.string().email(),
  planId: z.number().int().positive(),
  billingCycle: z.enum(['monthly', 'yearly']).default('monthly'),
  startAsTrial: z.boolean().default(true),
  grantSelfAdmin: z.boolean().default(true),
});

ownerRouter.post('/tenants', async (req: AuthRequest, res) => {
  const parsed = createTenantSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data onboarding sekolah tidak valid.' });
  }

  const data = parsed.data;
  try {
    const existingSlug = await db.select().from(tenants).where(eq(tenants.slug, data.slug)).limit(1);
    if (existingSlug.length > 0) {
      return res.status(409).json({ error: `Slug "${data.slug}" sudah digunakan sekolah lain.` });
    }

    const [plan] = await db.select().from(plans).where(eq(plans.id, data.planId)).limit(1);
    if (!plan) {
      return res.status(404).json({ error: 'Paket langganan tidak ditemukan.' });
    }

    const status = data.startAsTrial ? 'trial' : 'active';
    const today = new Date();
    const startDateStr = today.toISOString().slice(0, 10);
    const endDate = new Date(today);
    endDate.setDate(endDate.getDate() + (data.startAsTrial ? 14 : data.billingCycle === 'yearly' ? 365 : 30));
    const endDateStr = endDate.toISOString().slice(0, 10);

    const [createdTenant] = await db
      .insert(tenants)
      .values({
        name: data.name,
        slug: data.slug,
        jenjang: data.jenjang,
        npsn: data.npsn,
        address: data.address,
        phone: data.phone,
        email: data.email,
        status,
      })
      .returning();

    const [sub] = await db
      .insert(subscriptions)
      .values({
        tenantId: createdTenant.id,
        planId: plan.id,
        billingCycle: data.billingCycle,
        status,
        trialEndsAt: data.startAsTrial ? endDateStr : null,
        currentPeriodStart: startDateStr,
        currentPeriodEnd: endDateStr,
      })
      .returning();

    await db.insert(schoolProfiles).values({
      tenantId: createdTenant.id,
      headmasterName: 'Belum Diatur',
      vision: `Layanan pendidikan berkualitas ${data.name}`,
      bankAccountInfo: 'Atur rekening manual sekolah di Master Data',
      receiptPrefix: `KWT-${data.slug.slice(0, 3).toUpperCase()}`,
    });

    const [ay] = await db
      .insert(academicYears)
      .values({
        tenantId: createdTenant.id,
        name: '2026/2027',
        startDate: '2026-07-13',
        endDate: '2027-06-19',
        isActive: true,
      })
      .returning();

    await db.insert(semesters).values({
      tenantId: createdTenant.id,
      academicYearId: ay.id,
      name: 'Ganjil',
      isActive: true,
    });

    // Generate initial manual subscription invoice
    const amount = data.billingCycle === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
    await db.insert(subscriptionInvoices).values({
      subscriptionId: sub.id,
      tenantId: createdTenant.id,
      invoiceNumber: generateUniqueCode('SUB'),
      periodLabel: data.startAsTrial ? 'Aktivasi Pasca Trial (14 Hari)' : `Langganan ${plan.name}`,
      amount,
      dueDate: endDateStr,
      status: 'unpaid',
    });

    // Optionally add creator as Admin & Treasurer for immediate school onboarding configuration
    if (data.grantSelfAdmin && req.dbUser) {
      await db.insert(tenantMemberships).values([
        {
          userId: req.dbUser.id,
          tenantId: createdTenant.id,
          role: 'school_admin',
          label: `Admin Sekolah — ${createdTenant.name}`,
        },
        {
          userId: req.dbUser.id,
          tenantId: createdTenant.id,
          role: 'treasurer',
          label: `Bendahara — ${createdTenant.name}`,
        },
      ]);
    }

    await writeAuditLog({
      tenantId: createdTenant.id,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'TENANT_ONBOARDED',
      entityType: 'tenant',
      entityId: String(createdTenant.id),
      metadata: { slug: createdTenant.slug, planCode: plan.code, status },
    });

    res.status(201).json({ tenant: createdTenant, subscription: sub });
  } catch (err) {
    console.error('Create tenant failed:', err);
    res.status(500).json({ error: 'Gagal membuat tenant sekolah baru.' });
  }
});

const updateTenantStatusSchema = z.object({
  status: z.enum(['trial', 'active', 'grace_period', 'read_only', 'suspended']),
  planId: z.number().int().positive().optional(),
  gracePeriodDays: z.number().int().min(0).max(60).optional(),
  reason: z.string().min(3).max(240),
});

ownerRouter.patch('/tenants/:id/status', async (req: AuthRequest, res) => {
  const tenantId = Number(req.params.id);
  if (!Number.isInteger(tenantId) || tenantId <= 0) {
    return res.status(400).json({ error: 'ID tenant tidak valid.' });
  }
  const parsed = updateTenantStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Status atau alasan tidak valid.' });
  }

  try {
    const [existing] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Tenant tidak ditemukan.' });
    }

    await db
      .update(tenants)
      .set({
        status: parsed.data.status,
        gracePeriodDays: parsed.data.gracePeriodDays ?? existing.gracePeriodDays,
        updatedAt: new Date(),
      })
      .where(eq(tenants.id, tenantId));

    const updateSubPayload: { status: string; updatedAt: Date; planId?: number } = {
      status: parsed.data.status,
      updatedAt: new Date(),
    };
    if (parsed.data.planId) {
      updateSubPayload.planId = parsed.data.planId;
    }

    await db.update(subscriptions).set(updateSubPayload).where(eq(subscriptions.tenantId, tenantId));

    await writeAuditLog({
      tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'TENANT_STATUS_UPDATED',
      entityType: 'tenant',
      entityId: String(tenantId),
      reason: parsed.data.reason,
      metadata: { previousStatus: existing.status, newStatus: parsed.data.status },
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Update tenant status failed:', err);
    res.status(500).json({ error: 'Gagal memperbarui status tenant.' });
  }
});

const verifySubInvoiceSchema = z.object({
  decision: z.enum(['verify', 'reject']),
  reason: z.string().max(240).optional(),
});

ownerRouter.post('/subscription-invoices/:id/review', async (req: AuthRequest, res) => {
  const invoiceId = Number(req.params.id);
  if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
    return res.status(400).json({ error: 'ID invoice subscription tidak valid.' });
  }
  const parsed = verifySubInvoiceSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Keputusan verifikasi tidak valid.' });
  }

  if (parsed.data.decision === 'reject' && (!parsed.data.reason || parsed.data.reason.trim().length < 5)) {
    return res.status(400).json({ error: 'Penolakan bukti wajib disertai alasan minimal 5 karakter.' });
  }

  try {
    const [inv] = await db
      .select()
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.id, invoiceId))
      .limit(1);
    if (!inv) {
      return res.status(404).json({ error: 'Invoice subscription tidak ditemukan.' });
    }

    if (parsed.data.decision === 'verify') {
      await db
        .update(subscriptionInvoices)
        .set({
          status: 'paid',
          verifiedByUserId: req.dbUser!.id,
          verifiedAt: new Date(),
          rejectionReason: null,
        })
        .where(eq(subscriptionInvoices.id, invoiceId));

      await db
        .update(tenants)
        .set({ status: 'active', updatedAt: new Date() })
        .where(eq(tenants.id, inv.tenantId));

      await db
        .update(subscriptions)
        .set({ status: 'active', updatedAt: new Date() })
        .where(eq(subscriptions.id, inv.subscriptionId));
    } else {
      await db
        .update(subscriptionInvoices)
        .set({
          status: 'rejected',
          rejectionReason: parsed.data.reason!.trim(),
        })
        .where(eq(subscriptionInvoices.id, invoiceId));
    }

    await writeAuditLog({
      tenantId: inv.tenantId,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: parsed.data.decision === 'verify' ? 'SUBSCRIPTION_PAYMENT_VERIFIED' : 'SUBSCRIPTION_PAYMENT_REJECTED',
      entityType: 'subscription_invoice',
      entityId: String(inv.id),
      reason: parsed.data.reason ?? 'Verifikasi manual transfer subscription',
      metadata: { invoiceNumber: inv.invoiceNumber, amount: inv.amount },
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Review subscription invoice failed:', err);
    res.status(500).json({ error: 'Gagal memproses verifikasi invoice langganan.' });
  }
});

const updatePlanFeaturesSchema = z.object({
  maxStudents: z.number().int().min(10).max(50000),
  features: z.object({
    billing: z.boolean(),
    distribution: z.boolean(),
    parentPortal: z.boolean(),
    attendance: z.boolean(),
    academics: z.boolean(),
    cbt: z.boolean(),
    ppdb: z.boolean(),
  }),
});

ownerRouter.patch('/plans/:id', async (req: AuthRequest, res) => {
  const planId = Number(req.params.id);
  if (!Number.isInteger(planId) || planId <= 0) {
    return res.status(400).json({ error: 'ID paket tidak valid.' });
  }
  const parsed = updatePlanFeaturesSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Konfigurasi paket tidak valid.' });
  }

  try {
    await db
      .update(plans)
      .set({
        maxStudents: parsed.data.maxStudents,
        features: parsed.data.features,
      })
      .where(eq(plans.id, planId));

    await writeAuditLog({
      tenantId: null,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      actorRole: req.membership!.role,
      action: 'PLAN_FEATURES_UPDATED',
      entityType: 'plan',
      entityId: String(planId),
      metadata: parsed.data,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Update plan failed:', err);
    res.status(500).json({ error: 'Gagal memperbarui fitur paket.' });
  }
});

const replyTicketSchema = z.object({
  status: z.enum(['open', 'in_progress', 'resolved']),
  ownerReply: z.string().min(3).max(1000),
});

ownerRouter.patch('/support-tickets/:id', async (req: AuthRequest, res) => {
  const ticketId = Number(req.params.id);
  if (!Number.isInteger(ticketId) || ticketId <= 0) {
    return res.status(400).json({ error: 'ID tiket tidak valid.' });
  }
  const parsed = replyTicketSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Balasan dukungan wajib diisi.' });
  }

  try {
    const [existing] = await db.select().from(supportTickets).where(eq(supportTickets.id, ticketId)).limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Tiket dukungan tidak ditemukan.' });
    }

    await db
      .update(supportTickets)
      .set({
        status: parsed.data.status,
        ownerReply: parsed.data.ownerReply,
        updatedAt: new Date(),
      })
      .where(and(eq(supportTickets.id, ticketId)));

    res.json({ ok: true });
  } catch (err) {
    console.error('Reply support ticket failed:', err);
    res.status(500).json({ error: 'Gagal menyimpan balasan tiket.' });
  }
});
