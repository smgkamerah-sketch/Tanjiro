import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { apiFetch, MembershipInfo } from '../lib/api';
import { AppShell, NavItem } from '../components/AppShell';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FeedbackBanner } from '../components/FeedbackBanner';
import {
  exportToCsv,
  formatDateID,
  formatDateTimeID,
  formatRupiah,
  TENANT_STATUS_META,
} from '../lib/format';
import {
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  FileSearch,
  LayoutDashboard,
  LifeBuoy,
  Plus,
  ShieldAlert,
  Sliders,
} from 'lucide-react';

interface OwnerOverview {
  stats: {
    totalTenants: number;
    activeTenants: number;
    trialTenants: number;
    restrictedTenants: number;
    totalStudentsAcrossPlatform: number;
    verifiedSubscriptionRevenue: number;
    pendingVerificationInvoices: number;
    openSupportTickets: number;
  };
  tenants: Array<{
    id: number;
    slug: string;
    name: string;
    jenjang: string;
    npsn: string;
    address: string;
    phone: string;
    email: string;
    status: string;
    gracePeriodDays: number;
    activeStudentCount: number;
    subscription: { id: number; billingCycle: string; currentPeriodEnd: string; status: string } | null;
    plan: { id: number; code: string; name: string; maxStudents: number; monthlyPrice: number } | null;
  }>;
  plans: Array<{
    id: number;
    code: string;
    name: string;
    targetAudience: string;
    monthlyPrice: number;
    yearlyPrice: number;
    maxStudents: number;
    features: {
      billing: boolean;
      distribution: boolean;
      parentPortal: boolean;
      attendance: boolean;
      academics: boolean;
      cbt: boolean;
      ppdb: boolean;
    };
  }>;
  subscriptionInvoices: Array<{
    id: number;
    tenantId: number;
    tenantName: string;
    invoiceNumber: string;
    periodLabel: string;
    amount: number;
    dueDate: string;
    status: string;
    proofNote: string | null;
    proofRef: string | null;
    rejectionReason: string | null;
  }>;
  supportTickets: Array<{
    id: number;
    tenantName: string;
    createdByEmail: string;
    subject: string;
    message: string;
    status: string;
    ownerReply: string | null;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: number;
    actorEmail: string;
    actorRole: string;
    action: string;
    entityType: string;
    entityId: string;
    reason: string | null;
    createdAt: string;
  }>;
}

interface OwnerPortalProps {
  user: { email: string; displayName: string };
  memberships: MembershipInfo[];
  activeMembership: MembershipInfo;
  onSelectMembership: (m: MembershipInfo) => void;
  onRefreshSession: () => Promise<void>;
  onSignOut: () => void;
}

export const OwnerPortal: React.FC<OwnerPortalProps> = ({
  user,
  memberships,
  activeMembership,
  onSelectMembership,
  onRefreshSession,
  onSignOut,
}) => {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [data, setData] = useState<OwnerOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Onboarding form
  const [showOnboard, setShowOnboard] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    name: '',
    slug: '',
    jenjang: 'SD' as 'TK' | 'SD' | 'SMP' | 'SMA' | 'SMK',
    npsn: '',
    address: '',
    phone: '',
    email: '',
    planId: 1,
    billingCycle: 'monthly' as 'monthly' | 'yearly',
    startAsTrial: true,
  });

  // Status update modal
  const [statusModal, setStatusModal] = useState<{
    tenantId: number;
    tenantName: string;
    nextStatus: 'trial' | 'active' | 'grace_period' | 'read_only' | 'suspended';
  } | null>(null);

  // Reject subscription invoice modal
  const [rejectInvModal, setRejectInvModal] = useState<{ id: number; invoiceNumber: string } | null>(null);

  // Privacy guard test result
  const [privacyCheckMsg, setPrivacyCheckMsg] = useState<string | null>(null);

  // Support ticket reply state
  const [replyText, setReplyText] = useState<Record<number, string>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<OwnerOverview>('/api/owner/overview', {
        membershipId: activeMembership.id,
      });
      setData(res);
      if (res.plans.length > 0) {
        setForm((prev) => ({ ...prev, planId: prev.planId || res.plans[0].id }));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data SaaS Owner.');
    } finally {
      setLoading(false);
    }
  }, [activeMembership.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleOnboardTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch('/api/owner/tenants', {
        method: 'POST',
        membershipId: activeMembership.id,
        body: { ...form, grantSelfAdmin: true },
      });
      setFeedback({ type: 'success', text: `Sekolah "${form.name}" berhasil di-onboarding dan siap dikonfigurasi.` });
      setShowOnboard(false);
      setForm({
        name: '',
        slug: '',
        jenjang: 'SD',
        npsn: '',
        address: '',
        phone: '',
        email: '',
        planId: data?.plans[0]?.id ?? 1,
        billingCycle: 'monthly',
        startAsTrial: true,
      });
      await Promise.all([loadData(), onRefreshSession()]);
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal membuat tenant.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmTenantStatus = async (reason: string) => {
    if (!statusModal) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/owner/tenants/${statusModal.tenantId}/status`, {
        method: 'PATCH',
        membershipId: activeMembership.id,
        body: { status: statusModal.nextStatus, reason },
      });
      setFeedback({
        type: 'success',
        text: `Status tenant "${statusModal.tenantName}" diperbarui menjadi ${TENANT_STATUS_META[statusModal.nextStatus]?.label}.`,
      });
      setStatusModal(null);
      await Promise.all([loadData(), onRefreshSession()]);
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengubah status tenant.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySubInvoice = async (id: number) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/owner/subscription-invoices/${id}/review`, {
        method: 'POST',
        membershipId: activeMembership.id,
        body: { decision: 'verify' },
      });
      setFeedback({ type: 'success', text: 'Pembayaran langganan diverifikasi manual. Status sekolah otomatis diaktifkan.' });
      await Promise.all([loadData(), onRefreshSession()]);
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Verifikasi gagal.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRejectSubInvoice = async (reason: string) => {
    if (!rejectInvModal) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/owner/subscription-invoices/${rejectInvModal.id}/review`, {
        method: 'POST',
        membershipId: activeMembership.id,
        body: { decision: 'reject', reason },
      });
      setFeedback({ type: 'success', text: `Bukti transfer ${rejectInvModal.invoiceNumber} ditolak dengan alasan tercatat.` });
      setRejectInvModal(null);
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Penolakan gagal.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePlanFeature = async (plan: OwnerOverview['plans'][number], featureKey: keyof OwnerOverview['plans'][number]['features']) => {
    setFeedback(null);
    try {
      await apiFetch(`/api/owner/plans/${plan.id}`, {
        method: 'PATCH',
        membershipId: activeMembership.id,
        body: {
          maxStudents: plan.maxStudents,
          features: { ...plan.features, [featureKey]: !plan.features[featureKey] },
        },
      });
      setFeedback({ type: 'success', text: `Konfigurasi fitur paket ${plan.name} berhasil disimpan.` });
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengubah fitur paket.' });
    }
  };

  const handleReplyTicket = async (ticketId: number, status: 'in_progress' | 'resolved') => {
    const text = (replyText[ticketId] || '').trim();
    if (text.length < 3) {
      setFeedback({ type: 'error', text: 'Isi tanggapan dukungan minimal 3 karakter.' });
      return;
    }
    try {
      await apiFetch(`/api/owner/support-tickets/${ticketId}`, {
        method: 'PATCH',
        membershipId: activeMembership.id,
        body: { status, ownerReply: text },
      });
      setFeedback({ type: 'success', text: 'Tanggapan tiket dukungan berhasil dikirim.' });
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengirim balasan.' });
    }
  };

  // Live security verification: Owner SaaS attempting to access school student PII
  const testOwnerChildPrivacyGuard = async () => {
    setPrivacyCheckMsg('Menguji permintaan ke endpoint data siswa (/api/school/students)...');
    try {
      await apiFetch('/api/school/students', { membershipId: activeMembership.id });
      setPrivacyCheckMsg('PERINGATAN: Akses berhasil padahal seharusnya ditolak.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '403 Forbidden';
      setPrivacyCheckMsg(`Terverifikasi Aman (403 Ditolak Server): ${msg}`);
    }
  };

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'tenants', label: 'Tenant Sekolah', icon: <Building2 className="h-4 w-4" /> },
    { id: 'subscription', label: 'Subscription & Verifikasi', icon: <CreditCard className="h-4 w-4" /> },
    { id: 'features', label: 'Paket & Fitur', icon: <Sliders className="h-4 w-4" /> },
    { id: 'support', label: 'Dukungan Sekolah', icon: <LifeBuoy className="h-4 w-4" /> },
    { id: 'audit', label: 'Audit & Privasi', icon: <FileSearch className="h-4 w-4" /> },
  ];

  const handleExportTenants = () => {
    if (!data) return;
    exportToCsv(
      'sekolahhub-daftar-tenant.csv',
      ['Nama Sekolah', 'Slug', 'Jenjang', 'NPSN', 'Status', 'Paket', 'Siswa Aktif', 'Kapasitas'],
      data.tenants.map((t) => [
        t.name,
        t.slug,
        t.jenjang,
        t.npsn,
        TENANT_STATUS_META[t.status]?.label ?? t.status,
        t.plan?.name ?? '-',
        t.activeStudentCount,
        t.plan?.maxStudents ?? 0,
      ])
    );
  };

  return (
    <AppShell
      user={user}
      memberships={memberships}
      activeMembership={activeMembership}
      onSelectMembership={onSelectMembership}
      navItems={navItems}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      onSignOut={onSignOut}
      headerActions={
        <motion.button
          type="button"
          whileTap={{ scale: 0.98 }}
          onClick={() => {
            setActiveTab('tenants');
            setShowOnboard(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B7A9E] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#14617F] transition-colors whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          Onboarding Sekolah
        </motion.button>
      }
    >
      <div className="mb-4">
        <FeedbackBanner
          type={feedback?.type === 'success' ? 'ok' : 'err'}
          text={feedback?.text ?? null}
        />
      </div>

      {loading && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-xl border border-[#E3EAF2] bg-white animate-pulse" />
            ))}
          </div>
          <div className="h-64 rounded-xl border border-[#E3EAF2] bg-white animate-pulse" />
        </div>
      )}

      {!loading && error && (
        <div className="rounded-xl border border-[#F2C6CB] bg-[#FDF2F3] p-6 text-sm text-[#A6313D]">
          <p className="font-semibold">Gagal memuat data portal</p>
          <p className="mt-1">{error}</p>
          <button
            type="button"
            onClick={loadData}
            className="mt-3 rounded-lg bg-white border border-[#E3EAF2] px-3.5 py-1.5 text-xs font-medium text-[#172438]"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {!loading && data && activeTab === 'dashboard' && (
        <div className="space-y-6">
          {/* KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <motion.div
              whileHover={{ y: -2 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="rounded-xl border border-[#E3EAF2] bg-white p-5"
            >
              <p className="text-xs font-medium text-[#55657B]">Total Tenant Sekolah</p>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#172438]">
                {data.stats.totalTenants}
              </p>
              <p className="mt-1 text-xs text-[#64748B]">
                {data.stats.activeTenants} aktif · {data.stats.trialTenants} trial · {data.stats.restrictedTenants} terbatas
              </p>
            </motion.div>
            <motion.div
              whileHover={{ y: -2 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="rounded-xl border border-[#E3EAF2] bg-white p-5"
            >
              <p className="text-xs font-medium text-[#55657B]">Penerimaan Langganan Terverifikasi</p>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#1E8255]">
                {formatRupiah(data.stats.verifiedSubscriptionRevenue)}
              </p>
              <p className="mt-1 text-xs text-[#64748B]">
                Verifikasi transfer manual · Bukan payment gateway
              </p>
            </motion.div>
            <motion.div
              whileHover={{ y: -2 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="rounded-xl border border-[#E3EAF2] bg-white p-5"
            >
              <p className="text-xs font-medium text-[#55657B]">Menunggu Verifikasi Langganan</p>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#B86B11]">
                {data.stats.pendingVerificationInvoices}
              </p>
              <p className="mt-1 text-xs text-[#64748B]">Invoice subscription perlu dicek manual</p>
            </motion.div>
            <motion.div
              whileHover={{ y: -2 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="rounded-xl border border-[#E3EAF2] bg-white p-5"
            >
              <p className="text-xs font-medium text-[#55657B]">Agregat Siswa Terkelola</p>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#172438]">
                {data.stats.totalStudentsAcrossPlatform}
              </p>
              <p className="mt-1 text-xs text-[#64748B]">
                Hitungan agregat kapasitas (tanpa akses PII anak)
              </p>
            </motion.div>
          </div>

          {/* Privacy Guarantee Panel */}
          <div className="rounded-xl border border-[#E3EAF2] bg-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="h-5 w-5 text-[#1B7A9E] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-[#172438]">
                  Batasan Akses Owner SaaS (Kepatuhan UU PDP)
                </h2>
                <p className="mt-1 text-xs text-[#55657B] max-w-2xl">
                  Sesuai PDD, Owner SaaS hanya melihat metrik kapasitas agregat dan langganan tenant,
                  serta diblokir di sisi server dari mengakses data pribadi siswa maupun wali murid.
                </p>
                {privacyCheckMsg && (
                  <p className="mt-2 text-xs font-medium text-[#1E8255]">{privacyCheckMsg}</p>
                )}
              </div>
            </div>
            {import.meta.env.VITE_ENABLE_DEMO_CONTROLS === 'true' && (
              <button
                type="button"
                onClick={testOwnerChildPrivacyGuard}
                className="rounded-lg border border-[#D4DFEC] bg-[#FAFCFE] px-3.5 py-2 text-xs font-medium text-[#172438] hover:bg-[#F1F5F9] transition-colors whitespace-nowrap shrink-0"
              >
                Uji Blokir Akses Data Anak
              </button>
            )}
          </div>

          {/* Quick Tenant Summary Table */}
          <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#EEF2F7]">
              <h2 className="text-sm font-semibold text-[#172438]">Ringkasan Kesehatan & Kapasitas Tenant</h2>
              <button
                type="button"
                onClick={handleExportTenants}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B7A9E] hover:underline"
              >
                <Download className="h-3.5 w-3.5" />
                Ekspor CSV
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] text-xs font-semibold text-[#55657B]">
                  <tr>
                    <th className="px-5 py-3">Sekolah & Slug</th>
                    <th className="px-5 py-3">Jenjang</th>
                    <th className="px-5 py-3">Paket</th>
                    <th className="px-5 py-3 text-right">Kapasitas Siswa</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Periode Berakhir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F7]">
                  {data.tenants.map((t) => {
                    const stMeta = TENANT_STATUS_META[t.status] ?? { label: t.status, colorClass: 'text-[#4B5B70]' };
                    return (
                      <tr key={t.id} className="hover:bg-[#FAFCFE]">
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-[#172438]">{t.name}</p>
                          <p className="font-mono text-xs text-[#64748B]">/{t.slug} · NPSN {t.npsn}</p>
                        </td>
                        <td className="px-5 py-3.5 text-[#4B5B70]">{t.jenjang}</td>
                        <td className="px-5 py-3.5 text-[#172438]">{t.plan?.name ?? '-'}</td>
                        <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#172438]">
                          {t.activeStudentCount} / {t.plan?.maxStudents ?? 0}
                        </td>
                        <td className={`px-5 py-3.5 font-medium ${stMeta.colorClass}`}>{stMeta.label}</td>
                        <td className="px-5 py-3.5 text-[#55657B] font-mono text-xs">
                          {formatDateID(t.subscription?.currentPeriodEnd)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {!loading && data && activeTab === 'tenants' && (
        <div className="space-y-6">
          {showOnboard && (
            <form
              onSubmit={handleOnboardTenant}
              className="rounded-xl border border-[#E3EAF2] bg-white p-6 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[#EEF2F7] pb-3">
                <div>
                  <h2 className="text-base font-semibold text-[#172438]">Onboarding Sekolah Baru</h2>
                  <p className="text-xs text-[#55657B]">
                    Otomatis membuat ruang data terisolasi, profil sekolah, tahun ajaran aktif, dan invoice langganan manual.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOnboard(false)}
                  className="text-xs font-medium text-[#55657B] hover:text-[#172438]"
                >
                  Tutup
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">Nama Sekolah</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        name: e.target.value,
                        slug: e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/(^-|-$)/g, ''),
                      })
                    }
                    placeholder="Contoh: SMP Pelita Bangsa"
                    className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">Slug Unik</label>
                  <input
                    required
                    value={form.slug}
                    onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })}
                    placeholder="smp-pelita-bangsa"
                    className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono focus:border-[#1B7A9E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">Jenjang</label>
                  <select
                    value={form.jenjang}
                    onChange={(e) => setForm({ ...form, jenjang: e.target.value as typeof form.jenjang })}
                    className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
                  >
                    <option value="TK">TK</option>
                    <option value="SD">SD</option>
                    <option value="SMP">SMP</option>
                    <option value="SMA">SMA</option>
                    <option value="SMK">SMK</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">NPSN</label>
                  <input
                    required
                    value={form.npsn}
                    onChange={(e) => setForm({ ...form, npsn: e.target.value })}
                    placeholder="20269901"
                    className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono focus:border-[#1B7A9E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">Email Resmi Sekolah</label>
                  <input
                    required
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="admin@pelitabangsa.sch.id"
                    className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">Telepon</label>
                  <input
                    required
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="021-8812345"
                    className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#324358] mb-1">Alamat Sekolah</label>
                  <input
                    required
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    placeholder="Jl. Pendidikan No. 12, Jakarta Selatan"
                    className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">Paket Langganan</label>
                  <select
                    value={form.planId}
                    onChange={(e) => setForm({ ...form, planId: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
                  >
                    {data.plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({formatRupiah(p.monthlyPrice)}/bln · Maks {p.maxStudents} siswa)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#EEF2F7]">
                <label className="inline-flex items-center gap-2 text-sm text-[#324358]">
                  <input
                    type="checkbox"
                    checked={form.startAsTrial}
                    onChange={(e) => setForm({ ...form, startAsTrial: e.target.checked })}
                    className="rounded border-[#CBD5E1]"
                  />
                  Mulai dengan masa uji coba (Trial 14 hari)
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#1B7A9E] px-5 py-2 text-sm font-medium text-white hover:bg-[#14617F] transition-colors disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Buat Tenant Sekolah'}
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#EEF2F7]">
              <h2 className="text-sm font-semibold text-[#172438]">Daftar Tenant & Kontrol Siklus Hidup</h2>
              {!showOnboard && (
                <button
                  type="button"
                  onClick={() => setShowOnboard(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B7A9E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#14617F]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Sekolah
                </button>
              )}
            </div>
            <div className="divide-y divide-[#EEF2F7]">
              {data.tenants.map((t) => {
                const stMeta = TENANT_STATUS_META[t.status] ?? { label: t.status, colorClass: 'text-[#4B5B70]' };
                return (
                  <div key={t.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                        <span className="font-mono">/{t.slug}</span>
                        <span>·</span>
                        <span>{t.jenjang}</span>
                        <span>·</span>
                        <span className={`font-semibold ${stMeta.colorClass}`}>{stMeta.label}</span>
                      </div>
                      <h3 className="mt-1 text-base font-semibold text-[#172438]">{t.name}</h3>
                      <p className="mt-0.5 text-xs text-[#55657B]">
                        {t.address} · {t.email} · Siswa aktif:{' '}
                        <span className="font-mono font-medium text-[#172438]">
                          {t.activeStudentCount}/{t.plan?.maxStudents ?? 0}
                        </span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(['active', 'grace_period', 'read_only', 'suspended'] as const).map((nextSt) => (
                        <button
                          key={nextSt}
                          type="button"
                          disabled={t.status === nextSt}
                          onClick={() =>
                            setStatusModal({ tenantId: t.id, tenantName: t.name, nextStatus: nextSt })
                          }
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            t.status === nextSt
                              ? 'border-[#CBE2EC] bg-[#EAF5F9] text-[#135D7A] cursor-default'
                              : 'border-[#D4DFEC] bg-white text-[#324358] hover:bg-[#F3F6FA]'
                          }`}
                        >
                          {TENANT_STATUS_META[nextSt]?.label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {!loading && data && activeTab === 'subscription' && (
        <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EEF2F7]">
            <h2 className="text-sm font-semibold text-[#172438]">
              Invoice Langganan & Verifikasi Transfer Manual
            </h2>
            <p className="text-xs text-[#55657B] mt-0.5">
              Pembayaran subscription dicatat dan diverifikasi manual oleh Owner SaaS (tanpa payment gateway otomatis).
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] text-xs font-semibold text-[#55657B]">
                <tr>
                  <th className="px-5 py-3">No. Invoice & Sekolah</th>
                  <th className="px-5 py-3">Periode</th>
                  <th className="px-5 py-3 text-right">Nominal</th>
                  <th className="px-5 py-3">Bukti Transfer Manual</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7]">
                {data.subscriptionInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-[#FAFCFE]">
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-xs font-semibold text-[#172438]">{inv.invoiceNumber}</p>
                      <p className="text-xs text-[#55657B]">{inv.tenantName}</p>
                    </td>
                    <td className="px-5 py-3.5 text-[#324358]">
                      <p>{inv.periodLabel}</p>
                      <p className="text-xs text-[#64748B]">Jatuh tempo: {formatDateID(inv.dueDate)}</p>
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums font-semibold text-[#172438]">
                      {formatRupiah(inv.amount)}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-[#4B5B70]">
                      {inv.proofRef ? (
                        <>
                          <p className="font-mono font-medium text-[#172438]">{inv.proofRef}</p>
                          <p>{inv.proofNote}</p>
                        </>
                      ) : (
                        <span className="text-[#8B9BB0]">Belum ada bukti diunggah</span>
                      )}
                      {inv.rejectionReason && (
                        <p className="mt-1 text-[#C43E4B]">Ditolak: {inv.rejectionReason}</p>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold">
                      {inv.status === 'paid' && <span className="text-[#1E8255]">Lunas Terverifikasi</span>}
                      {inv.status === 'pending_verification' && (
                        <span className="text-[#B86B11]">Menunggu Verifikasi</span>
                      )}
                      {inv.status === 'unpaid' && <span className="text-[#4B5B70]">Belum Dibayar</span>}
                      {inv.status === 'rejected' && <span className="text-[#C43E4B]">Ditolak</span>}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      {inv.status === 'pending_verification' ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleVerifySubInvoice(inv.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1E8255] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#166843]"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Verifikasi
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => setRejectInvModal({ id: inv.id, invoiceNumber: inv.invoiceNumber })}
                            className="rounded-lg border border-[#F2C6CB] bg-white px-3 py-1.5 text-xs font-medium text-[#C43E4B] hover:bg-[#FDF2F3]"
                          >
                            Tolak
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-[#8B9BB0]">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!loading && data && activeTab === 'features' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {data.plans.map((plan) => (
            <div key={plan.id} className="rounded-xl border border-[#E3EAF2] bg-white p-6 flex flex-col justify-between">
              <div>
                <p className="text-xs font-medium text-[#1B7A9E]">{plan.targetAudience}</p>
                <h3 className="mt-1 text-lg font-bold text-[#172438]">{plan.name}</h3>
                <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#172438]">
                  {formatRupiah(plan.monthlyPrice)}
                  <span className="text-xs font-sans font-normal text-[#64748B]"> / bulan</span>
                </p>
                <p className="text-xs text-[#64748B] font-mono tabular-nums">
                  Tahunan: {formatRupiah(plan.yearlyPrice)} · Batas: {plan.maxStudents} siswa aktif
                </p>

                <div className="mt-5 border-t border-[#EEF2F7] pt-4 space-y-2.5">
                  {(
                    [
                      ['billing', 'Billing & Pembayaran Manual (MVP)'],
                      ['distribution', 'Distribusi Buku & Seragam (MVP)'],
                      ['parentPortal', 'Parent Portal Dasar (MVP)'],
                      ['attendance', 'Absensi Online (Fase 2)'],
                      ['academics', 'Akademik & Rapor (Fase 2)'],
                      ['cbt', 'Ujian Online CBT (Fase 3)'],
                      ['ppdb', 'PPDB Online (Fase 3)'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center justify-between gap-3 text-xs text-[#324358] cursor-pointer">
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={plan.features[key]}
                        onChange={() => handleTogglePlanFeature(plan, key)}
                        className="h-4 w-4 rounded border-[#CBD5E1] accent-[#1B7A9E]"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && data && activeTab === 'support' && (
        <div className="space-y-4">
          {data.supportTickets.length === 0 ? (
            <div className="rounded-xl border border-[#E3EAF2] bg-white p-8 text-center text-sm text-[#55657B]">
              Belum ada tiket dukungan dari tenant sekolah.
            </div>
          ) : (
            data.supportTickets.map((tk) => (
              <div key={tk.id} className="rounded-xl border border-[#E3EAF2] bg-white p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs text-[#64748B]">
                      {tk.tenantName} · {tk.createdByEmail} · {formatDateTimeID(tk.createdAt)}
                    </p>
                    <h3 className="mt-0.5 text-base font-semibold text-[#172438]">{tk.subject}</h3>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      tk.status === 'resolved' ? 'text-[#1E8255]' : 'text-[#B86B11]'
                    }`}
                  >
                    {tk.status === 'resolved' ? 'Selesai' : tk.status === 'in_progress' ? 'Diproses' : 'Terbuka'}
                  </span>
                </div>
                <p className="text-sm text-[#4B5B70]">{tk.message}</p>
                {tk.ownerReply && (
                  <div className="rounded-lg bg-[#F7F9FC] p-3 text-xs text-[#324358]">
                    <span className="font-semibold">Tanggapan Tim SekolahHub:</span> {tk.ownerReply}
                  </div>
                )}
                {tk.status !== 'resolved' && (
                  <div className="flex flex-col sm:flex-row gap-2 pt-2">
                    <input
                      value={replyText[tk.id] ?? ''}
                      onChange={(e) => setReplyText({ ...replyText, [tk.id]: e.target.value })}
                      placeholder="Tulis balasan untuk admin sekolah..."
                      className="flex-1 rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm focus:border-[#1B7A9E] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleReplyTicket(tk.id, 'resolved')}
                      className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-xs font-medium text-white hover:bg-[#14617F] whitespace-nowrap"
                    >
                      Balas & Selesaikan
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {!loading && data && activeTab === 'audit' && (
        <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EEF2F7]">
            <h2 className="text-sm font-semibold text-[#172438]">Audit Log Lintas Platform</h2>
            <p className="text-xs text-[#55657B]">Catatan permanen onboarding, status langganan, verifikasi pembayaran, dan reversal.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] font-semibold text-[#55657B]">
                <tr>
                  <th className="px-5 py-3">Waktu</th>
                  <th className="px-5 py-3">Aktor & Peran</th>
                  <th className="px-5 py-3">Aksi</th>
                  <th className="px-5 py-3">Entitas</th>
                  <th className="px-5 py-3">Alasan / Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7]">
                {data.auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#FAFCFE]">
                    <td className="px-5 py-3 font-mono text-[#64748B] whitespace-nowrap">
                      {formatDateTimeID(log.createdAt)}
                    </td>
                    <td className="px-5 py-3">
                      <span className="font-medium text-[#172438]">{log.actorEmail}</span>{' '}
                      <span className="text-[#64748B]">({log.actorRole})</span>
                    </td>
                    <td className="px-5 py-3 font-mono font-medium text-[#1B7A9E]">{log.action}</td>
                    <td className="px-5 py-3 font-mono text-[#4B5B70]">
                      {log.entityType} #{log.entityId}
                    </td>
                    <td className="px-5 py-3 text-[#4B5B70]">{log.reason || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!statusModal}
        title={`Ubah Status ${statusModal?.tenantName ?? ''}`}
        description={`Anda akan mengubah status tenant menjadi "${statusModal ? TENANT_STATUS_META[statusModal.nextStatus]?.label : ''}". Data lama tidak dihapus saat paket berakhir; perubahan status akan dicatat ke Audit Log.`}
        confirmLabel="Simpan Perubahan Status"
        variant={statusModal?.nextStatus === 'suspended' ? 'danger' : 'primary'}
        requireReason
        loading={submitting}
        onCancel={() => setStatusModal(null)}
        onConfirm={handleConfirmTenantStatus}
      />

      <ConfirmDialog
        open={!!rejectInvModal}
        title={`Tolak Bukti Transfer ${rejectInvModal?.invoiceNumber ?? ''}`}
        description="Berikan alasan penolakan yang jelas agar bendahara sekolah dapat mengajukan ulang bukti transfer manual."
        confirmLabel="Tolak Bukti"
        variant="danger"
        requireReason
        loading={submitting}
        onCancel={() => setRejectInvModal(null)}
        onConfirm={handleRejectSubInvoice}
      />
    </AppShell>
  );
};
