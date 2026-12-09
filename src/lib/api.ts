import { auth } from './firebase';

export interface MembershipInfo {
  id: number;
  tenantId: number | null;
  tenantName: string | null;
  tenantSlug: string | null;
  tenantJenjang: string | null;
  tenantStatus: string | null;
  role: string;
  roleDisplayName: string;
  portal: 'owner' | 'backoffice' | 'teacher' | 'student' | 'parent';
  label: string;
  employeeId: number | null;
  studentId: number | null;
  guardianId: number | null;
}

export interface SessionPayload {
  user: {
    id: number;
    uid: string;
    email: string;
    displayName: string;
  };
  memberships: MembershipInfo[];
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    membershipId?: number | null;
  } = {}
): Promise<T> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new ApiError('Anda belum masuk. Silakan login dengan akun Google.', 401);
  }

  // Always retrieve a fresh Firebase ID token in memory (never stored in localStorage)
  const idToken = await currentUser.getIdToken();

  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.membershipId) {
    headers['X-Membership-Id'] = String(options.membershipId);
  }

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data?.error || `Permintaan gagal (${res.status})`, res.status);
  }
  return data as T;
}

export async function apiFetchBlob(
  path: string,
  options: {
    membershipId?: number | null;
  } = {}
): Promise<{ blob: Blob; contentType: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new ApiError('Anda belum masuk. Silakan login dengan akun Google.', 401);
  }

  const idToken = await currentUser.getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
  };
  if (options.membershipId) {
    headers['X-Membership-Id'] = String(options.membershipId);
  }

  const res = await fetch(path, { method: 'GET', headers });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new ApiError(errData?.error || `Gagal memuat berkas (${res.status})`, res.status);
  }

  const blob = await res.blob();
  return {
    blob,
    contentType: res.headers.get('content-type') || blob.type || 'application/octet-stream',
  };
}

