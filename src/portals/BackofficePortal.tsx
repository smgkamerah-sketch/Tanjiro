import React, { useEffect, useMemo, useState } from 'react';
import { MembershipInfo } from '../lib/api';
import { AppShell, NavItem } from '../components/AppShell';
import { DashboardSection } from './backoffice/DashboardSection';
import { BillingSection } from './backoffice/BillingSection';
import { StudentsSection } from './backoffice/StudentsSection';
import { DistributionSection } from './backoffice/DistributionSection';
import { MasterAndStaffSection } from './backoffice/MasterAndStaffSection';
import { CommsAndAuditSection } from './backoffice/CommsAndAuditSection';
import { MembershipsSection } from './backoffice/MembershipsSection';
import {
  Bell,
  BookOpen,
  CalendarCheck,
  ClipboardCheck,
  Database,
  FileSearch,
  GraduationCap,
  LayoutDashboard,
  Package,
  Receipt,
  UserCog,
  UserPlus,
  Users,
  Briefcase,
} from 'lucide-react';

interface BackofficePortalProps {
  user: { email: string; displayName: string };
  memberships: MembershipInfo[];
  activeMembership: MembershipInfo;
  onSelectMembership: (m: MembershipInfo) => void;
  onSignOut: () => void;
}

const PHASE_ROADMAP_INFO: Record<string, { title: string; phase: string; desc: string; bullets: string[] }> = {
  attendance: {
    title: 'Absensi Online',
    phase: 'Fase 2 — Belum Aktif di MVP',
    desc: 'Modul absensi harian/per mata pelajaran sedang disiapkan untuk iterasi pasca stabilisasi MVP sesuai PDD §05.',
    bullets: [
      'Absensi hadir, sakit, izin, alpa, dan keterlambatan oleh guru penugasan',
      'Pengajuan izin oleh wali murid melalui Parent Portal dan verifikasi sekolah',
      'Koreksi absensi beralasan, rekap bulanan, dan opsional QR Code',
    ],
  },
  academics: {
    title: 'Akademik & Rapor',
    phase: 'Fase 2 — Belum Aktif di MVP',
    desc: 'Modul penilaian tugas, ulangan, ujian, bobot dinamis 100%, serta alur persetujuan rapor oleh wali kelas dan kepala sekolah.',
    bullets: [
      'Nilai kosong dibedakan dari nol; validasi bobot total 100%',
      'Alur review wali kelas -> approval kepala sekolah -> publikasi PDF rapor',
      'Revisi nilai pasca publikasi tercatat otomatis di Audit Log',
    ],
  },
  cbt: {
    title: 'Ujian Online (CBT) & Learning',
    phase: 'Fase 3 — Belum Aktif di MVP',
    desc: 'Modul materi ajar, tugas ber-deadline, serta Computer-Based Test dengan timer server, autosave, dan auto-submit.',
    bullets: [
      'Bank soal pilihan ganda & esai dengan pengacakan peserta sah',
      'Timer mengikuti waktu server, pemulihan sesi, koreksi otomatis/manual',
      'Integrasi nilai ke modul Akademik & Rapor setelah publikasi',
    ],
  },
  ppdb: {
    title: 'Penerimaan Peserta Didik Baru (PPDB)',
    phase: 'Fase 3 — Belum Aktif di MVP',
    desc: 'Modul pendaftaran calon siswa baru, verifikasi berkas, pengumuman seleksi, daftar ulang, dan konversi ke siswa aktif.',
    bullets: [
      'Konfigurasi gelombang pendaftaran dan kuota per jenjang',
      'Verifikasi dokumen calon siswa oleh panitia TU',
      'Konversi otomatis pendaftar diterima menjadi data Siswa & Enrollment',
    ],
  },
};

export const BackofficePortal: React.FC<BackofficePortalProps> = ({
  user,
  memberships,
  activeMembership,
  onSelectMembership,
  onSignOut,
}) => {
  const role = activeMembership.role;

  const navItems: NavItem[] = useMemo(() => {
    const items: NavItem[] = [
      { id: 'dashboard', label: 'Dashboard & Laporan', icon: <LayoutDashboard className="h-4 w-4" /> },
    ];
    if (['school_admin', 'principal', 'tu_staff'].includes(role)) {
      items.push({ id: 'master', label: 'Master Data', icon: <Database className="h-4 w-4" /> });
    }
    if (['school_admin', 'principal', 'tu_staff', 'treasurer', 'distribution_officer'].includes(role)) {
      items.push({ id: 'students', label: 'Kesiswaan & Wali', icon: <Users className="h-4 w-4" /> });
    }
    if (['school_admin', 'principal', 'treasurer'].includes(role)) {
      items.push({ id: 'billing', label: 'Keuangan & Billing', icon: <Receipt className="h-4 w-4" /> });
    }
    if (['school_admin', 'principal', 'tu_staff', 'distribution_officer'].includes(role)) {
      items.push({ id: 'distribution', label: 'Buku & Seragam', icon: <Package className="h-4 w-4" /> });
    }
    if (['school_admin', 'principal', 'tu_staff'].includes(role)) {
      items.push({ id: 'employees', label: 'Guru & Pegawai', icon: <Briefcase className="h-4 w-4" /> });
    }
    items.push({ id: 'communications', label: 'Reminder & Komunikasi', icon: <Bell className="h-4 w-4" /> });
    if (role === 'school_admin') {
      items.push({ id: 'memberships', label: 'Akses & Keanggotaan', icon: <UserCog className="h-4 w-4" /> });
    }
    if (['school_admin', 'principal', 'treasurer'].includes(role)) {
      items.push({ id: 'audit', label: 'Audit & Dukungan', icon: <FileSearch className="h-4 w-4" /> });
    }
    return items;
  }, [role]);

  const secondaryNavItems: NavItem[] = [
    { id: 'attendance', label: 'Absensi Online', icon: <CalendarCheck className="h-4 w-4" />, phaseNote: 'Fase 2' },
    { id: 'academics', label: 'Akademik & Rapor', icon: <GraduationCap className="h-4 w-4" />, phaseNote: 'Fase 2' },
    { id: 'cbt', label: 'Ujian CBT & Materi', icon: <ClipboardCheck className="h-4 w-4" />, phaseNote: 'Fase 3' },
    { id: 'ppdb', label: 'PPDB Online', icon: <UserPlus className="h-4 w-4" />, phaseNote: 'Fase 3' },
  ];

  const [activeTab, setActiveTab] = useState('dashboard');

  // Ensure active tab is valid whenever role switches
  useEffect(() => {
    const validIds = [...navItems, ...secondaryNavItems].map((i) => i.id);
    if (!validIds.includes(activeTab)) {
      setActiveTab('dashboard');
    }
  }, [role, navItems, activeTab]);

  const phaseInfo = PHASE_ROADMAP_INFO[activeTab];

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
      {activeTab === 'dashboard' && (
        <DashboardSection membershipId={activeMembership.id} onNavigateTab={setActiveTab} />
      )}
      {activeTab === 'billing' && (
        <BillingSection
          membershipId={activeMembership.id}
          tenantName={activeMembership.tenantName ?? 'Sekolah'}
        />
      )}
      {activeTab === 'students' && (
        <StudentsSection
          membershipId={activeMembership.id}
          canWrite={['school_admin', 'tu_staff'].includes(role)}
        />
      )}
      {activeTab === 'distribution' && (
        <DistributionSection
          membershipId={activeMembership.id}
          canWrite={role === 'distribution_officer'}
          defaultOfficerName={user.displayName}
        />
      )}
      {activeTab === 'master' && (
        <MasterAndStaffSection
          membershipId={activeMembership.id}
          mode="master"
          canWrite={['school_admin', 'tu_staff'].includes(role)}
        />
      )}
      {activeTab === 'employees' && (
        <MasterAndStaffSection
          membershipId={activeMembership.id}
          mode="employees"
          canWrite={['school_admin', 'tu_staff'].includes(role)}
        />
      )}
      {activeTab === 'communications' && (
        <CommsAndAuditSection membershipId={activeMembership.id} mode="communications" />
      )}
      {activeTab === 'memberships' && role === 'school_admin' && (
        <MembershipsSection membershipId={activeMembership.id} />
      )}
      {activeTab === 'audit' && (
        <CommsAndAuditSection membershipId={activeMembership.id} mode="audit" />
      )}

      {phaseInfo && (
        <div className="rounded-xl border border-[#E3EAF2] bg-white p-8 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1B7A9E]">
            <BookOpen className="h-4 w-4" />
            <span>{phaseInfo.phase}</span>
          </div>
          <h2 className="mt-2 text-xl font-bold text-[#172438]">{phaseInfo.title}</h2>
          <p className="mt-2 text-sm text-[#4B5B70] leading-relaxed">{phaseInfo.desc}</p>
          <ul className="mt-5 space-y-2 text-sm text-[#324358] list-disc list-inside">
            {phaseInfo.bullets.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
          <p className="mt-6 border-t border-[#EEF2F7] pt-4 text-xs text-[#64748B]">
            Sesuai arahan implementasi bertahap PDD §09, modul ini diberi label belum tersedia hingga seluruh fondasi MVP (M01–M10) selesai diverifikasi.
          </p>
        </div>
      )}
    </AppShell>
  );
};
