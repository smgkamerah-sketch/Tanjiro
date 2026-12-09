import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { apiFetch } from '../../lib/api';
import { FeedbackBanner } from '../../components/FeedbackBanner';
import { formatDateTimeID } from '../../lib/format';
import { Shield, UserPlus } from 'lucide-react';

interface MembershipRow {
  id: number;
  userId: number;
  email: string;
  displayName: string;
  isPendingInvite: boolean;
  role: string;
  roleDisplayName: string;
  label: string;
  isActive: boolean;
  isCurrentSession: boolean;
  employeeId: number | null;
  studentId: number | null;
  guardianId: number | null;
  linkedEntityName: string | null;
  createdAt: string;
}

interface MembershipsResponse {
  memberships: MembershipRow[];
  pagination?: { page: number; limit: number; total: number; totalPages: number };
  employees: Array<{ id: number; fullName: string; position: string }>;
  students: Array<{ id: number; fullName: string; nis: string }>;
  guardians: Array<{ id: number; fullName: string; email: string }>;
}

const ROLE_OPTIONS = [
  { value: 'teacher', label: 'Guru / Wali Kelas' },
  { value: 'treasurer', label: 'Bendahara' },
  { value: 'tu_staff', label: 'Staf Tata Usaha (TU)' },
  { value: 'distribution_officer', label: 'Petugas Distribusi' },
  { value: 'principal', label: 'Kepala Sekolah' },
  { value: 'school_admin', label: 'Admin Sekolah' },
  { value: 'parent', label: 'Wali Murid' },
  { value: 'student', label: 'Siswa' },
] as const;

export const MembershipsSection: React.FC<{ membershipId: number }> = ({ membershipId }) => {
  const [data, setData] = useState<MembershipsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    email: '',
    displayName: '',
    role: 'teacher' as (typeof ROLE_OPTIONS)[number]['value'],
    label: '',
    employeeId: '',
    studentId: '',
    guardianId: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<MembershipsResponse>(`/api/school/memberships?page=${page}&limit=25`, {
        membershipId,
      });
      setData(res);
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat daftar keanggotaan.' });
    } finally {
      setLoading(false);
    }
  }, [membershipId, page]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch('/api/school/memberships', {
        method: 'POST',
        membershipId,
        body: {
          email: form.email.trim(),
          displayName: form.displayName.trim() || undefined,
          role: form.role,
          label: form.label.trim() || undefined,
          employeeId: form.employeeId ? Number(form.employeeId) : null,
          studentId: form.studentId ? Number(form.studentId) : null,
          guardianId: form.guardianId ? Number(form.guardianId) : null,
        },
      });
      setFeedback({
        type: 'ok',
        text: `Undangan akses untuk ${form.email.trim()} berhasil ditambahkan. Akses langsung aktif saat pengguna masuk dengan Google.`,
      });
      setForm({
        email: '',
        displayName: '',
        role: 'teacher',
        label: '',
        employeeId: '',
        studentId: '',
        guardianId: '',
      });
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengundang pengguna.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (row: MembershipRow) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/school/memberships/${row.id}`, {
        method: 'PATCH',
        membershipId,
        body: { isActive: !row.isActive },
      });
      setFeedback({
        type: 'ok',
        text: `Akses ${row.email} (${row.roleDisplayName}) berhasil ${row.isActive ? 'dinonaktifkan' : 'diaktifkan kembali'}.`,
      });
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memperbarui status akses.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <FeedbackBanner
        type={feedback?.type ?? 'ok'}
        text={feedback?.text ?? null}
        onRetry={feedback?.type === 'err' && !data ? loadData : undefined}
      />

      {/* Invite / Assign School Role Form */}
      <form onSubmit={handleInvite} className="rounded-xl border border-[#E3EAF2] bg-white p-6 space-y-4">
        <div className="flex items-start gap-3">
          <UserPlus className="h-5 w-5 text-[#1B7A9E] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-semibold text-[#172438]">Undang & Kelola Akses Pengguna Sekolah</h2>
            <p className="text-xs text-[#55657B] mt-0.5">
              Tambahkan alamat email akun Google ke peran sekolah ini. Pengguna yang belum pernah masuk akan otomatis menerima aksesnya saat login pertama kali.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-[#324358] mb-1">Email Akun Google</label>
            <input
              required
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="nama.guru@sekolah.sch.id"
              className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#324358] mb-1">Nama Tampilan (Opsional)</label>
            <input
              value={form.displayName}
              onChange={(e) => setForm({ ...form, displayName: e.target.value })}
              placeholder="Contoh: Ibu Rina Kusuma"
              className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#324358] mb-1">Peran Sekolah</label>
            <select
              value={form.role}
              onChange={(e) =>
                setForm({
                  ...form,
                  role: e.target.value as (typeof ROLE_OPTIONS)[number]['value'],
                  employeeId: '',
                  studentId: '',
                  guardianId: '',
                })
              }
              className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
            >
              {ROLE_OPTIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          {['teacher', 'tu_staff', 'treasurer', 'principal', 'distribution_officer'].includes(form.role) && data && (
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">
                Hubungkan Data Pegawai {form.role === 'teacher' ? '(Wajib untuk Portal Guru)' : '(Opsional)'}
              </label>
              <select
                required={form.role === 'teacher'}
                value={form.employeeId}
                onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
              >
                <option value="">-- Pilih Pegawai --</option>
                {data.employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.fullName} ({emp.position})
                  </option>
                ))}
              </select>
            </div>
          )}

          {form.role === 'student' && data && (
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Hubungkan Profil Siswa</label>
              <select
                required
                value={form.studentId}
                onChange={(e) => setForm({ ...form, studentId: e.target.value })}
                className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
              >
                <option value="">-- Pilih Siswa --</option>
                {data.students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName} (NIS {st.nis})
                  </option>
                ))}
              </select>
            </div>
          )}

          {form.role === 'parent' && data && (
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Hubungkan Data Wali Murid</label>
              <select
                required
                value={form.guardianId}
                onChange={(e) => setForm({ ...form, guardianId: e.target.value })}
                className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
              >
                <option value="">-- Pilih Wali Murid --</option>
                {data.guardians.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.fullName} ({g.email})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#324358] mb-1">Label Tampilan (Opsional)</label>
            <input
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
              placeholder="Contoh: Bendahara SPP"
              className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-[#EEF2F7]">
          <motion.button
            type="submit"
            whileTap={{ scale: 0.98 }}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B7A9E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#14617F] disabled:opacity-50"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {submitting ? 'Menyimpan...' : 'Tambahkan Keanggotaan'}
          </motion.button>
        </div>
      </form>

      {/* Active & Inactive Memberships Table */}
      <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#EEF2F7]">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#1B7A9E]" />
            <h3 className="text-sm font-semibold text-[#172438]">
              Daftar Anggota & Peran Sekolah ({data?.pagination?.total ?? data?.memberships.length ?? 0})
            </h3>
          </div>
        </div>

        {loading && <div className="h-40 animate-pulse bg-[#FAFCFE]" />}

        {!loading && data && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] text-xs font-semibold text-[#55657B]">
                  <tr>
                    <th className="px-5 py-3">Pengguna & Email</th>
                    <th className="px-5 py-3">Peran & Label</th>
                    <th className="px-5 py-3">Relasi Entitas</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F7]">
                  {data.memberships.map((row) => (
                    <tr key={row.id} className="hover:bg-[#FAFCFE]">
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-[#172438]">{row.displayName}</p>
                        <p className="font-mono text-xs text-[#64748B]">{row.email}</p>
                        {row.isPendingInvite && (
                          <p className="text-[11px] text-[#B86B11] mt-0.5">Menunggu login Google pertama</p>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-[#172438] text-xs">{row.roleDisplayName}</p>
                        <p className="text-xs text-[#55657B]">{row.label}</p>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-[#4B5B70]">
                        {row.linkedEntityName ?? '-'}
                        <p className="font-mono text-[11px] text-[#8B9BB0] mt-0.5">
                          Ditambahkan {formatDateTimeID(row.createdAt)}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-xs font-semibold">
                        <span className={row.isActive ? 'text-[#1E8255]' : 'text-[#94A3B8]'}>
                          {row.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        {row.isCurrentSession ? (
                          <span className="text-xs text-[#64748B]">Sesi Anda</span>
                        ) : (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleToggleActive(row)}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                              row.isActive
                                ? 'border-[#F2C6CB] bg-white text-[#C43E4B] hover:bg-[#FDF2F3]'
                                : 'border-[#CBE2EC] bg-[#EAF5F9] text-[#135D7A] hover:bg-[#DCEFF7]'
                            }`}
                          >
                            {row.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {data.pagination && data.pagination.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-[#EEF2F7] px-5 py-3 text-xs text-[#55657B]">
                <span>
                  Halaman {data.pagination.page} dari {data.pagination.totalPages} ({data.pagination.total} anggota)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-[#D4DFEC] px-3 py-1 disabled:opacity-40"
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    disabled={page >= data.pagination.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded-lg border border-[#D4DFEC] px-3 py-1 disabled:opacity-40"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
