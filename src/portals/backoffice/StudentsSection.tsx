import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import {
  DIST_STATUS_META,
  exportToCsv,
  formatDateID,
  formatRupiah,
  INVOICE_STATUS_META,
} from '../../lib/format';
import { Download, Eye, Plus, Search, X } from 'lucide-react';

interface StudentRow {
  id: number;
  nis: string;
  nisn: string;
  fullName: string;
  gender: string;
  birthDate: string;
  address: string;
  status: string;
  achievements: string[];
  restrictedNote: string | null;
  activeClass: { id: number; name: string; gradeLevel: string } | null;
  guardians: Array<{
    id: number;
    relationship: string;
    verifiedAt: string | null;
    guardian: { id: number; fullName: string; phone: string; email: string } | null;
  }>;
  totalArrears: number;
}

interface Student360 {
  student: StudentRow & { canViewRestrictedNote: boolean };
  enrollments: Array<{ id: number; academicYearName: string; className: string; status: string }>;
  guardians: StudentRow['guardians'];
  invoices: Array<{
    id: number;
    invoiceNumber: string;
    title: string;
    periodMonth: string;
    netAmount: number;
    paidAmount: number;
    balance: number;
    liveStatus: string;
  }>;
  distributions: Array<{
    id: number;
    allocatedQty: number;
    takenQty: number;
    status: string;
    item: { name: string; sizeVariant: string } | null;
  }>;
}

interface StudentsSectionProps {
  membershipId: number;
  canWrite: boolean;
}

export const StudentsSection: React.FC<StudentsSectionProps> = ({ membershipId, canWrite }) => {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [classes, setClasses] = useState<Array<{ id: number; name: string; gradeLevel: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    nis: '',
    nisn: '',
    fullName: '',
    gender: 'L' as 'L' | 'P',
    birthDate: '2018-05-10',
    address: '',
    classId: 0,
    guardianName: '',
    guardianRelation: 'Ayah' as 'Ayah' | 'Ibu' | 'Wali',
    guardianPhone: '',
    guardianEmail: '',
  });

  // Student 360 Drawer
  const [profile360, setProfile360] = useState<Student360 | null>(null);
  const [loading360, setLoading360] = useState(false);
  const [promoteClassId, setPromoteClassId] = useState<number>(0);
  const [promoteReason, setPromoteReason] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        students: StudentRow[];
        classes: Array<{ id: number; name: string; gradeLevel: string }>;
      }>('/api/school/students', { membershipId });
      setStudents(res.students);
      setClasses(res.classes);
      if (res.classes.length > 0 && form.classId === 0) {
        setForm((p) => ({ ...p, classId: res.classes[0].id }));
        setPromoteClassId(res.classes[0].id);
      }
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal memuat data siswa.' });
    } finally {
      setLoading(false);
    }
  }, [membershipId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openStudent360 = async (studentId: number) => {
    setLoading360(true);
    try {
      const res = await apiFetch<Student360>(`/api/school/students/${studentId}`, { membershipId });
      setProfile360(res);
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal memuat profil siswa.' });
    } finally {
      setLoading360(false);
    }
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch('/api/school/students', {
        method: 'POST',
        membershipId,
        body: form,
      });
      setFeedback({ type: 'success', text: `Siswa "${form.fullName}" berhasil ditambahkan dengan relasi wali terverifikasi.` });
      setShowAdd(false);
      setForm((p) => ({ ...p, nis: '', nisn: '', fullName: '', address: '', guardianName: '', guardianPhone: '', guardianEmail: '' }));
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal menyimpan siswa.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleLifecycleAction = async (action: 'promote' | 'mutate' | 'graduate') => {
    if (!profile360) return;
    if (promoteReason.trim().length < 3) {
      setFeedback({ type: 'error', text: 'Tuliskan catatan/alasan perubahan kelas atau status siswa.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/school/students/${profile360.student.id}/lifecycle`, {
        method: 'POST',
        membershipId,
        body: {
          action,
          targetClassId: action === 'promote' ? promoteClassId : undefined,
          reason: promoteReason.trim(),
        },
      });
      setFeedback({
        type: 'success',
        text: 'Riwayat kelas siswa diperbarui. Seluruh riwayat enrollment dan tunggakan tetap tersimpan utuh.',
      });
      setPromoteReason('');
      await Promise.all([loadData(), openStudent360(profile360.student.id)]);
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengubah status siswa.' });
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = students.filter((s) => {
    const q = search.toLowerCase();
    const matchQ = !q || s.fullName.toLowerCase().includes(q) || s.nis.includes(q) || s.nisn.includes(q);
    const matchCls = !classFilter || String(s.activeClass?.id ?? '') === classFilter;
    return matchQ && matchCls;
  });

  const handleExport = () => {
    exportToCsv(
      'daftar-siswa-sekolahhub.csv',
      ['NIS', 'NISN', 'Nama Lengkap', 'L/P', 'Kelas Aktif', 'Wali Utama', 'Kontak Wali', 'Status', 'Total Sisa Tagihan'],
      filtered.map((s) => [
        s.nis,
        s.nisn,
        s.fullName,
        s.gender,
        s.activeClass?.name ?? '-',
        s.guardians[0]?.guardian?.fullName ?? '-',
        s.guardians[0]?.guardian?.phone ?? '-',
        s.status,
        s.totalArrears,
      ])
    );
  };

  if (loading) return <div className="h-64 rounded-xl border border-[#E3EAF2] bg-white animate-pulse" />;

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-[#BCE3D0] bg-[#F1FAF5] text-[#186A45]'
              : 'border-[#F2C6CB] bg-[#FDF2F3] text-[#A6313D]'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs font-semibold underline ml-4">
            Tutup
          </button>
        </div>
      )}

      {/* Search & Action Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E3EAF2] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-[#7C8B9E]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama siswa, NIS, NISN..."
              className="rounded-lg border border-[#D4DFEC] bg-[#FAFCFE] pl-8 pr-3 py-1.5 text-xs focus:border-[#1B7A9E] focus:bg-white focus:outline-none w-56"
            />
          </div>
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-1.5 text-xs font-medium text-[#172438]"
          >
            <option value="">Semua Kelas</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                Kelas {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFEC] bg-white px-3 py-1.5 text-xs font-medium text-[#172438] hover:bg-[#F3F6FA]"
          >
            <Download className="h-3.5 w-3.5" />
            Ekspor CSV
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B7A9E] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#14617F]"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Siswa
            </button>
          )}
        </div>
      </div>

      {/* Add Student Form */}
      {showAdd && canWrite && (
        <form onSubmit={handleCreateStudent} className="rounded-xl border border-[#E3EAF2] bg-white p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-[#EEF2F7] pb-3">
            <div>
              <h3 className="text-base font-semibold text-[#172438]">Pendaftaran Siswa & Relasi Wali</h3>
              <p className="text-xs text-[#55657B]">NIS wajib unik per sekolah dan otomatis tervalidasi terhadap kapasitas paket.</p>
            </div>
            <button type="button" onClick={() => setShowAdd(false)} className="text-xs text-[#55657B]">
              Tutup
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">NIS (Unik)</label>
              <input
                required
                value={form.nis}
                onChange={(e) => setForm({ ...form, nis: e.target.value })}
                placeholder="260199"
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">NISN</label>
              <input
                required
                value={form.nisn}
                onChange={(e) => setForm({ ...form, nisn: e.target.value })}
                placeholder="0198810199"
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Nama Lengkap Siswa</label>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Kelas Penempatan</label>
              <select
                value={form.classId}
                onChange={(e) => setForm({ ...form, classId: Number(e.target.value) })}
                className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    Kelas {c.name} ({c.gradeLevel})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Jenis Kelamin</label>
              <select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value as 'L' | 'P' })}
                className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
              >
                <option value="L">Laki-laki</option>
                <option value="P">Perempuan</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Tanggal Lahir</label>
              <input
                required
                type="date"
                value={form.birthDate}
                onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#324358] mb-1">Alamat Domisili</label>
              <input
                required
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Nama Wali Murid</label>
              <input
                required
                value={form.guardianName}
                onChange={(e) => setForm({ ...form, guardianName: e.target.value })}
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Hubungan</label>
              <select
                value={form.guardianRelation}
                onChange={(e) => setForm({ ...form, guardianRelation: e.target.value as 'Ayah' | 'Ibu' | 'Wali' })}
                className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
              >
                <option value="Ayah">Ayah</option>
                <option value="Ibu">Ibu</option>
                <option value="Wali">Wali</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">No. HP Wali</label>
              <input
                required
                value={form.guardianPhone}
                onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })}
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Email Wali</label>
              <input
                required
                type="email"
                value={form.guardianEmail}
                onChange={(e) => setForm({ ...form, guardianEmail: e.target.value })}
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end pt-2 border-t border-[#EEF2F7]">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[#1B7A9E] px-5 py-2 text-sm font-medium text-white hover:bg-[#14617F] disabled:opacity-50"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Data Siswa'}
            </button>
          </div>
        </form>
      )}

      {/* Students Table */}
      <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] text-xs font-semibold text-[#55657B]">
              <tr>
                <th className="px-5 py-3">NIS / NISN</th>
                <th className="px-5 py-3">Nama Siswa</th>
                <th className="px-5 py-3">Kelas Aktif</th>
                <th className="px-5 py-3">Wali Terverifikasi</th>
                <th className="px-5 py-3 text-right">Sisa Tagihan</th>
                <th className="px-5 py-3 text-right">Profil 360°</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F7]">
              {filtered.map((s) => (
                <tr key={s.id} className="hover:bg-[#FAFCFE]">
                  <td className="px-5 py-3.5 font-mono text-xs">
                    <p className="font-semibold text-[#172438]">{s.nis}</p>
                    <p className="text-[#64748B]">{s.nisn}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    <p className="font-medium text-[#172438]">{s.fullName}</p>
                    <p className="text-xs text-[#64748B]">
                      {s.gender === 'L' ? 'Laki-laki' : 'Perempuan'} · Status: {s.status}
                    </p>
                  </td>
                  <td className="px-5 py-3.5 text-[#324358] font-medium">
                    {s.activeClass ? `Kelas ${s.activeClass.name}` : '-'}
                  </td>
                  <td className="px-5 py-3.5 text-xs text-[#4B5B70]">
                    {s.guardians[0]?.guardian ? (
                      <>
                        <p className="font-medium text-[#172438]">{s.guardians[0].guardian.fullName}</p>
                        <p>{s.guardians[0].guardian.phone}</p>
                      </>
                    ) : (
                      '-'
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono tabular-nums font-medium">
                    <span className={s.totalArrears > 0 ? 'text-[#C43E4B]' : 'text-[#1E8255]'}>
                      {formatRupiah(s.totalArrears)}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => openStudent360(s.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D4DFEC] bg-white px-3 py-1.5 text-xs font-medium text-[#1B7A9E] hover:bg-[#EAF5F9]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Detail 360°
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Student 360° Profile Modal */}
      {(profile360 || loading360) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172438]/40 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-[#E3EAF2] bg-white p-6 shadow-lg">
            {loading360 || !profile360 ? (
              <div className="h-48 animate-pulse rounded-lg bg-[#F3F6FA]" />
            ) : (
              <div className="space-y-6">
                <div className="flex items-start justify-between border-b border-[#EEF2F7] pb-4">
                  <div>
                    <p className="text-xs font-medium text-[#1B7A9E]">Student 360° Profile</p>
                    <h3 className="mt-0.5 text-xl font-bold text-[#172438]">{profile360.student.fullName}</h3>
                    <p className="mt-1 text-xs text-[#55657B] font-mono">
                      NIS {profile360.student.nis} · NISN {profile360.student.nisn} · Lahir {formatDateID(profile360.student.birthDate)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setProfile360(null)}
                    className="rounded-md p-1.5 text-[#55657B] hover:bg-[#F3F6FA]"
                    aria-label="Tutup profil"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {/* Restricted Note (Visible ONLY to roles with students:restricted_read like Kepala Sekolah) */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-sm">
                  <div>
                    <p className="text-xs font-semibold text-[#55657B]">Alamat & Kontak Wali Terverifikasi</p>
                    <p className="mt-1 text-[#324358]">{profile360.student.address}</p>
                    <div className="mt-2 space-y-1 text-xs text-[#4B5B70]">
                      {profile360.guardians.map((g) => (
                        <p key={g.id}>
                          <strong>{g.guardian?.fullName}</strong> ({g.relationship}) · {g.guardian?.phone}
                        </p>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#55657B]">Prestasi & Catatan Akses Terbatas</p>
                    {profile360.student.achievements.length > 0 ? (
                      <ul className="mt-1 list-disc list-inside text-xs text-[#1E8255] space-y-1">
                        {profile360.student.achievements.map((a, idx) => (
                          <li key={idx}>{a}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1 text-xs text-[#64748B]">Belum ada catatan prestasi.</p>
                    )}
                    <div className="mt-3 text-xs">
                      <span className="font-semibold text-[#324358]">Catatan Terbatas: </span>
                      {profile360.student.canViewRestrictedNote ? (
                        <span className="text-[#4B5B70]">
                          {profile360.student.restrictedNote || 'Tidak ada catatan khusus.'}
                        </span>
                      ) : (
                        <span className="text-[#8B9BB0]">
                          Terkunci (hanya dapat dilihat oleh Kepala Sekolah)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Enrollment History */}
                <div className="border-t border-[#EEF2F7] pt-4">
                  <h4 className="text-xs font-semibold text-[#324358] mb-2">Riwayat Kelas (Enrollment)</h4>
                  <div className="divide-y divide-[#EEF2F7] text-xs">
                    {profile360.enrollments.map((e) => (
                      <div key={e.id} className="flex items-center justify-between py-2">
                        <span className="font-medium text-[#172438]">
                          Tahun Ajaran {e.academicYearName} — Kelas {e.className}
                        </span>
                        <span className="text-[#55657B]">{e.status}</span>
                      </div>
                    ))}
                  </div>

                  {canWrite && profile360.student.status === 'active' && (
                    <div className="mt-3 rounded-lg bg-[#FAFCFE] border border-[#E8EEF5] p-3 space-y-2">
                      <p className="text-xs font-semibold text-[#324358]">
                        Kenaikan Kelas / Mutasi / Kelulusan (Tunggakan tetap tercatat)
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={promoteClassId}
                          onChange={(e) => setPromoteClassId(Number(e.target.value))}
                          className="rounded-lg border border-[#D4DFEC] bg-white px-2.5 py-1.5 text-xs"
                        >
                          {classes.map((c) => (
                            <option key={c.id} value={c.id}>
                              Pindah / Naik ke Kelas {c.name}
                            </option>
                          ))}
                        </select>
                        <input
                          value={promoteReason}
                          onChange={(e) => setPromoteReason(e.target.value)}
                          placeholder="Catatan alasan (mis: Kenaikan kelas semester baru)"
                          className="flex-1 min-w-[200px] rounded-lg border border-[#D4DFEC] bg-white px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleLifecycleAction('promote')}
                          className="rounded-lg bg-[#1B7A9E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#14617F]"
                        >
                          Naik / Pindah Kelas
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Invoices & Distribution */}
                <div className="grid grid-cols-1 gap-6 border-t border-[#EEF2F7] pt-4 sm:grid-cols-2">
                  <div>
                    <h4 className="text-xs font-semibold text-[#324358] mb-2">Ringkasan Tagihan</h4>
                    <div className="divide-y divide-[#EEF2F7] text-xs">
                      {profile360.invoices.map((inv) => (
                        <div key={inv.id} className="flex items-center justify-between py-2">
                          <div>
                            <p className="font-medium text-[#172438]">{inv.title}</p>
                            <p className={INVOICE_STATUS_META[inv.liveStatus]?.colorClass ?? ''}>
                              {INVOICE_STATUS_META[inv.liveStatus]?.label ?? inv.liveStatus}
                            </p>
                          </div>
                          <span className="font-mono tabular-nums font-medium text-[#172438]">
                            Sisa {formatRupiah(inv.balance)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-[#324358] mb-2">Status Buku & Seragam</h4>
                    <div className="divide-y divide-[#EEF2F7] text-xs">
                      {profile360.distributions.length === 0 ? (
                        <p className="text-[#64748B] py-2">Belum ada alokasi barang.</p>
                      ) : (
                        profile360.distributions.map((d) => (
                          <div key={d.id} className="flex items-center justify-between py-2">
                            <div>
                              <p className="font-medium text-[#172438]">{d.item?.name}</p>
                              <p className={DIST_STATUS_META[d.status]?.colorClass ?? ''}>
                                {DIST_STATUS_META[d.status]?.label ?? d.status}
                              </p>
                            </div>
                            <span className="font-mono tabular-nums text-[#4B5B70]">
                              {d.takenQty}/{d.allocatedQty}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
