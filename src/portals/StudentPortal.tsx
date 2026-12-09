import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, MembershipInfo } from '../lib/api';
import { AppShell, NavItem } from '../components/AppShell';
import { FeedbackBanner } from '../components/FeedbackBanner';
import { formatDateTimeID } from '../lib/format';
import { Award, Bell, BookOpen, Calendar, ClipboardCheck, GraduationCap } from 'lucide-react';

interface StudentOverview {
  school: { name: string; jenjang: string } | null;
  student: { id: number; nis: string; nisn: string; fullName: string; achievements: string[] } | null;
  activeClass: { id: number; name: string; gradeLevel: string; roomName: string } | null;
  schedule: Array<{
    id: number;
    subjectName: string;
    subjectCode: string;
    teacherName: string;
    scheduleLabel: string;
  }>;
  announcements: Array<{ id: number; title: string; message: string; createdAt: string }>;
}

interface StudentPortalProps {
  user: { email: string; displayName: string };
  memberships: MembershipInfo[];
  activeMembership: MembershipInfo;
  onSelectMembership: (m: MembershipInfo) => void;
  onSignOut: () => void;
}

export const StudentPortal: React.FC<StudentPortalProps> = ({
  user,
  memberships,
  activeMembership,
  onSelectMembership,
  onSignOut,
}) => {
  const [activeTab, setActiveTab] = useState('schedule');
  const [data, setData] = useState<StudentOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<StudentOverview>('/api/student/overview', {
        membershipId: activeMembership.id,
      });
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data Portal Siswa. Silakan coba lagi.');
    } finally {
      setLoading(false);
    }
  }, [activeMembership.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const navItems: NavItem[] = [
    { id: 'schedule', label: 'Jadwal & Kelas Saya', icon: <Calendar className="h-4 w-4" /> },
    { id: 'announcements', label: 'Pengumuman', icon: <Bell className="h-4 w-4" /> },
  ];

  const secondaryNavItems: NavItem[] = [
    { id: 'materi', label: 'Materi & Tugas', icon: <BookOpen className="h-4 w-4" />, phaseNote: 'Fase 3' },
    { id: 'ujian', label: 'Ujian Online (CBT)', icon: <ClipboardCheck className="h-4 w-4" />, phaseNote: 'Fase 3' },
    { id: 'nilai', label: 'Nilai & Absensi', icon: <GraduationCap className="h-4 w-4" />, phaseNote: 'Fase 2' },
  ];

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

      {!loading && data && activeTab === 'schedule' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#E3EAF2] bg-white p-6">
            <p className="text-xs font-medium text-[#1B7A9E]">
              {data.school?.name} · Kelas {data.activeClass?.name ?? '-'} ({data.activeClass?.roomName ?? '-'})
            </p>
            <h2 className="mt-1 text-xl font-bold text-[#172438]">{data.student?.fullName}</h2>
            <p className="mt-1 font-mono text-xs text-[#55657B]">
              NIS {data.student?.nis} · NISN {data.student?.nisn}
            </p>

            {data.student && data.student.achievements.length > 0 && (
              <div className="mt-4 border-t border-[#EEF2F7] pt-4">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E8255]">
                  <Award className="h-4 w-4" />
                  Catatan Prestasi
                </p>
                <ul className="mt-1.5 space-y-1 text-sm text-[#324358] list-disc list-inside">
                  {data.student.achievements.map((a, idx) => (
                    <li key={idx}>{a}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EEF2F7]">
              <h3 className="text-sm font-semibold text-[#172438]">Jadwal Pelajaran Kelas {data.activeClass?.name}</h3>
            </div>
            <div className="divide-y divide-[#EEF2F7]">
              {data.schedule.length === 0 ? (
                <p className="p-6 text-sm text-[#64748B]">Belum ada jadwal pelajaran yang ditetapkan untuk kelas Anda.</p>
              ) : (
                data.schedule.map((sc) => (
                  <div key={sc.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-[#172438]">
                        {sc.subjectName} <span className="font-mono text-xs text-[#64748B]">({sc.subjectCode})</span>
                      </p>
                      <p className="text-xs text-[#55657B]">Guru: {sc.teacherName}</p>
                    </div>
                    <p className="text-xs font-medium text-[#1B7A9E]">{sc.scheduleLabel}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {!loading && data && activeTab === 'announcements' && (
        <div className="rounded-xl border border-[#E3EAF2] bg-white divide-y divide-[#EEF2F7]">
          {data.announcements.map((a) => (
            <div key={a.id} className="p-5">
              <p className="font-mono text-xs text-[#64748B]">{formatDateTimeID(a.createdAt)}</p>
              <h3 className="mt-1 text-base font-semibold text-[#172438]">{a.title}</h3>
              <p className="mt-1 text-sm text-[#4B5B70] leading-relaxed">{a.message}</p>
            </div>
          ))}
        </div>
      )}

      {!loading && ['materi', 'ujian', 'nilai'].includes(activeTab) && (
        <div className="rounded-xl border border-[#E3EAF2] bg-white p-8 max-w-2xl">
          <p className="text-xs font-semibold text-[#1B7A9E]">Belum Tersedia pada Fase MVP</p>
          <h2 className="mt-2 text-lg font-bold text-[#172438]">
            {activeTab === 'materi'
              ? 'Materi & Pengumpulan Tugas (Fase 3)'
              : activeTab === 'ujian'
                ? 'Ujian Online CBT dengan Timer Server (Fase 3)'
                : 'Hasil Nilai Rapor & Rekap Absensi (Fase 2)'}
          </h2>
          <p className="mt-2 text-sm text-[#4B5B70]">
            Modul ini akan tampil otomatis pada Portal Siswa segera setelah modul terkait diaktifkan pada fase pengembangan lanjutan.
          </p>
        </div>
      )}
    </AppShell>
  );
};
