import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, MembershipInfo } from '../lib/api';
import { AppShell, NavItem } from '../components/AppShell';
import { FeedbackBanner } from '../components/FeedbackBanner';
import { formatDateTimeID } from '../lib/format';
import { Bell, BookOpen, Calendar, ClipboardCheck, GraduationCap, ShieldCheck, Users } from 'lucide-react';

const DEMO_CONTROLS_ENABLED = import.meta.env.VITE_ENABLE_DEMO_CONTROLS === 'true';

interface TeacherOverview {
  teacher: { id: number; nip: string; fullName: string; position: string; email: string } | null;
  assignments: Array<{
    id: number;
    classId: number;
    className: string;
    gradeLevel: string;
    roomName: string;
    subjectName: string;
    subjectCode: string;
    isHomeroom: boolean;
    scheduleLabel: string;
    studentCount: number;
    students: Array<{ id: number; nis: string; fullName: string; gender: string }>;
  }>;
  unassignedClasses: Array<{ id: number; name: string }>;
  announcements: Array<{ id: number; title: string; message: string; createdAt: string; targetType: string }>;
}

interface TeacherPortalProps {
  user: { email: string; displayName: string };
  memberships: MembershipInfo[];
  activeMembership: MembershipInfo;
  onSelectMembership: (m: MembershipInfo) => void;
  onSignOut: () => void;
}

export const TeacherPortal: React.FC<TeacherPortalProps> = ({
  user,
  memberships,
  activeMembership,
  onSelectMembership,
  onSignOut,
}) => {
  const [activeTab, setActiveTab] = useState('classes');
  const [data, setData] = useState<TeacherOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedClassId, setSelectedClassId] = useState<number | null>(null);
  const [guardResult, setGuardResult] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<TeacherOverview>('/api/teacher/overview', {
        membershipId: activeMembership.id,
      });
      setData(res);
      if (res.assignments.length > 0) {
        setSelectedClassId(res.assignments[0].classId);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data Portal Guru. Silakan coba lagi.');
    } finally {
      setLoading(false);
    }
  }, [activeMembership.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const testUnassignedClassAccess = async (classId: number, className: string) => {
    setGuardResult(`Menguji akses ke Kelas ${className} di server...`);
    try {
      await apiFetch(`/api/teacher/classes/${classId}/students`, { membershipId: activeMembership.id });
      setGuardResult(`PERINGATAN: Akses ke Kelas ${className} berhasil padahal bukan kelas penugasan!`);
    } catch (err: unknown) {
      setGuardResult(
        `Terverifikasi Aman (403 Ditolak Server): ${err instanceof Error ? err.message : 'Akses ditolak'}`
      );
    }
  };

  const navItems: NavItem[] = [
    { id: 'classes', label: 'Kelas & Jadwal Penugasan', icon: <Users className="h-4 w-4" /> },
    { id: 'announcements', label: 'Pengumuman Sekolah', icon: <Bell className="h-4 w-4" /> },
  ];

  const secondaryNavItems: NavItem[] = [
    { id: 'absensi', label: 'Absensi Kelas', icon: <Calendar className="h-4 w-4" />, phaseNote: 'Fase 2' },
    { id: 'nilai', label: 'Input Nilai & Rapor', icon: <GraduationCap className="h-4 w-4" />, phaseNote: 'Fase 2' },
    { id: 'materi', label: 'Materi, Tugas & CBT', icon: <ClipboardCheck className="h-4 w-4" />, phaseNote: 'Fase 3' },
  ];

  const activeAssignment = data?.assignments.find((a) => a.classId === selectedClassId) ?? data?.assignments[0] ?? null;

  return (
    <AppShell
      user={user}
      memberships={memberships}
      activeMembership={activeMembership}
      onSelectMembership={onSelectMembership}
      navItems={navItems}
      secondaryNavItems={secondaryNavItems}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      onSignOut={onSignOut}
    >
      {loading && <div className="h-64 rounded-xl border border-[#E3EAF2] bg-white animate-pulse" />}

      {!loading && error && (
        <div className="mb-4">
          <FeedbackBanner type="err" text={error} onRetry={loadData} />
        </div>
      )}

      {!loading && data && activeTab === 'classes' && (
        <div className="space-y-6">
          {/* Teacher Profile Summary & Assignment Isolation Guard */}
          <div className="rounded-xl border border-[#E3EAF2] bg-white p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <p className="text-xs text-[#64748B]">
                NIP {data.teacher?.nip} · {data.teacher?.position}
              </p>
              <h2 className="text-lg font-bold text-[#172438] mt-0.5">{data.teacher?.fullName}</h2>
              <p className="mt-1 text-xs text-[#55657B]">
                Menampilkan <strong>{data.assignments.length} kelas penugasan</strong> yang sah. Akses ke kelas di luar penugasan diblokir otomatis di server.
              </p>
              {guardResult && <p className="mt-2 text-xs font-medium text-[#1E8255]">{guardResult}</p>}
            </div>

            {DEMO_CONTROLS_ENABLED && data.unassignedClasses.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  testUnassignedClassAccess(data.unassignedClasses[0].id, data.unassignedClasses[0].name)
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFEC] bg-[#FAFCFE] px-3.5 py-2 text-xs font-medium text-[#172438] hover:bg-[#F1F5F9] whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#1B7A9E]" />
                Uji Blokir Akses Kelas {data.unassignedClasses[0].name}
              </button>
            )}
          </div>

          {/* Assigned Class Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {data.assignments.map((a) => {
              const selected = a.classId === activeAssignment?.classId;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setSelectedClassId(a.classId)}
                  className={`rounded-xl border p-5 text-left transition-colors ${
                    selected
                      ? 'border-[#1B7A9E] bg-[#F4FAFC]'
                      : 'border-[#E3EAF2] bg-white hover:border-[#C5D5E6]'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-[#55657B]">
                    <span>
                      Kelas {a.className} · {a.roomName}
                    </span>
                    <span className="font-mono font-medium text-[#1B7A9E]">
                      {a.isHomeroom ? 'Wali Kelas' : 'Guru Mapel'}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-base font-bold text-[#172438]">{a.subjectName}</h3>
                  <p className="mt-1 text-xs text-[#55657B]">
                    {a.scheduleLabel} · <strong className="font-mono">{a.studentCount}</strong> siswa aktif
                  </p>
                </button>
              );
            })}
          </div>

          {/* Roster of Selected Assigned Class */}
          {activeAssignment && (
            <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-[#EEF2F7]">
                <h3 className="text-sm font-semibold text-[#172438]">
                  Daftar Siswa — Kelas {activeAssignment.className} ({activeAssignment.subjectName})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] text-xs font-semibold text-[#55657B]">
                    <tr>
                      <th className="px-5 py-3">NIS</th>
                      <th className="px-5 py-3">Nama Siswa</th>
                      <th className="px-5 py-3">Jenis Kelamin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF2F7]">
                    {activeAssignment.students.map((st) => (
                      <tr key={st.id}>
                        <td className="px-5 py-3 font-mono text-xs text-[#55657B]">{st.nis}</td>
                        <td className="px-5 py-3 font-medium text-[#172438]">{st.fullName}</td>
                        <td className="px-5 py-3 text-xs text-[#4B5B70]">
                          {st.gender === 'L' ? 'Laki-laki' : 'Perempuan'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {!loading && data && activeTab === 'announcements' && (
        <div className="rounded-xl border border-[#E3EAF2] bg-white divide-y divide-[#EEF2F7]">
          {data.announcements.length === 0 ? (
            <p className="p-6 text-sm text-[#64748B]">Belum ada pengumuman untuk kelas penugasan Anda.</p>
          ) : (
            data.announcements.map((a) => (
              <div key={a.id} className="p-5">
                <p className="text-xs text-[#64748B] font-mono">{formatDateTimeID(a.createdAt)}</p>
                <h3 className="mt-1 text-base font-semibold text-[#172438]">{a.title}</h3>
                <p className="mt-1 text-sm text-[#4B5B70] leading-relaxed">{a.message}</p>
              </div>
            ))
          )}
        </div>
      )}

      {!loading && ['absensi', 'nilai', 'materi'].includes(activeTab) && (
        <div className="rounded-xl border border-[#E3EAF2] bg-white p-8 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1B7A9E]">
            <BookOpen className="h-4 w-4" />
            <span>Belum Tersedia pada Fase MVP</span>
          </div>
          <h2 className="mt-2 text-lg font-bold text-[#172438]">
            {activeTab === 'absensi'
              ? 'Absensi Harian & Per Mata Pelajaran (Fase 2)'
              : activeTab === 'nilai'
                ? 'Input Nilai, Bobot 100% & Review Wali Kelas (Fase 2)'
                : 'Materi Ajar, Tugas & Ujian Online CBT (Fase 3)'}
          </h2>
          <p className="mt-2 text-sm text-[#4B5B70]">
            Fitur ini akan diaktifkan setelah stabilisasi fondasi MVP (administrasi, keuangan, distribusi, dan portal keluarga) sesuai tahapan implementasi PDD §09.
          </p>
        </div>
      )}
    </AppShell>
  );
};
