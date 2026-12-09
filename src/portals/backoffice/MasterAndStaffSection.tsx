import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { apiFetch } from '../../lib/api';
import { FeedbackBanner } from '../../components/FeedbackBanner';
import { formatDateID } from '../../lib/format';
import { Pencil, Plus, Save } from 'lucide-react';

interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface MasterData {
  tenant: { name: string; jenjang: string; npsn: string; address: string; phone: string; email: string } | null;
  profile: {
    vision: string;
    headmasterName: string;
    operationalHours: string;
    bankAccountInfo: string;
    receiptPrefix: string;
  } | null;
  academicYears: Array<{ id: number; name: string; startDate: string; endDate: string; isActive: boolean }>;
  classes: Array<{ id: number; name: string; gradeLevel: string; roomName: string; capacity: number }>;
  subjects: Array<{ id: number; code: string; name: string; curriculum: string; gradeLevel: string }>;
}

interface EmployeesData {
  employees: Array<{
    id: number;
    nip: string;
    fullName: string;
    position: string;
    employmentStatus: string;
    phone: string;
    email: string;
    joinDate: string;
    assignments: Array<{
      id: number;
      className: string;
      subjectName: string;
      isHomeroom: boolean;
      scheduleLabel: string;
    }>;
  }>;
  pagination?: PageMeta;
  classes: Array<{ id: number; name: string }>;
  subjects: Array<{ id: number; name: string }>;
}

interface MasterAndStaffSectionProps {
  membershipId: number;
  mode: 'master' | 'employees';
  canWrite: boolean;
}

export const MasterAndStaffSection: React.FC<MasterAndStaffSectionProps> = ({ membershipId, mode, canWrite }) => {
  const [master, setMaster] = useState<MasterData | null>(null);
  const [empData, setEmpData] = useState<EmployeesData | null>(null);
  const [empPage, setEmpPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [profileForm, setProfileForm] = useState({
    vision: '',
    headmasterName: '',
    operationalHours: '',
    bankAccountInfo: '',
    receiptPrefix: 'KWT',
  });

  const [clsForm, setClsForm] = useState({ name: '', gradeLevel: '', roomName: '', capacity: 28 });
  const [editingClassId, setEditingClassId] = useState<number | null>(null);
  const [editClsForm, setEditClsForm] = useState({ name: '', gradeLevel: '', roomName: '', capacity: 28 });

  const [subForm, setSubForm] = useState({ code: '', name: '', curriculum: 'Kurikulum Merdeka', gradeLevel: '' });
  const [editingSubjectId, setEditingSubjectId] = useState<number | null>(null);
  const [editSubForm, setEditSubForm] = useState({ code: '', name: '', curriculum: 'Kurikulum Merdeka', gradeLevel: '' });

  const [empForm, setEmpForm] = useState({
    nip: '',
    fullName: '',
    position: 'Guru' as 'Guru' | 'Kepala Sekolah' | 'TU' | 'Bendahara' | 'Petugas Distribusi' | 'Caraka',
    employmentStatus: 'Tetap' as 'Tetap' | 'Kontrak' | 'Honorer',
    phone: '',
    email: '',
    joinDate: new Date().toISOString().slice(0, 10),
  });
  const [assignForm, setAssignForm] = useState({
    employeeId: 0,
    classId: 0,
    subjectId: 0,
    isHomeroom: false,
    scheduleLabel: 'Rabu, 10:00 - 11:30',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === 'master') {
        const res = await apiFetch<MasterData>('/api/school/master', { membershipId });
        setMaster(res);
        if (res.profile) {
          setProfileForm({
            vision: res.profile.vision,
            headmasterName: res.profile.headmasterName,
            operationalHours: res.profile.operationalHours,
            bankAccountInfo: res.profile.bankAccountInfo,
            receiptPrefix: res.profile.receiptPrefix,
          });
        }
      } else {
        const res = await apiFetch<EmployeesData>(`/api/school/employees?page=${empPage}&limit=25`, { membershipId });
        setEmpData(res);
        if (res.employees.length > 0 && assignForm.employeeId === 0) {
          setAssignForm((p) => ({
            ...p,
            employeeId: res.employees[0].id,
            classId: res.classes[0]?.id ?? 0,
            subjectId: res.subjects[0]?.id ?? 0,
          }));
        }
      }
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal memuat data.' });
    } finally {
      setLoading(false);
    }
  }, [membershipId, mode, empPage]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch('/api/school/master/profile', { method: 'PUT', membershipId, body: profileForm });
      setFeedback({ type: 'success', text: 'Profil sekolah dan info rekening transfer manual berhasil diperbarui.' });
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal menyimpan profil.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/school/master/classes', { method: 'POST', membershipId, body: clsForm });
      setFeedback({ type: 'success', text: `Kelas ${clsForm.name} berhasil ditambahkan.` });
      setClsForm({ name: '', gradeLevel: '', roomName: '', capacity: 28 });
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal tambah kelas.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/school/master/subjects', { method: 'POST', membershipId, body: subForm });
      setFeedback({ type: 'success', text: `Mata pelajaran ${subForm.name} berhasil ditambahkan.` });
      setSubForm({ code: '', name: '', curriculum: 'Kurikulum Merdeka', gradeLevel: '' });
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal tambah mapel.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClassId) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/school/master/classes/${editingClassId}`, {
        method: 'PATCH',
        membershipId,
        body: editClsForm,
      });
      setFeedback({ type: 'success', text: `Kelas ${editClsForm.name} berhasil diperbarui.` });
      setEditingClassId(null);
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal memperbarui kelas.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSubjectId) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/school/master/subjects/${editingSubjectId}`, {
        method: 'PATCH',
        membershipId,
        body: editSubForm,
      });
      setFeedback({ type: 'success', text: `Mata pelajaran ${editSubForm.name} berhasil diperbarui.` });
      setEditingSubjectId(null);
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal memperbarui mata pelajaran.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/school/employees', { method: 'POST', membershipId, body: empForm });
      setFeedback({ type: 'success', text: `Pegawai "${empForm.fullName}" berhasil ditambahkan.` });
      setEmpForm({
        nip: '',
        fullName: '',
        position: 'Guru',
        employmentStatus: 'Tetap',
        phone: '',
        email: '',
        joinDate: new Date().toISOString().slice(0, 10),
      });
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal tambah pegawai.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/school/assignments', { method: 'POST', membershipId, body: assignForm });
      setFeedback({ type: 'success', text: 'Penugasan mengajar guru berhasil ditambahkan.' });
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal simpan penugasan.' });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="h-64 rounded-xl border border-[#E3EAF2] bg-white animate-pulse" />;

  return (
    <div className="space-y-6">
      <FeedbackBanner
        type={feedback?.type === 'success' ? 'ok' : 'err'}
        text={feedback?.text ?? null}
        onRetry={feedback?.type === 'error' ? loadData : undefined}
      />

      {mode === 'master' && master && (
        <>
          {/* School Profile & Manual Bank Info */}
          <form onSubmit={handleSaveProfile} className="rounded-xl border border-[#E3EAF2] bg-white p-6 space-y-4">
            <div className="border-b border-[#EEF2F7] pb-3">
              <h2 className="text-base font-semibold text-[#172438]">
                Profil Sekolah & Info Rekening Transfer Manual
              </h2>
              <p className="text-xs text-[#55657B]">
                {master.tenant?.name} ({master.tenant?.jenjang}) · NPSN {master.tenant?.npsn} · Info rekening ditampilkan di Portal Wali.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#324358] mb-1">Kepala Sekolah</label>
                <input
                  disabled={!canWrite}
                  value={profileForm.headmasterName}
                  onChange={(e) => setProfileForm({ ...profileForm, headmasterName: e.target.value })}
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm disabled:bg-[#F7F9FC]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#324358] mb-1">Jam Operasional</label>
                <input
                  disabled={!canWrite}
                  value={profileForm.operationalHours}
                  onChange={(e) => setProfileForm({ ...profileForm, operationalHours: e.target.value })}
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm disabled:bg-[#F7F9FC]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#324358] mb-1">
                  Rekening Resmi Transfer Manual Sekolah (tampil di Portal Wali)
                </label>
                <input
                  disabled={!canWrite}
                  value={profileForm.bankAccountInfo}
                  onChange={(e) => setProfileForm({ ...profileForm, bankAccountInfo: e.target.value })}
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm disabled:bg-[#F7F9FC]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#324358] mb-1">Visi Sekolah</label>
                <input
                  disabled={!canWrite}
                  value={profileForm.vision}
                  onChange={(e) => setProfileForm({ ...profileForm, vision: e.target.value })}
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm disabled:bg-[#F7F9FC]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#324358] mb-1">Prefix Kuitansi</label>
                <input
                  disabled={!canWrite}
                  value={profileForm.receiptPrefix}
                  onChange={(e) => setProfileForm({ ...profileForm, receiptPrefix: e.target.value })}
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono disabled:bg-[#F7F9FC]"
                />
              </div>
            </div>
            {canWrite && (
              <div className="flex justify-end">
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.98 }}
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B7A9E] px-4 py-2 text-xs font-medium text-white hover:bg-[#14617F]"
                >
                  <Save className="h-3.5 w-3.5" />
                  Simpan Profil
                </motion.button>
              </div>
            )}
          </form>

          {/* Classes & Subjects side by side */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-[#E3EAF2] bg-white p-5 space-y-4">
              <h3 className="text-sm font-semibold text-[#172438]">Daftar Kelas & Ruang</h3>
              <div className="divide-y divide-[#EEF2F7] text-sm">
                {master.classes.map((c) => {
                  const isEditing = editingClassId === c.id;
                  return (
                    <div key={c.id} className="py-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-medium text-[#172438]">Kelas {c.name}</p>
                          <p className="text-xs text-[#64748B]">
                            {c.gradeLevel} · {c.roomName}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-xs text-[#55657B]">Kapasitas {c.capacity}</span>
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingClassId(null);
                                } else {
                                  setEditingClassId(c.id);
                                  setEditClsForm({
                                    name: c.name,
                                    gradeLevel: c.gradeLevel,
                                    roomName: c.roomName,
                                    capacity: c.capacity,
                                  });
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded border border-[#D4DFEC] bg-white px-2 py-1 text-[11px] font-medium text-[#172438] hover:bg-[#F3F6FA]"
                            >
                              <Pencil className="h-3 w-3" />
                              {isEditing ? 'Batal' : 'Edit'}
                            </button>
                          )}
                        </div>
                      </div>
                      {canWrite && isEditing && (
                        <form
                          onSubmit={handleUpdateClass}
                          className="grid grid-cols-2 gap-2 rounded-lg bg-[#FAFCFE] border border-[#E8EEF5] p-2.5"
                        >
                          <input
                            required
                            value={editClsForm.name}
                            onChange={(e) => setEditClsForm({ ...editClsForm, name: e.target.value })}
                            placeholder="Nama Kelas"
                            className="rounded border border-[#D4DFEC] bg-white px-2 py-1 text-xs"
                          />
                          <input
                            required
                            value={editClsForm.gradeLevel}
                            onChange={(e) => setEditClsForm({ ...editClsForm, gradeLevel: e.target.value })}
                            placeholder="Tingkat"
                            className="rounded border border-[#D4DFEC] bg-white px-2 py-1 text-xs"
                          />
                          <input
                            required
                            value={editClsForm.roomName}
                            onChange={(e) => setEditClsForm({ ...editClsForm, roomName: e.target.value })}
                            placeholder="Nama Ruang"
                            className="rounded border border-[#D4DFEC] bg-white px-2 py-1 text-xs"
                          />
                          <input
                            required
                            type="number"
                            min={1}
                            max={60}
                            value={editClsForm.capacity}
                            onChange={(e) => setEditClsForm({ ...editClsForm, capacity: Number(e.target.value) })}
                            placeholder="Kapasitas"
                            className="rounded border border-[#D4DFEC] bg-white px-2 py-1 text-xs font-mono"
                          />
                          <div className="col-span-2 flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingClassId(null)}
                              className="rounded border border-[#D4DFEC] bg-white px-2.5 py-1 text-[11px] text-[#324358]"
                            >
                              Batal
                            </button>
                            <button
                              type="submit"
                              disabled={submitting}
                              className="rounded bg-[#1B7A9E] px-2.5 py-1 text-[11px] font-medium text-white"
                            >
                              Simpan Kelas
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
              {canWrite && (
                <form onSubmit={handleAddClass} className="grid grid-cols-2 gap-2 pt-3 border-t border-[#EEF2F7]">
                  <input
                    required
                    value={clsForm.name}
                    onChange={(e) => setClsForm({ ...clsForm, name: e.target.value })}
                    placeholder="Nama Kelas (4A)"
                    className="rounded-lg border border-[#D4DFEC] px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    value={clsForm.gradeLevel}
                    onChange={(e) => setClsForm({ ...clsForm, gradeLevel: e.target.value })}
                    placeholder="Tingkat (Kelas 4)"
                    className="rounded-lg border border-[#D4DFEC] px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    value={clsForm.roomName}
                    onChange={(e) => setClsForm({ ...clsForm, roomName: e.target.value })}
                    placeholder="Ruang (Ruang Tulip)"
                    className="rounded-lg border border-[#D4DFEC] px-2.5 py-1.5 text-xs"
                  />
                  <motion.button
                    type="submit"
                    whileTap={{ scale: 0.98 }}
                    disabled={submitting}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#1B7A9E] px-3 py-1.5 text-xs font-medium text-white"
                  >
                    <Plus className="h-3.5 w-3.5" /> Tambah Kelas
                  </motion.button>
                </form>
              )}
            </div>

            <div className="rounded-xl border border-[#E3EAF2] bg-white p-5 space-y-4">
              <h3 className="text-sm font-semibold text-[#172438]">Mata Pelajaran & Kurikulum</h3>
              <div className="divide-y divide-[#EEF2F7] text-sm">
                {master.subjects.map((s) => {
                  const isEditing = editingSubjectId === s.id;
                  return (
                    <div key={s.id} className="py-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-medium text-[#172438]">{s.name}</p>
                          <p className="text-xs text-[#64748B]">
                            <span className="font-mono">{s.code}</span> · {s.curriculum}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs text-[#55657B]">{s.gradeLevel}</span>
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingSubjectId(null);
                                } else {
                                  setEditingSubjectId(s.id);
                                  setEditSubForm({
                                    code: s.code,
                                    name: s.name,
                                    curriculum: s.curriculum,
                                    gradeLevel: s.gradeLevel,
                                  });
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded border border-[#D4DFEC] bg-white px-2 py-1 text-[11px] font-medium text-[#172438] hover:bg-[#F3F6FA]"
                            >
                              <Pencil className="h-3 w-3" />
                              {isEditing ? 'Batal' : 'Edit'}
                            </button>
                          )}
                        </div>
                      </div>
                      {canWrite && isEditing && (
                        <form
                          onSubmit={handleUpdateSubject}
                          className="grid grid-cols-2 gap-2 rounded-lg bg-[#FAFCFE] border border-[#E8EEF5] p-2.5"
                        >
                          <input
                            required
                            value={editSubForm.code}
                            onChange={(e) => setEditSubForm({ ...editSubForm, code: e.target.value })}
                            placeholder="Kode Mapel"
                            className="rounded border border-[#D4DFEC] bg-white px-2 py-1 text-xs font-mono"
                          />
                          <input
                            required
                            value={editSubForm.name}
                            onChange={(e) => setEditSubForm({ ...editSubForm, name: e.target.value })}
                            placeholder="Nama Mapel"
                            className="rounded border border-[#D4DFEC] bg-white px-2 py-1 text-xs"
                          />
                          <input
                            required
                            value={editSubForm.curriculum}
                            onChange={(e) => setEditSubForm({ ...editSubForm, curriculum: e.target.value })}
                            placeholder="Kurikulum"
                            className="rounded border border-[#D4DFEC] bg-white px-2 py-1 text-xs"
                          />
                          <input
                            required
                            value={editSubForm.gradeLevel}
                            onChange={(e) => setEditSubForm({ ...editSubForm, gradeLevel: e.target.value })}
                            placeholder="Jenjang / Tingkat"
                            className="rounded border border-[#D4DFEC] bg-white px-2 py-1 text-xs"
                          />
                          <div className="col-span-2 flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingSubjectId(null)}
                              className="rounded border border-[#D4DFEC] bg-white px-2.5 py-1 text-[11px] text-[#324358]"
                            >
                              Batal
                            </button>
                            <button
                              type="submit"
                              disabled={submitting}
                              className="rounded bg-[#1B7A9E] px-2.5 py-1 text-[11px] font-medium text-white"
                            >
                              Simpan Mapel
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
              {canWrite && (
                <form onSubmit={handleAddSubject} className="grid grid-cols-2 gap-2 pt-3 border-t border-[#EEF2F7]">
                  <input
                    required
                    value={subForm.code}
                    onChange={(e) => setSubForm({ ...subForm, code: e.target.value })}
                    placeholder="Kode (ING-SD)"
                    className="rounded-lg border border-[#D4DFEC] px-2.5 py-1.5 text-xs font-mono"
                  />
                  <input
                    required
                    value={subForm.name}
                    onChange={(e) => setSubForm({ ...subForm, name: e.target.value })}
                    placeholder="Nama Mapel"
                    className="rounded-lg border border-[#D4DFEC] px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    value={subForm.gradeLevel}
                    onChange={(e) => setSubForm({ ...subForm, gradeLevel: e.target.value })}
                    placeholder="Jenjang / Tingkat"
                    className="rounded-lg border border-[#D4DFEC] px-2.5 py-1.5 text-xs"
                  />
                  <motion.button
                    type="submit"
                    whileTap={{ scale: 0.98 }}
                    disabled={submitting}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#1B7A9E] px-3 py-1.5 text-xs font-medium text-white"
                  >
                    <Plus className="h-3.5 w-3.5" /> Tambah Mapel
                  </motion.button>
                </form>
              )}
            </div>
          </div>
        </>
      )}

      {mode === 'employees' && empData && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EEF2F7]">
              <h2 className="text-sm font-semibold text-[#172438]">Daftar Guru, Kepala Sekolah, TU, Bendahara & Pegawai</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] text-xs font-semibold text-[#55657B]">
                  <tr>
                    <th className="px-5 py-3">NIP & Nama</th>
                    <th className="px-5 py-3">Jabatan & Status</th>
                    <th className="px-5 py-3">Kontak</th>
                    <th className="px-5 py-3">Penugasan Kelas & Mapel</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F7]">
                  {empData.employees.map((e) => (
                    <tr key={e.id} className="hover:bg-[#FAFCFE]">
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-[#172438]">{e.fullName}</p>
                        <p className="font-mono text-xs text-[#64748B]">NIP {e.nip} · Masuk {formatDateID(e.joinDate)}</p>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-[#324358]">
                        <p className="font-semibold">{e.position}</p>
                        <p className="text-[#64748B]">{e.employmentStatus}</p>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-[#4B5B70]">
                        <p>{e.phone}</p>
                        <p>{e.email}</p>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-[#4B5B70]">
                        {e.assignments.length === 0 ? (
                          <span className="text-[#8B9BB0]">Non-mengajar / belum ditugaskan</span>
                        ) : (
                          <div className="space-y-1">
                            {e.assignments.map((a) => (
                              <p key={a.id}>
                                <strong className="text-[#172438]">Kelas {a.className}</strong> · {a.subjectName}
                                {a.isHomeroom ? ' (Wali Kelas)' : ''} · <span className="text-[#64748B]">{a.scheduleLabel}</span>
                              </p>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {empData.pagination && empData.pagination.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-[#EEF2F7] px-5 py-3 text-xs text-[#55657B]">
                <span>
                  Halaman <strong className="font-mono text-[#172438]">{empData.pagination.page}</strong> dari{' '}
                  <strong className="font-mono text-[#172438]">{empData.pagination.totalPages}</strong> ({empData.pagination.total} pegawai)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={empPage <= 1}
                    onClick={() => setEmpPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-1 font-medium text-[#172438] hover:bg-[#F3F6FA] disabled:opacity-40"
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    disabled={empPage >= empData.pagination.totalPages}
                    onClick={() => setEmpPage((p) => p + 1)}
                    className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-1 font-medium text-[#172438] hover:bg-[#F3F6FA] disabled:opacity-40"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            )}
          </div>

          {canWrite && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <form onSubmit={handleAddEmployee} className="rounded-xl border border-[#E3EAF2] bg-white p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#172438]">Tambah Pegawai / Guru Baru</h3>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    required
                    value={empForm.nip}
                    onChange={(e) => setEmpForm({ ...empForm, nip: e.target.value })}
                    placeholder="NIP"
                    className="rounded-lg border border-[#D4DFEC] px-3 py-2 text-xs font-mono"
                  />
                  <input
                    required
                    value={empForm.fullName}
                    onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })}
                    placeholder="Nama Lengkap & Gelar"
                    className="rounded-lg border border-[#D4DFEC] px-3 py-2 text-xs"
                  />
                  <select
                    value={empForm.position}
                    onChange={(e) => setEmpForm({ ...empForm, position: e.target.value as typeof empForm.position })}
                    className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-xs"
                  >
                    <option value="Guru">Guru</option>
                    <option value="Kepala Sekolah">Kepala Sekolah</option>
                    <option value="TU">TU</option>
                    <option value="Bendahara">Bendahara</option>
                    <option value="Petugas Distribusi">Petugas Distribusi</option>
                    <option value="Caraka">Caraka</option>
                  </select>
                  <select
                    value={empForm.employmentStatus}
                    onChange={(e) => setEmpForm({ ...empForm, employmentStatus: e.target.value as typeof empForm.employmentStatus })}
                    className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-xs"
                  >
                    <option value="Tetap">Pegawai Tetap</option>
                    <option value="Kontrak">Kontrak</option>
                    <option value="Honorer">Honorer</option>
                  </select>
                  <input
                    required
                    value={empForm.phone}
                    onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
                    placeholder="No. Telepon"
                    className="rounded-lg border border-[#D4DFEC] px-3 py-2 text-xs"
                  />
                  <input
                    required
                    type="email"
                    value={empForm.email}
                    onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })}
                    placeholder="Email Sekolah"
                    className="rounded-lg border border-[#D4DFEC] px-3 py-2 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-xs font-medium text-white hover:bg-[#14617F]"
                >
                  Simpan Pegawai
                </button>
              </form>

              <form onSubmit={handleAddAssignment} className="rounded-xl border border-[#E3EAF2] bg-white p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#172438]">Tambah Penugasan Mengajar Guru</h3>
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={assignForm.employeeId}
                    onChange={(e) => setAssignForm({ ...assignForm, employeeId: Number(e.target.value) })}
                    className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-xs"
                  >
                    {empData.employees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.fullName}
                      </option>
                    ))}
                  </select>
                  <select
                    value={assignForm.classId}
                    onChange={(e) => setAssignForm({ ...assignForm, classId: Number(e.target.value) })}
                    className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-xs"
                  >
                    {empData.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        Kelas {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={assignForm.subjectId}
                    onChange={(e) => setAssignForm({ ...assignForm, subjectId: Number(e.target.value) })}
                    className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-xs"
                  >
                    {empData.subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    value={assignForm.scheduleLabel}
                    onChange={(e) => setAssignForm({ ...assignForm, scheduleLabel: e.target.value })}
                    placeholder="Jadwal (Senin 08:00-09:30)"
                    className="rounded-lg border border-[#D4DFEC] px-3 py-2 text-xs"
                  />
                </div>
                <div className="flex items-center justify-between pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-[#324358]">
                    <input
                      type="checkbox"
                      checked={assignForm.isHomeroom}
                      onChange={(e) => setAssignForm({ ...assignForm, isHomeroom: e.target.checked })}
                      className="rounded accent-[#1B7A9E]"
                    />
                    Tetapkan sebagai Wali Kelas
                  </label>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-xs font-medium text-white hover:bg-[#14617F]"
                  >
                    Simpan Penugasan
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
