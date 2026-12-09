export type AppRole =
  | 'saas_owner'
  | 'school_admin'
  | 'principal'
  | 'tu_staff'
  | 'treasurer'
  | 'distribution_officer'
  | 'teacher'
  | 'student'
  | 'parent';

export type Permission =
  | 'owner:manage'
  | 'dashboard:view'
  | 'master:read'
  | 'master:write'
  | 'students:read'
  | 'students:write'
  | 'students:restricted_read'
  | 'employees:read'
  | 'employees:write'
  | 'distribution:read'
  | 'distribution:write'
  | 'billing:read'
  | 'billing:generate'
  | 'billing:verify_payment'
  | 'billing:reverse_payment'
  | 'communications:read'
  | 'communications:send'
  | 'reports:read'
  | 'audit:read'
  | 'settings:write'
  | 'teacher:portal'
  | 'student:portal'
  | 'parent:portal';

/**
 * Strict PDD §02 Access Matrix:
 * - SaaS Owner: platform management ONLY; NO unrestricted access to child PII.
 * - School Admin: admin & master data; NOT allowed to verify/reverse payments or modify grades.
 * - Principal: executive reports & read-only oversight + restricted student notes.
 * - TU Staff: student/guardian/employee administration & announcements.
 * - Treasurer: billing, manual payment recording, verification, rejection, reversal, reminders, financial reports.
 * - Distribution Officer: books & uniforms inventory, allocations, handovers.
 * - Teacher: strictly scoped to assigned classes/subjects.
 * - Student: strictly scoped to own student record.
 * - Parent: strictly scoped to school-verified linked children.
 */
export const ROLE_PERMISSIONS: Record<AppRole, Permission[]> = {
  saas_owner: ['owner:manage', 'audit:read'],
  school_admin: [
    'dashboard:view',
    'master:read',
    'master:write',
    'students:read',
    'students:write',
    'employees:read',
    'employees:write',
    'distribution:read',
    'billing:read',
    'communications:read',
    'communications:send',
    'reports:read',
    'audit:read',
    'settings:write',
  ],
  principal: [
    'dashboard:view',
    'master:read',
    'students:read',
    'students:restricted_read',
    'employees:read',
    'distribution:read',
    'billing:read',
    'communications:read',
    'communications:send',
    'reports:read',
    'audit:read',
  ],
  tu_staff: [
    'dashboard:view',
    'master:read',
    'master:write',
    'students:read',
    'students:write',
    'employees:read',
    'employees:write',
    'distribution:read',
    'communications:read',
    'communications:send',
  ],
  treasurer: [
    'dashboard:view',
    'master:read',
    'students:read',
    'billing:read',
    'billing:generate',
    'billing:verify_payment',
    'billing:reverse_payment',
    'communications:read',
    'communications:send',
    'reports:read',
    'audit:read',
  ],
  distribution_officer: [
    'dashboard:view',
    'master:read',
    'students:read',
    'distribution:read',
    'distribution:write',
    'communications:read',
    'communications:send',
  ],
  teacher: ['teacher:portal', 'communications:read'],
  student: ['student:portal', 'communications:read'],
  parent: ['parent:portal', 'communications:read'],
};

export function hasPermission(role: string, permission: Permission, customPermissions: string[] = []): boolean {
  const base = ROLE_PERMISSIONS[role as AppRole] ?? [];
  return base.includes(permission) || customPermissions.includes(permission);
}

/**
 * PDD §06 Invoice Status Rules:
 * - cancelled: dibatalkan sah
 * - paid: saldo nol (paidAmount >= netAmount)
 * - overdue: saldo positif setelah jatuh tempo (termasuk cicilan!)
 * - partial: dibayar sebagian dan belum lewat tempo
 * - unpaid: belum dibayar dan belum lewat tempo
 */
export function computeInvoiceStatus(params: {
  netAmount: number;
  paidAmount: number;
  dueDate: string;
  currentStatus?: string;
}): 'unpaid' | 'partial' | 'paid' | 'overdue' | 'cancelled' {
  if (params.currentStatus === 'cancelled') {
    return 'cancelled';
  }
  const balance = Math.max(0, params.netAmount - params.paidAmount);
  if (balance === 0) {
    return 'paid';
  }
  const todayStr = new Date().toISOString().slice(0, 10);
  if (todayStr > params.dueDate) {
    return 'overdue';
  }
  if (params.paidAmount > 0) {
    return 'partial';
  }
  return 'unpaid';
}

export function getPortalFromRole(role: string): 'owner' | 'backoffice' | 'teacher' | 'student' | 'parent' {
  if (role === 'saas_owner') return 'owner';
  if (role === 'teacher') return 'teacher';
  if (role === 'student') return 'student';
  if (role === 'parent') return 'parent';
  return 'backoffice';
}

export function getRoleDisplayName(role: string): string {
  const map: Record<string, string> = {
    saas_owner: 'Owner SaaS',
    school_admin: 'Admin Sekolah',
    principal: 'Kepala Sekolah',
    tu_staff: 'Tata Usaha (TU)',
    treasurer: 'Bendahara',
    distribution_officer: 'Petugas Distribusi',
    teacher: 'Guru / Wali Kelas',
    student: 'Siswa',
    parent: 'Wali Murid',
  };
  return map[role] ?? role;
}
