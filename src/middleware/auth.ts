import { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users, tenantMemberships, tenants, auditLogs } from '../db/schema.ts';
import { ensureSeeded, ensureUserMemberships } from '../db/seed.ts';
import { and, eq } from 'drizzle-orm';
import { hasPermission, Permission } from '../server/rbac.ts';

export interface ActiveMembership {
  id: number;
  userId: number;
  tenantId: number | null;
  role: string;
  label: string;
  customPermissions: string[];
  employeeId: number | null;
  studentId: number | null;
  guardianId: number | null;
  tenantStatus?: string | null;
  tenantName?: string | null;
  tenantSlug?: string | null;
}

export interface AuthRequest extends Request {
  firebaseUid?: string;
  dbUser?: {
    id: number;
    uid: string;
    email: string;
    displayName: string;
  };
  membership?: ActiveMembership;
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Sesi tidak valid. Silakan masuk dengan akun Google Anda.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Token autentikasi kosong.' });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    await ensureSeeded();

    const normalizedEmail = (decoded.email ?? `${decoded.uid}@user.local`).trim().toLowerCase();
    const displayName = decoded.name ?? normalizedEmail.split('@')[0];

    // Check if an existing user matches Firebase uid, or if a school_admin pre-invited this email
    const existingByUid = await db
      .select()
      .from(users)
      .where(eq(users.uid, decoded.uid))
      .limit(1);

    let userRow = existingByUid[0];

    if (userRow) {
      const [updated] = await db
        .update(users)
        .set({ email: normalizedEmail, displayName, lastLoginAt: new Date() })
        .where(eq(users.id, userRow.id))
        .returning();
      userRow = updated;
    } else {
      const pendingUid = `pending:${normalizedEmail}`;
      const existingInvited = await db
        .select()
        .from(users)
        .where(eq(users.uid, pendingUid))
        .limit(1);

      if (existingInvited.length > 0) {
        const [claimed] = await db
          .update(users)
          .set({ uid: decoded.uid, email: normalizedEmail, displayName, lastLoginAt: new Date() })
          .where(eq(users.id, existingInvited[0].id))
          .returning();
        userRow = claimed;
      } else {
        const [inserted] = await db
          .insert(users)
          .values({
            uid: decoded.uid,
            email: normalizedEmail,
            displayName,
            lastLoginAt: new Date(),
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: { email: normalizedEmail, displayName, lastLoginAt: new Date() },
          })
          .returning();
        userRow = inserted;
      }
    }

    // Security gate: only auto-provision multi-role demo memberships when explicitly enabled
    if (process.env.ENABLE_DEMO_PROVISIONING === 'true') {
      await ensureUserMemberships(userRow.id);
    }

    req.firebaseUid = decoded.uid;
    req.dbUser = {
      id: userRow.id,
      uid: userRow.uid,
      email: userRow.email,
      displayName: userRow.displayName,
    };

    next();
  } catch (err) {
    console.error('Auth verification failed:', err);
    return res.status(401).json({ error: 'Token sesi kedaluwarsa atau tidak sah. Silakan masuk kembali.' });
  }
};

export const requireMembership = (requiredPermission?: Permission, requireTenant = true, isWriteOperation = false) => {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.dbUser) {
      return res.status(401).json({ error: 'Autentikasi diperlukan.' });
    }

    const rawMembershipId = req.headers['x-membership-id'];
    const membershipId = Number(rawMembershipId);

    if (!rawMembershipId || !Number.isInteger(membershipId) || membershipId <= 0) {
      return res.status(400).json({ error: 'Konteks keanggotaan (X-Membership-Id) tidak valid.' });
    }

    try {
      const rows = await db
        .select({
          membership: tenantMemberships,
          tenant: tenants,
        })
        .from(tenantMemberships)
        .leftJoin(tenants, eq(tenantMemberships.tenantId, tenants.id))
        .where(
          and(
            eq(tenantMemberships.id, membershipId),
            eq(tenantMemberships.userId, req.dbUser.id),
            eq(tenantMemberships.isActive, true)
          )
        )
        .limit(1);

      if (rows.length === 0) {
        return res.status(403).json({
          error: 'Akses ditolak: keanggotaan tidak ditemukan atau bukan milik akun Anda.',
        });
      }

      const { membership, tenant } = rows[0];

      // Enforce tenant isolation when tenant-scoped resource is requested
      if (requireTenant) {
        if (!membership.tenantId || !tenant) {
          return res.status(403).json({
            error: 'Akses ditolak: Owner SaaS tidak memiliki akses langsung ke data operasional/anak sekolah.',
          });
        }
        if (tenant.status === 'suspended') {
          return res.status(403).json({
            error: 'Tenant sedang ditangguhkan (suspended). Hubungi pengelola SekolahHub untuk reaktivasi.',
          });
        }
        if (isWriteOperation && tenant.status === 'read_only') {
          return res.status(403).json({
            error: 'Tenant dalam mode baca-saja (read-only) karena masa berlangganan berakhir. Data lama tetap aman, silakan perpanjang paket.',
          });
        }
      }

      if (requiredPermission && !hasPermission(membership.role, requiredPermission, membership.customPermissions ?? [])) {
        return res.status(403).json({
          error: `Akses ditolak: peran "${membership.role}" tidak memiliki izin "${requiredPermission}".`,
        });
      }

      req.membership = {
        id: membership.id,
        userId: membership.userId,
        tenantId: membership.tenantId,
        role: membership.role,
        label: membership.label,
        customPermissions: membership.customPermissions ?? [],
        employeeId: membership.employeeId,
        studentId: membership.studentId,
        guardianId: membership.guardianId,
        tenantStatus: tenant?.status ?? null,
        tenantName: tenant?.name ?? null,
        tenantSlug: tenant?.slug ?? null,
      };

      next();
    } catch (err) {
      console.error('Membership resolution failed:', err);
      return res.status(500).json({ error: 'Gagal memverifikasi hak akses sesi.' });
    }
  };
};

export async function writeAuditLog(params: {
  tenantId: number | null;
  actorUserId: number;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  reason?: string | null;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      tenantId: params.tenantId,
      actorUserId: params.actorUserId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      reason: params.reason ?? null,
      metadata: params.metadata ?? {},
    });
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}
