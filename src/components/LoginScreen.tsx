import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { PWAInstallButton } from './PWAControls';
import { LandingPreview } from './LandingPreview';
import {
  ArrowRight,
  BookOpen,
  Building2,
  Check,
  ChevronDown,
  GraduationCap,
  Lock,
  Menu,
  Receipt,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';

interface LoginScreenProps {
  checkingAuth?: boolean;
}

type PortalKey = 'owner' | 'backoffice' | 'teacher' | 'student' | 'parent';
type WorkflowKey = 'onboarding' | 'pembayaran' | 'distribusi';
type BillingCycle = 'monthly' | 'yearly';

const PORTALS: Array<{
  key: PortalKey;
  label: string;
  title: string;
  audience: string;
  summary: string;
  capabilities: string[];
  accessRule: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    key: 'backoffice',
    label: 'School Backoffice',
    title: 'School Backoffice Terpisah Sesuai Wewenang',
    audience: 'Admin Sekolah · Kepala Sekolah · TU · Bendahara · Petugas Distribusi',
    summary:
      'Pusat operasional harian sekolah dengan pemisahan peran ketat agar pencatatan keuangan, administrasi siswa, dan distribusi barang tidak saling tumpang tindih.',
    capabilities: [
      'Master data jenjang (TK–SMK), tahun ajaran, semester, kelas, mapel, dan profil sekolah.',
      'Student 360° Profile, penempatan & riwayat kelas berbasis enrollment, mutasi, serta relasi wali.',
      'Generate tagihan SPP/kegiatan/seragam massal anti-duplikat, verifikasi pembayaran manual, dan reversal.',
      'Pengelolaan stok buku & seragam, pengambilan sebagian, dan rekap belum ambil per kelas.',
    ],
    accessRule:
      'Bendahara khusus memverifikasi pembayaran; Admin sekolah tidak otomatis berhak mengubah nilai atau memverifikasi pembayaran; Kepala Sekolah memantau laporan dan menyetujui rapor.',
    icon: Receipt,
  },
  {
    key: 'parent',
    label: 'Parent Portal',
    title: 'Parent Portal Mobile-First untuk Keluarga',
    audience: 'Orang Tua / Wali Murid Terverifikasi',
    summary:
      'Satu akun wali dapat terhubung ke beberapa anak sekaligus melalui relasi yang diverifikasi sekolah, tanpa risiko mengakses data anak lain.',
    capabilities: [
      'Pilih anak aktif dan lihat profil kelas, rincian tagihan SPP, serta riwayat pembayaran.',
      'Unggah bukti transfer manual secara langsung dan pantau status verifikasi bendahara.',
      'Cek progres penerimaan paket buku dan seragam serta membaca pengumuman resmi sekolah.',
      'Notifikasi pengingat tagihan dikirim pribadi ke wali terkait, bukan melalui grup kelas.',
    ],
    accessRule:
      'Setiap permintaan data anak divalidasi di server berdasarkan relasi wali-anak yang sah pada tenant terkait.',
    icon: Users,
  },
  {
    key: 'owner',
    label: 'SaaS Owner Portal',
    title: 'SaaS Owner Portal untuk Pengelola Platform',
    audience: 'Pemilik & Tim Operasional SekolahHub',
    summary:
      'Mengelola siklus hidup seluruh sekolah (tenant), paket langganan, masa trial, penagihan subscription manual, dan tiket dukungan dari satu kendali pusat.',
    capabilities: [
      'Onboarding sekolah baru dengan slug unik, pilihan paket, kapasitas siswa, dan masa trial.',
      'Penerbitan invoice langganan manual, verifikasi pembayaran, grace period, dan mode read-only.',
      'Pengaturan aktif/nonaktif fitur per paket serta pemantauan kapasitas siswa antar tenant.',
      'Penanganan tiket dukungan sekolah dan audit administratif lintas operasional platform.',
    ],
    accessRule:
      'Sesuai prinsip privasi anak & UU PDP, Owner SaaS tidak memiliki akses bebas ke data operasional anak di dalam sekolah.',
    icon: Building2,
  },
  {
    key: 'teacher',
    label: 'Teacher Portal',
    title: 'Teacher Portal Terbatas pada Penugasan',
    audience: 'Guru Mata Pelajaran & Wali Kelas',
    summary:
      'Ruang kerja ringkas bagi guru dan wali kelas untuk memantau kelas ampu, jadwal penugasan, dan daftar siswa tanpa akses ke data keuangan sekolah.',
    capabilities: [
      'Melihat daftar kelas ampu, mata pelajaran penugasan, dan data siswa pada kelas terkait.',
      'Akses pengumuman internal sekolah dan informasi kalender semester berjalan.',
      'Siap diperluas ke Fase 2: absensi harian/mapel, input bobot nilai dinamis, dan review rapor.',
      'Siap diperluas ke Fase 3: unggah materi, pengelolaan tugas, serta bank soal CBT.',
    ],
    accessRule:
      'Server menolak akses guru terhadap kelas atau mata pelajaran di luar penugasan resmi tahun ajaran aktif.',
    icon: GraduationCap,
  },
  {
    key: 'student',
    label: 'Student Portal',
    title: 'Student Portal yang Bersih dan Terfokus',
    audience: 'Siswa Aktif',
    summary:
      'Memberikan siswa visibilitas terhadap kelas aktif, informasi jadwal, status paket buku & seragam, serta pengumuman resmi sekolah.',
    capabilities: [
      'Profil siswa, kelas aktif, wali kelas, dan daftar mata pelajaran semester berjalan.',
      'Pengumuman sekolah dan kelas yang terarsip rapi tanpa tercampur percakapan pribadi.',
      'Siap diperluas ke Fase 2 & 3: rekap absensi, hasil nilai terpublikasi, tugas, dan ujian CBT.',
    ],
    accessRule:
      'Siswa hanya dapat membaca data miliknya sendiri dan pengumuman yang ditujukan untuk kelas atau sekolahnya.',
    icon: BookOpen,
  },
];

const MVP_MODULES = [
  {
    num: '01.',
    code: 'M01',
    title: 'Tenant, Paket & Langganan Manual',
    desc: 'Onboarding sekolah dengan slug unik, branding, paket bulanan/tahunan, batas kapasitas siswa, verifikasi invoice manual, grace period, mode read-only, dan reaktivasi tanpa menghapus data lama.',
  },
  {
    num: '02.',
    code: 'M02',
    title: 'Autentikasi Multi-Role & RBAC Server-Side',
    desc: 'Satu akun dapat memiliki beberapa peran dan keanggotaan sekolah sekaligus. Setiap API, kueri, ekspor, dan aksi kritis diperiksa izin serta isolasi tenant langsung di server disertai audit log.',
  },
  {
    num: '03.',
    code: 'M03 – M05',
    title: 'Master Data, Student 360° & Kepegawaian',
    desc: 'Pengelolaan profil sekolah, tahun ajaran, semester, kelas, mapel, NIS unik per sekolah, riwayat kelas berbasis enrollment, relasi wali-anak terverifikasi, serta penugasan guru dan staf.',
  },
  {
    num: '04.',
    code: 'M06',
    title: 'Distribusi Buku & Seragam Terkontrol',
    desc: 'Master barang beserta ukuran, mutasi stok masuk/keluar, alokasi siswa, serah terima sebagian bertanggal dan nama petugas, validasi agar distribusi tidak melebihi stok, dan rekap belum ambil per kelas.',
  },
  {
    num: '05.',
    code: 'M07 & M09',
    title: 'Tagihan SPP Manual, Reversal & Laporan Akurat',
    desc: 'Generate tagihan massal/individual anti-duplikat, cicilan, potongan, dan beasiswa. Laporan memisahkan jumlah siswa, jumlah tagihan, dan nominal rupiah—bukti pending tidak pernah dihitung sebagai penerimaan.',
  },
  {
    num: '06.',
    code: 'M08 & M10',
    title: 'Reminder In-App Pribadi & Parent Portal',
    desc: 'Pengingat tagihan dan pengambilan barang dikirim secara pribadi kepada wali terkait, otomatis berhenti saat tagihan lunas atau dibatalkan, serta anti-duplikat. Tersedia mobile-first di Parent Portal.',
  },
];

const WORKFLOWS: Record<
  WorkflowKey,
  {
    label: string;
    subtitle: string;
    steps: Array<{ step: string; title: string; detail: string }>;
  }
> = {
  onboarding: {
    label: 'Onboarding Sekolah',
    subtitle: 'Dari aktivasi tenant baru hingga sekolah siap menerbitkan tagihan pertama.',
    steps: [
      {
        step: '01',
        title: 'Buat Tenant & Pilih Paket',
        detail: 'Owner SaaS mendaftarkan sekolah dengan slug unik, jenjang, dan paket atau masa trial.',
      },
      {
        step: '02',
        title: 'Undang Admin & Konfigurasi',
        detail: 'Admin sekolah melengkapi profil, tahun ajaran, semester, kelas, dan mata pelajaran.',
      },
      {
        step: '03',
        title: 'Input Master Siswa & Wali',
        detail: 'TU memasukkan data siswa (NIS unik), guru, pegawai, serta verifikasi relasi wali-anak.',
      },
      {
        step: '04',
        title: 'Atur Tagihan & Aktifkan Portal',
        detail: 'Bendahara menerbitkan tagihan SPP periode berjalan dan seluruh pengguna mulai mengakses portal.',
      },
    ],
  },
  pembayaran: {
    label: 'Pembayaran Manual & Verifikasi',
    subtitle: 'Transparan tanpa payment gateway otomatis—setiap rupiah terverifikasi bendahara.',
    steps: [
      {
        step: '01',
        title: 'Generate Tagihan & Tampil di Wali',
        detail: 'Bendahara menerbitkan tagihan SPP/kegiatan; wali langsung melihat rincian di Parent Portal.',
      },
      {
        step: '02',
        title: 'Bayar Tunai atau Transfer Manual',
        detail: 'Wali membayar tunai ke sekolah atau transfer ke rekening sekolah lalu mengunggah bukti.',
      },
      {
        step: '03',
        title: 'Verifikasi Bendahara & Alokasi',
        detail: 'Bendahara memeriksa bukti, mengalokasikan ke satu atau beberapa tagihan, atau menolak disertai alasan.',
      },
      {
        step: '04',
        title: 'Saldo, Kuitansi & Audit Reversal',
        detail: 'Saldo tagihan berkurang otomatis, kuitansi siap cetak, dan koreksi dilakukan melalui reversal beralasan.',
      },
    ],
  },
  distribusi: {
    label: 'Distribusi Buku & Seragam',
    subtitle: 'Mencegah selisih stok dan memudahkan pelacakan siswa yang belum mengambil barang.',
    steps: [
      {
        step: '01',
        title: 'Catat Master Barang & Stok Masuk',
        detail: 'Petugas memasukkan daftar paket buku dan seragam per ukuran beserta stok awal gudang.',
      },
      {
        step: '02',
        title: 'Tetapkan Alokasi Siswa',
        detail: 'Alokasi barang per siswa atau per kelas dicatat agar batas pengambilan selalu terukur.',
      },
      {
        step: '03',
        title: 'Serah Terima Penuh atau Sebagian',
        detail: 'Petugas mencatat pengambilan bertanggal; sistem menolak jumlah yang melebihi alokasi atau stok.',
      },
      {
        step: '04',
        title: 'Rekap Per Kelas & Reminder',
        detail: 'Daftar siswa belum ambil tampil per kelas dan pengingat in-app dapat dikirim ke wali terkait.',
      },
    ],
  },
};

const PLANS = [
  {
    code: 'starter',
    name: 'Starter Sekolah',
    audience: 'Untuk TK & SD skala rintisan hingga 200 siswa aktif',
    monthly: 'Rp 450.000',
    yearly: 'Rp 4.500.000',
    maxStudents: 'Hingga 200 siswa aktif',
    recommended: false,
    features: [
      'Ruang tenant terisolasi & branding sekolah',
      'Master data, Student 360° & kepegawaian',
      'Tagihan SPP manual, cicilan, kuitansi & reversal',
      'Distribusi buku & seragam dengan kontrol stok',
      'Parent Portal mobile-first & reminder in-app',
    ],
  },
  {
    code: 'growth',
    name: 'Growth Terpadu',
    audience: 'Untuk sekolah swasta berkembang hingga 600 siswa aktif',
    monthly: 'Rp 950.000',
    yearly: 'Rp 9.500.000',
    maxStudents: 'Hingga 600 siswa aktif',
    recommended: true,
    features: [
      'Seluruh fitur paket Starter Sekolah',
      'Laporan penerimaan & tunggakan per kelas + ekspor',
      'Multi-role lanjutan & audit log administratif lengkap',
      'Prioritas aktivasi modul Fase 2 (Absensi & Rapor)',
      'Pendampingan onboarding & migrasi data awal',
    ],
  },
  {
    code: 'foundation',
    name: 'Yayasan Enterprise',
    audience: 'Untuk yayasan multi-jenjang hingga 2.000 siswa aktif',
    monthly: 'Rp 1.850.000',
    yearly: 'Rp 18.500.000',
    maxStudents: 'Hingga 2.000 siswa aktif',
    recommended: false,
    features: [
      'Seluruh fitur paket Growth Terpadu',
      'Dukungan koordinasi multi-jenjang (TK, SD, SMP, SMA/SMK)',
      'Akses penuh seluruh modul Fase 2 & Fase 3 (CBT, PPDB)',
      'Konfigurasi grace period & kebijakan retensi khusus',
      'Dukungan tiket prioritas & bantuan ekspor arsip data',
    ],
  },
];

const FAQS = [
  {
    q: 'Apakah SekolahHub terhubung dengan Virtual Account, QRIS, atau payment gateway otomatis?',
    a: 'Tidak. Sesuai batasan produk pada PDD, pembayaran tagihan sekolah maupun langganan SaaS dicatat secara manual. Wali murid membayar tunai atau transfer ke rekening sekolah di luar sistem lalu mengunggah bukti untuk diverifikasi oleh bendahara.',
  },
  {
    q: 'Apakah bukti transfer yang masih pending langsung masuk ke laporan penerimaan SPP?',
    a: 'Tidak pernah. Sistem memisahkan secara tegas antara penerimaan terverifikasi, sisa tagihan neto, jumlah siswa, dan transaksi pending. Hanya pembayaran berstatus Verified yang mengurangi saldo tagihan dan masuk ke perhitungan collection rate nominal.',
  },
  {
    q: 'Bagaimana jika bukti transfer dari wali murid salah nominal atau perlu koreksi setelah diverifikasi?',
    a: 'Jika bukti belum tepat, bendahara dapat menolaknya disertai alasan agar wali dapat mengajukan ulang. Jika pembayaran sudah terverifikasi namun perlu dikoreksi, bendahara menjalankan aksi Reversal dengan alasan wajib yang tercatat permanen pada audit log.',
  },
  {
    q: 'Bagaimana jaminan pemisahan data antar sekolah dalam satu platform SaaS?',
    a: 'Seluruh data operasional terikat pada tenant masing-masing. Setiap permintaan API, kueri database, dan ekspor laporan memvalidasi keanggotaan tenant dan peran pengguna di sisi server. Owner SaaS sendiri tidak memiliki akses bebas ke data anak.',
  },
  {
    q: 'Apa yang terjadi pada data sekolah apabila masa langganan berakhir?',
    a: 'Data sekolah tidak dihapus saat langganan berakhir. Sistem menerapkan masa tenggang (grace period) dan dapat beralih ke mode baca-saja (read-only) hingga invoice langganan diverifikasi kembali, dengan hak ekspor data tetap terjaga.',
  },
];

export const LoginScreen: React.FC<LoginScreenProps> = ({ checkingAuth = false }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [activePortal, setActivePortal] = useState<PortalKey>('backoffice');
  const [activeWorkflow, setActiveWorkflow] = useState<WorkflowKey>('pembayaran');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Pilot inquiry form state
  const [schoolName, setSchoolName] = useState('');
  const [jenjang, setJenjang] = useState('SD');
  const [studentRange, setStudentRange] = useState('200–600 siswa');
  const [selectedPlan, setSelectedPlan] = useState('Growth Terpadu');
  const [picName, setPicName] = useState('');
  const [contact, setContact] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSubmitted, setFormSubmitted] = useState(false);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.';
      if (!message.includes('popup-closed-by-user')) {
        setError('Proses masuk Google dibatalkan atau mengalami kendala. Silakan coba lagi.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSelectPlanForInquiry = (planName: string) => {
    setSelectedPlan(planName);
    setFormSubmitted(false);
    const el = document.getElementById('kontak');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handlePilotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolName.trim() || !picName.trim() || !contact.trim()) {
      setFormError('Mohon lengkapi nama sekolah, nama PIC, dan email atau nomor kontak aktif.');
      return;
    }
    setFormError(null);
    setFormSubmitted(true);
  };

  const currentPortal = PORTALS.find((p) => p.key === activePortal) ?? PORTALS[0];
  const currentWorkflow = WORKFLOWS[activeWorkflow];

  return (
    <div className="min-h-screen bg-[#F7F9FC] text-[#172438] flex flex-col">
      {/* Top Bar — Strict 3-Zone Contract */}
      <header className="sticky top-0 z-30 w-full border-b border-[#E3EAF2] bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-5 py-3.5 sm:px-6">
          <a
            href="#beranda"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus:outline-none"
          >
            <img src="/icon.svg" alt="SekolahHub" className="h-7 w-7 rounded-lg" />
            <span className="font-['Plus_Jakarta_Sans'] text-lg font-bold tracking-tight text-[#172438]">
              SekolahHub
            </span>
          </a>

          <nav
            aria-label="Navigasi utama"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#55657B]"
          >
            <a href="#ekosistem" className="hover:text-[#172438] transition-colors whitespace-nowrap">
              Ekosistem
            </a>
            <a href="#modul" className="hover:text-[#172438] transition-colors whitespace-nowrap">
              Fitur MVP
            </a>
            <a href="#alur" className="hover:text-[#172438] transition-colors whitespace-nowrap">
              Alur Kerja
            </a>
            <a href="#paket" className="hover:text-[#172438] transition-colors whitespace-nowrap">
              Paket
            </a>
            <a href="#faq" className="hover:text-[#172438] transition-colors whitespace-nowrap">
              Tanya Jawab
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#14617F] transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {loading ? 'Memproses...' : 'Masuk dengan Google'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="inline-flex md:hidden items-center justify-center rounded-lg border border-[#DCE5F0] p-2 text-[#324358] hover:bg-[#F3F7FB]"
              aria-label="Buka menu navigasi"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile navigation drawer */}
        {mobileMenuOpen && (
          <nav className="border-t border-[#E8EEF5] bg-white px-5 py-3 md:hidden">
            <div className="flex flex-col gap-2 text-sm font-medium text-[#4B5B70]">
              {[
                { href: '#ekosistem', label: 'Ekosistem 5 Portal' },
                { href: '#modul', label: 'Fitur MVP & Peta Jalan' },
                { href: '#alur', label: 'Alur Operasional' },
                { href: '#paket', label: 'Paket Langganan' },
                { href: '#faq', label: 'Tanya Jawab & Pilot' },
              ].map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-lg px-2 py-2 hover:bg-[#F4F8FB] hover:text-[#172438]"
                >
                  {item.label}
                </a>
              ))}
            </div>
          </nav>
        )}
      </header>

      <main id="beranda" className="flex-1">
        {/* HERO SECTION */}
        <section className="mx-auto max-w-6xl px-5 pt-10 pb-14 sm:px-6 lg:pt-14 lg:pb-20">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Left Copy */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className="lg:col-span-6"
            >
              <p className="text-xs font-semibold tracking-wide text-[#1B7A9E]">
                Platform Manajemen Sekolah SaaS · TK, SD, SMP, SMA & SMK
              </p>
              <h1 className="mt-3 text-[2rem] font-bold tracking-tight text-[#172438] sm:text-[2.6rem] lg:text-[2.85rem] leading-[1.14]">
                Satu sistem tenang untuk administrasi, tagihan SPP, dan komunikasi sekolah.
              </h1>
              <p className="mt-5 text-[15.5px] text-[#4B5B70] leading-relaxed">
                Gantikan tumpukan Excel yang terpisah dan rekap tunggakan berulang. SekolahHub
                menyatukan data siswa, distribusi buku dan seragam, pencatatan pembayaran manual
                dengan verifikasi bendahara, serta Parent Portal yang aman pada ruang data
                terisolasi untuk tiap sekolah.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={handleGoogleSignIn}
                  disabled={loading}
                  className="inline-flex items-center gap-2.5 rounded-lg bg-[#1B7A9E] px-5 py-3 text-sm font-semibold text-white hover:bg-[#14617F] transition-colors disabled:opacity-60"
                >
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.48-1.74 4.35-5.27 4.35-3.17 0-5.76-2.63-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.1 14.69 3.2 12.17 3.2 7.21 3.2 3.2 7.21 3.2 12.5s4.01 9.3 8.97 9.3c5.18 0 8.62-3.64 8.62-8.77 0-.59-.07-1.04-.14-1.93z"
                    />
                  </svg>
                  <span>
                    {loading
                      ? 'Menghubungkan akun...'
                      : checkingAuth
                        ? 'Masuk ke Ruang Kerja'
                        : 'Masuk & Coba Demo 5 Portal'}
                  </span>
                </motion.button>
                <a
                  href="#kontak"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFEC] bg-white px-4 py-3 text-sm font-semibold text-[#2B3D54] hover:border-[#B7C8DC] hover:bg-[#F8FAFD] transition-colors"
                >
                  <span>Ajukan Pilot Sekolah</span>
                  <ArrowRight className="h-4 w-4 text-[#1B7A9E]" />
                </a>
                <PWAInstallButton />
              </div>

              <p className="mt-3.5 text-xs text-[#64748B]">
                Web responsif & PWA · Bahasa Indonesia · Pembayaran dicatat manual tanpa payment gateway
              </p>

              {error && (
                <p className="mt-3 text-sm font-medium text-[#C43E4B]" role="alert">
                  {error}
                </p>
              )}

              {/* Compact 3-Metric Operational Strip */}
              <div className="mt-8 grid grid-cols-3 gap-4 border-t border-[#E3EAF2] pt-6">
                <div>
                  <p className="font-mono text-xl font-bold text-[#172438] tabular-nums">5 Portal</p>
                  <p className="mt-0.5 text-xs text-[#55657B]">Owner, Backoffice, Guru, Siswa, Wali</p>
                </div>
                <div>
                  <p className="font-mono text-xl font-bold text-[#172438] tabular-nums">M01–M10</p>
                  <p className="mt-0.5 text-xs text-[#55657B]">Fondasi administrasi & keuangan MVP</p>
                </div>
                <div>
                  <p className="font-mono text-xl font-bold text-[#172438] tabular-nums">2 Sekolah</p>
                  <p className="mt-0.5 text-xs text-[#55657B]">Data demo terisolasi siap diuji</p>
                </div>
              </div>
            </motion.div>

            {/* Right Interactive Product Preview */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: 0.08, ease: 'easeOut' }}
              className="lg:col-span-6"
            >
              <LandingPreview />
            </motion.div>
          </div>
        </section>

        {/* SECTION 1: MASALAH & EKOSISTEM 5 PORTAL */}
        <section id="ekosistem" className="border-y border-[#E3EAF2] bg-white py-16 lg:py-20">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            {/* Problem -> Solution Clarity */}
            <div className="max-w-3xl">
              <p className="text-xs font-semibold text-[#1B7A9E]">
                01 · Masalah yang Diselesaikan
              </p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#172438] sm:text-3xl">
                Dirancang khusus untuk realitas operasional sekolah swasta dan yayasan di Indonesia.
              </h2>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-6 border-b border-[#E8EEF5] pb-12 md:grid-cols-3">
              <div>
                <p className="text-sm font-bold text-[#172438]">Data tersebar di banyak berkas Excel</p>
                <p className="mt-2 text-sm text-[#55657B] leading-relaxed">
                  Disatukan ke dalam master data terstruktur, Student 360° Profile, dan riwayat kelas
                  berbasis enrollment agar arsip mutasi maupun kenaikan kelas tidak hilang.
                </p>
              </div>
              <div>
                <p className="text-sm font-bold text-[#172438]">Rekap tunggakan & barang memakan waktu</p>
                <p className="mt-2 text-sm text-[#55657B] leading-relaxed">
                  Generate tagihan SPP anti-duplikat, verifikasi bukti transfer oleh bendahara, serta
                  pencatatan serah terima buku dan seragam dengan validasi stok otomatis.
                </p>
              </div>
              <div>
                <p className="text-sm font-bold text-[#172438]">Informasi keluarga belum terpusat</p>
                <p className="mt-2 text-sm text-[#55657B] leading-relaxed">
                  Wali murid melihat tagihan, mengunggah bukti transfer, dan memantau pengumuman
                  melalui Parent Portal, sementara kepala sekolah memantau indikator operasional dari satu layar.
                </p>
              </div>
            </div>

            {/* Interactive 5-Portal Ecosystem Explorer */}
            <div className="mt-12">
              <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#1B7A9E]">
                    02 · Ekosistem & Prinsip Akses
                  </p>
                  <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#172438] sm:text-3xl">
                    Lima portal dalam satu akun multi-role.
                  </h2>
                </div>
                <p className="max-w-md text-sm text-[#55657B]">
                  Saat Anda masuk dengan Google, sistem menyiapkan akses uji pada dua sekolah fiktif
                  terisolasi: <strong className="text-[#172438]">SDIT Cahaya Nusantara</strong> dan{' '}
                  <strong className="text-[#172438]">SMA Harapan Bangsa</strong>.
                </p>
              </div>

              <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Left Vertical Tab Selector with animated layoutId indicator */}
                <div className="lg:col-span-4 flex flex-row gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
                  {PORTALS.map((portal) => {
                    const Icon = portal.icon;
                    const isActive = portal.key === activePortal;
                    return (
                      <button
                        key={portal.key}
                        type="button"
                        onClick={() => setActivePortal(portal.key)}
                        className={`relative flex items-center gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors shrink-0 lg:w-full ${
                          isActive
                            ? 'border-[#1B7A9E] text-[#172438]'
                            : 'border-[#E8EEF5] bg-white text-[#4B5B70] hover:border-[#CFDCEB] hover:bg-[#FAFBFD]'
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="portal-tab-indicator"
                            transition={{ duration: 0.2, ease: 'easeOut' }}
                            className="absolute inset-0 rounded-xl bg-[#F2F9FC]"
                          />
                        )}
                        <Icon
                          className={`relative z-10 h-4 w-4 shrink-0 ${
                            isActive ? 'text-[#1B7A9E]' : 'text-[#64748B]'
                          }`}
                        />
                        <div className="relative z-10 min-w-0">
                          <p className="text-sm font-semibold whitespace-nowrap lg:whitespace-normal">
                            {portal.label}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Right Portal Detail Panel */}
                <div className="lg:col-span-8 rounded-2xl border border-[#E3EAF2] bg-[#FAFBFD] p-6 sm:p-8 flex flex-col justify-between">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={currentPortal.key}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.18, ease: 'easeOut' }}
                      className="flex flex-col justify-between h-full"
                    >
                      <div>
                        <p className="text-xs font-semibold text-[#1B7A9E]">{currentPortal.audience}</p>
                        <h3 className="mt-1.5 text-xl font-bold text-[#172438]">
                          {currentPortal.title}
                        </h3>
                        <p className="mt-2.5 text-sm text-[#4B5B70] leading-relaxed">
                          {currentPortal.summary}
                        </p>

                        <ul className="mt-6 space-y-2.5">
                          {currentPortal.capabilities.map((cap) => (
                            <li key={cap} className="flex items-start gap-2.5 text-sm text-[#2B3D54]">
                              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#1E8255]" />
                              <span>{cap}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-7 flex items-start gap-2.5 border-t border-[#E3EAF2] pt-4 text-xs text-[#4B5B70]">
                        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#1B7A9E]" />
                        <p className="leading-relaxed">
                          <strong className="text-[#172438]">Prinsip Akses Server-Side: </strong>
                          {currentPortal.accessRule}
                        </p>
                      </div>
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: MODUL MVP & TRANSPARANSI PETA JALAN */}
        <section id="modul" className="mx-auto max-w-6xl px-5 py-16 sm:px-6 lg:py-20">
          <div className="max-w-3xl">
            <p className="text-xs font-semibold text-[#1B7A9E]">03 · Ruang Lingkup MVP (M01–M10)</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#172438] sm:text-3xl">
              Dibangun bertahap mulai dari fondasi administrasi dan keuangan yang paling kritis.
            </h2>
            <p className="mt-3 text-sm text-[#4B5B70] leading-relaxed">
              Setiap aturan bisnis inti—seperti pencegahan tagihan ganda, pemisahan bukti pending dari
              penerimaan, serta audit reversal—diterapkan sejak hari pertama.
            </p>
          </div>

          {/* Numbered Editorial 2-Column Capability Grid with subtle staggered fade-up */}
          <div className="mt-10 grid grid-cols-1 gap-x-10 gap-y-8 md:grid-cols-2">
            {MVP_MODULES.map((mod, idx) => (
              <motion.div
                key={mod.code}
                initial={{ opacity: 0, y: 10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.2, delay: Math.min(idx * 0.04, 0.2), ease: 'easeOut' }}
                className="border-t border-[#DCE5F0] pt-5"
              >
                <div className="flex items-baseline justify-between gap-4">
                  <span className="font-mono text-xs font-semibold text-[#1B7A9E]">
                    {mod.num} {mod.code}
                  </span>
                </div>
                <h3 className="mt-1.5 text-base font-bold text-[#172438]">{mod.title}</h3>
                <p className="mt-2 text-sm text-[#4B5B70] leading-relaxed">{mod.desc}</p>
              </motion.div>
            ))}
          </div>

          {/* Transparent Product Scope & Roadmap Table */}
          <div className="mt-14 rounded-2xl border border-[#E3EAF2] bg-white p-6 sm:p-8">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
              <h3 className="text-lg font-bold text-[#172438]">
                Transparansi Ketersediaan Modul & Batasan Produk
              </h3>
              <span className="text-xs text-[#64748B]">
                Sesuai PDD SekolahHub Draft v1.0
              </span>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-6 divide-y divide-[#EEF2F7] md:grid-cols-4 md:divide-x md:divide-y-0">
              <div className="pt-4 first:pt-0 md:pt-0 md:pr-5">
                <p className="text-xs font-bold uppercase tracking-wide text-[#1E8255]">
                  Aktif di MVP
                </p>
                <ul className="mt-3 space-y-1.5 text-xs text-[#324358] leading-relaxed">
                  <li>Tenant, paket & subscription manual</li>
                  <li>Auth multi-role & RBAC server-side</li>
                  <li>Master data, siswa/wali & pegawai</li>
                  <li>Distribusi buku & seragam</li>
                  <li>Billing manual, verifikasi & reversal</li>
                  <li>Laporan SPP & reminder in-app</li>
                  <li>Parent Portal dasar</li>
                </ul>
              </div>

              <div className="pt-4 md:pt-0 md:px-5">
                <p className="text-xs font-bold uppercase tracking-wide text-[#1B7A9E]">
                  Fase 2 · Berikutnya
                </p>
                <ul className="mt-3 space-y-1.5 text-xs text-[#4B5B70] leading-relaxed">
                  <li>Absensi harian & per mata pelajaran</li>
                  <li>Pengajuan izin wali & absensi pegawai</li>
                  <li>Jadwal, bobot nilai dinamis & nilai akhir</li>
                  <li>Review wali kelas & approval kepala sekolah</li>
                  <li>Publikasi & ekspor PDF rapor</li>
                </ul>
              </div>

              <div className="pt-4 md:pt-0 md:px-5">
                <p className="text-xs font-bold uppercase tracking-wide text-[#55657B]">
                  Fase 3 · Lanjutan
                </p>
                <ul className="mt-3 space-y-1.5 text-xs text-[#4B5B70] leading-relaxed">
                  <li>Materi kelas & manajemen tugas</li>
                  <li>Ujian online (CBT) dengan timer server</li>
                  <li>PPDB online hingga konversi siswa aktif</li>
                  <li>Integrasi resmi WhatsApp notifikasi</li>
                </ul>
              </div>

              <div className="pt-4 md:pt-0 md:pl-5">
                <p className="text-xs font-bold uppercase tracking-wide text-[#8C5410]">
                  Di Luar Ruang Lingkup
                </p>
                <ul className="mt-3 space-y-1.5 text-xs text-[#55657B] leading-relaxed">
                  <li>Payment gateway, VA, QRIS & bank otomatis</li>
                  <li>Akuntansi lengkap & payroll</li>
                  <li>Integrasi Dapodik & aplikasi native</li>
                  <li>Face recognition & AI proctoring</li>
                  <li>Perpustakaan & kantin</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: ALUR OPERASIONAL UTAMA */}
        <section id="alur" className="border-y border-[#E3EAF2] bg-white py-16 lg:py-20">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold text-[#1B7A9E]">04 · Alur Operasional Utama</p>
                <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#172438] sm:text-3xl">
                  Proses kerja rapi dari onboarding hingga serah terima barang.
                </h2>
              </div>

              {/* Clean segmented workflow switcher with layoutId indicator */}
              <div className="inline-flex flex-wrap rounded-xl border border-[#DCE5F0] bg-[#F7F9FC] p-1 text-xs font-semibold">
                {(Object.keys(WORKFLOWS) as WorkflowKey[]).map((key) => {
                  const isActive = activeWorkflow === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActiveWorkflow(key)}
                      className={`relative rounded-lg px-3.5 py-2 transition-colors ${
                        isActive ? 'text-[#14617F]' : 'text-[#55657B] hover:text-[#172438]'
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="workflow-tab-indicator"
                          transition={{ duration: 0.2, ease: 'easeOut' }}
                          className="absolute inset-0 rounded-lg bg-white shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{WORKFLOWS[key].label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <p className="mt-4 text-sm text-[#55657B]">{currentWorkflow.subtitle}</p>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeWorkflow}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4"
              >
                {currentWorkflow.steps.map((item) => (
                  <div
                    key={item.step}
                    className="rounded-xl border border-[#E3EAF2] bg-[#FAFBFD] p-5 flex flex-col justify-between"
                  >
                    <div>
                      <span className="font-mono text-xs font-bold text-[#1B7A9E]">
                        Langkah {item.step}
                      </span>
                      <h3 className="mt-2 text-base font-bold text-[#172438]">{item.title}</h3>
                      <p className="mt-2 text-sm text-[#4B5B70] leading-relaxed">{item.detail}</p>
                    </div>
                  </div>
                ))}
              </motion.div>
            </AnimatePresence>
          </div>
        </section>

        {/* SECTION 4: PAKET LANGGANAN */}
        <section id="paket" className="mx-auto max-w-6xl px-5 py-16 sm:px-6 lg:py-20">
          <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold text-[#1B7A9E]">05 · Paket Langganan Sekolah</p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#172438] sm:text-3xl">
                Tarif transparan sesuai kapasitas siswa, tanpa biaya transaksi otomatis.
              </h2>
              <p className="mt-2 text-sm text-[#4B5B70]">
                Invoice langganan diterbitkan berkala dan diverifikasi manual oleh tim SekolahHub.
                Data lama sekolah tidak pernah dihapus saat masa paket berakhir.
              </p>
            </div>

            {/* Monthly / Yearly Toggle */}
            <div className="inline-flex self-start rounded-xl border border-[#DCE5F0] bg-white p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`rounded-lg px-3.5 py-2 transition-colors ${
                  billingCycle === 'monthly'
                    ? 'bg-[#EAF5F9] text-[#14617F]'
                    : 'text-[#55657B] hover:text-[#172438]'
                }`}
              >
                Bulanan
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('yearly')}
                className={`rounded-lg px-3.5 py-2 transition-colors ${
                  billingCycle === 'yearly'
                    ? 'bg-[#EAF5F9] text-[#14617F]'
                    : 'text-[#55657B] hover:text-[#172438]'
                }`}
              >
                Tahunan (Hemat 2 Bulan)
              </button>
            </div>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
            {PLANS.map((plan) => (
              <div
                key={plan.code}
                className={`rounded-2xl border bg-white p-6 sm:p-7 flex flex-col justify-between ${
                  plan.recommended
                    ? 'border-[#1B7A9E] shadow-[0_14px_38px_-24px_rgba(27,122,158,0.35)]'
                    : 'border-[#E3EAF2]'
                }`}
              >
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-lg font-bold text-[#172438]">{plan.name}</h3>
                    {plan.recommended && (
                      <span className="text-xs font-semibold text-[#1B7A9E]">Paling Populer</span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs text-[#55657B] leading-relaxed">{plan.audience}</p>

                  <div className="mt-5 border-y border-[#EEF2F7] py-4">
                    <p className="font-mono text-2xl font-bold text-[#172438] tabular-nums">
                      {billingCycle === 'monthly' ? plan.monthly : plan.yearly}
                      <span className="ml-1 font-sans text-xs font-normal text-[#64748B]">
                        {billingCycle === 'monthly' ? '/ bulan' : '/ tahun'}
                      </span>
                    </p>
                    <p className="mt-1 text-xs font-medium text-[#1B7A9E]">{plan.maxStudents}</p>
                  </div>

                  <ul className="mt-5 space-y-2.5">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5 text-sm text-[#324358]">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#1E8255]" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-7 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectPlanForInquiry(plan.name)}
                    className={`w-full rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${
                      plan.recommended
                        ? 'bg-[#1B7A9E] text-white hover:bg-[#14617F]'
                        : 'border border-[#D4DFEC] bg-white text-[#172438] hover:bg-[#F7F9FC]'
                    }`}
                  >
                    Ajukan Pilot {plan.name}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION 5: KEAMANAN, FAQ & FORMULIR PILOT */}
        <section id="faq" className="border-t border-[#E3EAF2] bg-white py-16 lg:py-20">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="grid grid-cols-1 gap-12 lg:grid-cols-12">
              {/* Left: Security Principles + FAQ */}
              <div className="lg:col-span-6 space-y-10">
                <div>
                  <p className="text-xs font-semibold text-[#1B7A9E]">
                    06 · Keamanan, UU PDP & Target Pilot
                  </p>
                  <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#172438]">
                    Privasi data anak dan keandalan operasional menjadi fondasi utama.
                  </h2>
                  <div className="mt-5 grid grid-cols-2 gap-4 rounded-xl border border-[#E8EEF5] bg-[#FAFBFD] p-4 sm:grid-cols-4">
                    <div>
                      <p className="font-mono text-lg font-bold text-[#172438] tabular-nums">-70%</p>
                      <p className="text-[11px] text-[#55657B]">Target waktu rekap SPP</p>
                    </div>
                    <div>
                      <p className="font-mono text-lg font-bold text-[#172438] tabular-nums">80%</p>
                      <p className="text-[11px] text-[#55657B]">Target aktivasi wali</p>
                    </div>
                    <div>
                      <p className="font-mono text-lg font-bold text-[#172438] tabular-nums">90%</p>
                      <p className="text-[11px] text-[#55657B]">Retensi sekolah 3 bulan</p>
                    </div>
                    <div>
                      <p className="font-mono text-lg font-bold text-[#1E8255] tabular-nums">0</p>
                      <p className="text-[11px] text-[#55657B]">Kebocoran lintas tenant</p>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-base font-bold text-[#172438]">Pertanyaan yang Sering Diajukan</h3>
                  <div className="mt-4 divide-y divide-[#E8EEF5] border-y border-[#E8EEF5]">
                    {FAQS.map((item, idx) => {
                      const isOpen = openFaq === idx;
                      return (
                        <div key={item.q} className="py-3.5">
                          <button
                            type="button"
                            onClick={() => setOpenFaq(isOpen ? null : idx)}
                            className="flex w-full items-center justify-between gap-4 text-left text-sm font-semibold text-[#172438] hover:text-[#1B7A9E]"
                            aria-expanded={isOpen}
                          >
                            <span>{item.q}</span>
                            <ChevronDown
                              className={`h-4 w-4 shrink-0 text-[#64748B] transition-transform ${
                                isOpen ? 'rotate-180 text-[#1B7A9E]' : ''
                              }`}
                            />
                          </button>
                          {isOpen && (
                            <p className="mt-2.5 pr-6 text-sm text-[#4B5B70] leading-relaxed">
                              {item.a}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right: School Pilot / Onboarding Inquiry Form */}
              <div id="kontak" className="lg:col-span-6">
                <div className="rounded-2xl border border-[#DCE5F0] bg-[#FAFBFD] p-6 sm:p-8">
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#1B7A9E]" />
                    <div>
                      <h3 className="text-lg font-bold text-[#172438]">
                        Ajukan Onboarding Pilot Sekolah
                      </h3>
                      <p className="mt-1 text-sm text-[#55657B]">
                        Isi ringkasan profil sekolah Anda untuk menyiapkan konfigurasi tenant, atau
                        langsung masuk menggunakan akun Google untuk mencoba demo 5 portal.
                      </p>
                    </div>
                  </div>

                  {formSubmitted ? (
                    <div className="mt-6 rounded-xl border border-[#C6E6D7] bg-[#F2FBF7] p-5 space-y-3">
                      <p className="text-sm font-bold text-[#146542]">
                        Ringkasan Pengajuan Pilot Tercatat
                      </p>
                      <p className="text-sm text-[#2A4D3E] leading-relaxed">
                        Terima kasih, <strong>{picName}</strong>. Profil{' '}
                        <strong>
                          {schoolName} ({jenjang}, {studentRange})
                        </strong>{' '}
                        untuk paket <strong>{selectedPlan}</strong> telah disiapkan. Anda juga dapat
                        langsung masuk menggunakan akun Google di bawah ini untuk mencoba lingkungan
                        demo multi-tenant SekolahHub sekarang juga.
                      </p>
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={handleGoogleSignIn}
                          disabled={loading}
                          className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#14617F]"
                        >
                          Masuk ke Demo dengan Google
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormSubmitted(false)}
                          className="text-xs font-semibold text-[#146542] underline underline-offset-2"
                        >
                          Ubah data pengajuan
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handlePilotSubmit} className="mt-6 space-y-4">
                      <div>
                        <label
                          htmlFor="school-name"
                          className="block text-xs font-semibold text-[#324358]"
                        >
                          Nama Sekolah / Yayasan
                        </label>
                        <input
                          id="school-name"
                          type="text"
                          value={schoolName}
                          onChange={(e) => setSchoolName(e.target.value)}
                          placeholder="Contoh: SDIT Pelita Harapan"
                          className="mt-1.5 w-full rounded-lg border border-[#D4DFEC] bg-white px-3.5 py-2.5 text-sm text-[#172438] placeholder:text-[#8A99AD] focus:border-[#1B7A9E] focus:outline-none"
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="jenjang"
                            className="block text-xs font-semibold text-[#324358]"
                          >
                            Jenjang Pendidikan
                          </label>
                          <select
                            id="jenjang"
                            value={jenjang}
                            onChange={(e) => setJenjang(e.target.value)}
                            className="mt-1.5 w-full rounded-lg border border-[#D4DFEC] bg-white px-3.5 py-2.5 text-sm text-[#172438] focus:border-[#1B7A9E] focus:outline-none"
                          >
                            <option value="TK">TK / PAUD</option>
                            <option value="SD">SD / MI</option>
                            <option value="SMP">SMP / MTs</option>
                            <option value="SMA">SMA / MA</option>
                            <option value="SMK">SMK</option>
                            <option value="Yayasan Multi-Jenjang">Yayasan Multi-Jenjang</option>
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="student-range"
                            className="block text-xs font-semibold text-[#324358]"
                          >
                            Perkiraan Jumlah Siswa
                          </label>
                          <select
                            id="student-range"
                            value={studentRange}
                            onChange={(e) => setStudentRange(e.target.value)}
                            className="mt-1.5 w-full rounded-lg border border-[#D4DFEC] bg-white px-3.5 py-2.5 text-sm text-[#172438] focus:border-[#1B7A9E] focus:outline-none"
                          >
                            <option value="Di bawah 200 siswa">Di bawah 200 siswa</option>
                            <option value="200–600 siswa">200–600 siswa</option>
                            <option value="600–2.000 siswa">600–2.000 siswa</option>
                            <option value="Lebih dari 2.000 siswa">Lebih dari 2.000 siswa</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="plan-select"
                          className="block text-xs font-semibold text-[#324358]"
                        >
                          Paket yang Diminati
                        </label>
                        <select
                          id="plan-select"
                          value={selectedPlan}
                          onChange={(e) => setSelectedPlan(e.target.value)}
                          className="mt-1.5 w-full rounded-lg border border-[#D4DFEC] bg-white px-3.5 py-2.5 text-sm text-[#172438] focus:border-[#1B7A9E] focus:outline-none"
                        >
                          <option value="Starter Sekolah">Starter Sekolah (Hingga 200 siswa)</option>
                          <option value="Growth Terpadu">Growth Terpadu (Hingga 600 siswa)</option>
                          <option value="Yayasan Enterprise">
                            Yayasan Enterprise (Hingga 2.000 siswa)
                          </option>
                        </select>
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="pic-name"
                            className="block text-xs font-semibold text-[#324358]"
                          >
                            Nama & Jabatan PIC
                          </label>
                          <input
                            id="pic-name"
                            type="text"
                            value={picName}
                            onChange={(e) => setPicName(e.target.value)}
                            placeholder="Contoh: Ibu Rina (Bendahara)"
                            className="mt-1.5 w-full rounded-lg border border-[#D4DFEC] bg-white px-3.5 py-2.5 text-sm text-[#172438] placeholder:text-[#8A99AD] focus:border-[#1B7A9E] focus:outline-none"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="contact-info"
                            className="block text-xs font-semibold text-[#324358]"
                          >
                            Email atau Nomor Kontak
                          </label>
                          <input
                            id="contact-info"
                            type="text"
                            value={contact}
                            onChange={(e) => setContact(e.target.value)}
                            placeholder="admin@sekolah.sch.id"
                            className="mt-1.5 w-full rounded-lg border border-[#D4DFEC] bg-white px-3.5 py-2.5 text-sm text-[#172438] placeholder:text-[#8A99AD] focus:border-[#1B7A9E] focus:outline-none"
                          />
                        </div>
                      </div>

                      {formError && (
                        <p className="text-xs font-medium text-[#C43E4B]" role="alert">
                          {formError}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                        <button
                          type="submit"
                          className="rounded-lg bg-[#1B7A9E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#14617F] transition-colors"
                        >
                          Siapkan Pengajuan Pilot
                        </button>
                        <button
                          type="button"
                          onClick={handleGoogleSignIn}
                          disabled={loading}
                          className="text-xs font-semibold text-[#1B7A9E] hover:text-[#14617F]"
                        >
                          Atau langsung masuk dengan Google →
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* QUIET FOOTER */}
      <footer className="border-t border-[#E3EAF2] bg-[#F7F9FC]">
        <div className="mx-auto max-w-6xl px-5 py-10 sm:px-6">
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="flex items-center gap-2.5">
                <img src="/icon.svg" alt="SekolahHub" className="h-6 w-6 rounded-md" />
                <span className="font-['Plus_Jakarta_Sans'] text-base font-bold text-[#172438]">
                  SekolahHub
                </span>
              </div>
              <p className="mt-2 max-w-md text-xs text-[#55657B] leading-relaxed">
                Platform Manajemen Sekolah SaaS multi-tenant berbasis web responsif dan PWA untuk
                sekolah swasta serta yayasan pendidikan di Indonesia.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-[#55657B]">
              <a href="#ekosistem" className="hover:text-[#172438]">
                Ekosistem
              </a>
              <a href="#modul" className="hover:text-[#172438]">
                Fitur MVP
              </a>
              <a href="#alur" className="hover:text-[#172438]">
                Alur Kerja
              </a>
              <a href="#paket" className="hover:text-[#172438]">
                Paket
              </a>
              <a href="#faq" className="hover:text-[#172438]">
                Tanya Jawab
              </a>
              <PWAInstallButton />
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-2 border-t border-[#E3EAF2] pt-5 text-xs text-[#64748B] sm:flex-row sm:items-center sm:justify-between">
            <span>
              SekolahHub · Draft v1.0 · Pembayaran manual tanpa payment gateway otomatis
            </span>
            <span>
              Data demo menggunakan profil sekolah & siswa fiktif (UU PDP compliant)
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};
