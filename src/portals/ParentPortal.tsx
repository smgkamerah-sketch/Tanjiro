import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch, MembershipInfo } from '../lib/api';
import { AppShell, NavItem } from '../components/AppShell';
import { ReceiptData, ReceiptModal } from '../components/ReceiptModal';
import { ProofPreviewModal } from '../components/ProofPreviewModal';
import { FeedbackBanner } from '../components/FeedbackBanner';
import {
  DIST_STATUS_META,
  formatDateID,
  formatDateTimeID,
  formatRupiah,
  INVOICE_STATUS_META,
  PAYMENT_STATUS_META,
} from '../lib/format';
import {
  Bell,
  BookOpen,
  Eye,
  Package,
  Printer,
  Receipt,
  ShieldCheck,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';

const DEMO_CONTROLS_ENABLED = import.meta.env.VITE_ENABLE_DEMO_CONTROLS === 'true';
const ALLOWED_PROOF_MIMES = ['image/jpeg', 'image/png', 'application/pdf'];
const MAX_PROOF_BYTES = 2 * 1024 * 1024;

interface ParentOverview {
  guardian: { id: number; fullName: string; relation: string; phone: string; email: string } | null;
  school: { name: string; jenjang: string; phone: string } | null;
  bankAccountInfo: string;
  unlinkedStudentTestId: number | null;
  children: Array<{
    id: number;
    nis: string;
    nisn: string;
    fullName: string;
    gender: string;
    birthDate: string;
    achievements: string[];
    className: string;
    gradeLevel: string;
    totalBalance: number;
    invoices: Array<{
      id: number;
      invoiceNumber: string;
      billingType: string;
      periodMonth: string;
      title: string;
      netAmount: number;
      paidAmount: number;
      balance: number;
      dueDate: string;
      liveStatus: string;
    }>;
    payments: Array<{
      id: number;
      receiptNumber: string;
      method: string;
      amount: number;
      paymentDate: string;
      proofReference: string;
      proofFileName: string | null;
      proofFileMime?: string | null;
      proofFileSize?: number | null;
      hasProofFile?: boolean;
      payerNote: string;
      status: string;
      rejectionReason: string | null;
      reversalReason: string | null;
    }>;
    distributions: Array<{
      id: number;
      allocatedQty: number;
      takenQty: number;
      remainingQty: number;
      status: string;
      officerName: string | null;
      receiptNote: string | null;
      item: { name: string; sizeVariant: string; category: string } | null;
    }>;
  }>;
  notifications: Array<{
    id: number;
    targetType: string;
    category: string;
    title: string;
    message: string;
    createdAt: string;
  }>;
}

interface ParentPortalProps {
  user: { email: string; displayName: string };
  memberships: MembershipInfo[];
  activeMembership: MembershipInfo;
  onSelectMembership: (m: MembershipInfo) => void;
  onSignOut: () => void;
}

export const ParentPortal: React.FC<ParentPortalProps> = ({
  user,
  memberships,
  activeMembership,
  onSelectMembership,
  onSignOut,
}) => {
  const [activeTab, setActiveTab] = useState('billing');
  const [data, setData] = useState<ParentOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedChildId, setSelectedChildId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [privacyTestResult, setPrivacyTestResult] = useState<string | null>(null);

  // Proof upload modal
  const [uploadInvoice, setUploadInvoice] = useState<{ id: number; title: string; balance: number } | null>(null);
  const [proofForm, setProofForm] = useState({
    amount: 0,
    paymentDate: new Date().toISOString().slice(0, 10),
    proofReference: '',
    proofFileName: '',
    proofFileMime: '',
    proofFileSize: 0,
    proofFileData: '',
    payerNote: '',
  });
  const [fileError, setFileError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [receiptModal, setReceiptModal] = useState<ReceiptData | null>(null);
  const [previewProof, setPreviewProof] = useState<{ paymentId: number; receiptNumber: string; fileName: string } | null>(null);

  useEffect(() => {
    if (!uploadInvoice) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        setUploadInvoice(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [uploadInvoice, submitting]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<ParentOverview>('/api/parent/overview', {
        membershipId: activeMembership.id,
      });
      setData(res);
      if (res.children.length > 0) {
        setSelectedChildId((prev) =>
          prev && res.children.some((c) => c.id === prev) ? prev : res.children[0].id
        );
      }
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal memuat Portal Wali.' });
    } finally {
      setLoading(false);
    }
  }, [activeMembership.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activeChild = data?.children.find((c) => c.id === selectedChildId) ?? data?.children[0] ?? null;

  const handleSelectProofFile = (file: File | undefined) => {
    setFileError(null);
    if (!file) {
      setProofForm((prev) => ({
        ...prev,
        proofFileName: '',
        proofFileMime: '',
        proofFileSize: 0,
        proofFileData: '',
      }));
      return;
    }

    if (!ALLOWED_PROOF_MIMES.includes(file.type)) {
      setFileError('Format file harus JPG, PNG, atau PDF.');
      return;
    }
    if (file.size > MAX_PROOF_BYTES) {
      setFileError('Ukuran file bukti maksimal 2MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      setProofForm((prev) => ({
        ...prev,
        proofFileName: file.name,
        proofFileMime: file.type,
        proofFileSize: file.size,
        proofFileData: result,
      }));
    };
    reader.onerror = () => {
      setFileError('Gagal membaca file bukti transfer. Silakan pilih ulang.');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChild || !uploadInvoice) return;
    if (!proofForm.proofFileData || !proofForm.proofFileMime) {
      setFileError('Unggah file bukti transfer (JPG, PNG, atau PDF maks. 2MB) terlebih dahulu.');
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    setFileError(null);
    try {
      await apiFetch('/api/parent/payments/submit-proof', {
        method: 'POST',
        membershipId: activeMembership.id,
        body: {
          studentId: activeChild.id,
          invoiceId: uploadInvoice.id,
          amount: proofForm.amount,
          paymentDate: proofForm.paymentDate,
          proofReference: proofForm.proofReference,
          proofFileName: proofForm.proofFileName,
          proofFileMime: proofForm.proofFileMime,
          proofFileData: proofForm.proofFileData,
          payerNote: proofForm.payerNote,
        },
      });
      setFeedback({
        type: 'success',
        text: 'Bukti transfer berhasil diunggah dengan status "Menunggu Verifikasi". Saldo tagihan akan berkurang otomatis setelah bendahara memverifikasi mutasi.',
      });
      setUploadInvoice(null);
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengirim bukti transfer.' });
    } finally {
      setSubmitting(false);
    }
  };

  const testOtherChildAccess = async () => {
    if (!data?.unlinkedStudentTestId) return;
    setPrivacyTestResult('Menguji akses data anak lain yang tidak terhubung...');
    try {
      await apiFetch(`/api/parent/children/${data.unlinkedStudentTestId}`, {
        membershipId: activeMembership.id,
      });
      setPrivacyTestResult('PERINGATAN: Data anak lain terbuka!');
    } catch (err: unknown) {
      setPrivacyTestResult(
        `Terverifikasi Aman (403 Ditolak Server): ${err instanceof Error ? err.message : 'Akses ditolak'}`
      );
    }
  };

  const navItems: NavItem[] = [
    { id: 'billing', label: 'Tagihan & Pembayaran', icon: <Receipt className="h-4 w-4" /> },
    { id: 'distribution', label: 'Buku & Seragam', icon: <Package className="h-4 w-4" /> },
    { id: 'announcements', label: 'Pengumuman & Pengingat', icon: <Bell className="h-4 w-4" /> },
    { id: 'profile', label: 'Profil Anak & Keamanan', icon: <UserCheck className="h-4 w-4" /> },
  ];

  const secondaryNavItems: NavItem[] = [
    { id: 'academics_future', label: 'Nilai, Rapor & Absensi', icon: <BookOpen className="h-4 w-4" />, phaseNote: 'Fase 2' },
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
      <div className="pb-20 lg:pb-6 space-y-5">
        <FeedbackBanner
          type={feedback?.type === 'success' ? 'ok' : 'err'}
          text={feedback?.text ?? null}
          onRetry={feedback?.type === 'error' && !data ? loadData : undefined}
        />

        {loading && <div className="h-64 rounded-xl border border-[#E3EAF2] bg-white animate-pulse" />}

        {!loading && data && (
          <>
            {/* Mobile-First Child Switcher Bar */}
            <div className="rounded-xl border border-[#E3EAF2] bg-white p-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-[#64748B]">
                    Wali Terverifikasi: <strong className="text-[#172438]">{data.guardian?.fullName}</strong> ({data.guardian?.relation})
                  </p>
                  <p className="text-xs text-[#55657B] mt-0.5">{data.school?.name}</p>
                </div>

                {/* Child Selector Segmented Buttons */}
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[#F1F5F9] p-1">
                  {data.children.map((ch) => {
                    const selected = ch.id === activeChild?.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => setSelectedChildId(ch.id)}
                        className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                          selected
                            ? 'bg-white text-[#135D7A] shadow-xs'
                            : 'text-[#55657B] hover:text-[#172438]'
                        }`}
                      >
                        {ch.fullName} · {ch.className}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {activeChild && activeTab === 'billing' && (
              <div className="space-y-5">
                {/* Summary & Manual Bank Transfer Info */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="lg:col-span-5 rounded-xl border border-[#E3EAF2] bg-white p-5">
                    <p className="text-xs text-[#55657B]">Total Sisa Tagihan ({activeChild.fullName})</p>
                    <p
                      className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
                        activeChild.totalBalance > 0 ? 'text-[#C43E4B]' : 'text-[#1E8255]'
                      }`}
                    >
                      {formatRupiah(activeChild.totalBalance)}
                    </p>
                    <p className="mt-1 text-xs text-[#64748B]">
                      Kelas {activeChild.className} · NIS {activeChild.nis}
                    </p>
                  </div>

                  <div className="lg:col-span-7 rounded-xl border border-[#E3EAF2] bg-white p-5">
                    <p className="text-xs font-semibold text-[#1B7A9E]">
                      Rekening Transfer Manual Sekolah (Tanpa Payment Gateway)
                    </p>
                    <p className="mt-1.5 text-sm font-medium text-[#172438]">{data.bankAccountInfo}</p>
                    <p className="mt-1.5 text-xs text-[#55657B]">
                      Lakukan transfer dari m-Banking / ATM, lalu unggah bukti transfer di bawah agar diverifikasi bendahara sekolah.
                    </p>
                  </div>
                </div>

                {/* Invoices List */}
                <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#EEF2F7]">
                    <h2 className="text-sm font-semibold text-[#172438]">Daftar Tagihan {activeChild.fullName}</h2>
                  </div>
                  <div className="divide-y divide-[#EEF2F7]">
                    {activeChild.invoices.map((inv) => {
                      const st = INVOICE_STATUS_META[inv.liveStatus] ?? { label: inv.liveStatus, colorClass: '' };
                      return (
                        <div key={inv.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                              <span className="font-mono">{inv.invoiceNumber}</span>
                              <span>·</span>
                              <span className={`font-semibold ${st.colorClass}`}>{st.label}</span>
                              <span>·</span>
                              <span>Jatuh tempo {formatDateID(inv.dueDate)}</span>
                            </div>
                            <h3 className="mt-1 text-sm font-semibold text-[#172438]">{inv.title}</h3>
                            <p className="mt-0.5 text-xs text-[#55657B] font-mono tabular-nums">
                              Tagihan Neto: {formatRupiah(inv.netAmount)} · Terverifikasi: {formatRupiah(inv.paidAmount)} ·{' '}
                              <strong className="text-[#172438]">Sisa: {formatRupiah(inv.balance)}</strong>
                            </p>
                          </div>

                          {inv.balance > 0 && inv.liveStatus !== 'cancelled' && (
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.98 }}
                              onClick={() => {
                                setFileError(null);
                                setUploadInvoice({ id: inv.id, title: inv.title, balance: inv.balance });
                                setProofForm({
                                  amount: inv.balance,
                                  paymentDate: new Date().toISOString().slice(0, 10),
                                  proofReference: '',
                                  proofFileName: '',
                                  proofFileMime: '',
                                  proofFileSize: 0,
                                  proofFileData: '',
                                  payerNote: `Transfer ${inv.title} - ${activeChild.fullName}`,
                                });
                              }}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1B7A9E] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#14617F] transition-colors whitespace-nowrap"
                            >
                              <Upload className="h-3.5 w-3.5" />
                              Unggah Bukti Transfer
                            </motion.button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Payment History & Resubmit Rejected Proof */}
                <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#EEF2F7]">
                    <h2 className="text-sm font-semibold text-[#172438]">Riwayat Pembayaran & Status Verifikasi</h2>
                  </div>
                  <div className="divide-y divide-[#EEF2F7]">
                    {activeChild.payments.length === 0 ? (
                      <p className="p-5 text-xs text-[#64748B]">Belum ada riwayat pembayaran.</p>
                    ) : (
                      activeChild.payments.map((pay) => {
                        const pSt = PAYMENT_STATUS_META[pay.status] ?? { label: pay.status, colorClass: '' };
                        return (
                          <div key={pay.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-mono font-semibold text-[#172438]">{pay.receiptNumber}</span>
                                <span className="text-[#94A3B8]">·</span>
                                <span className={`font-semibold ${pSt.colorClass}`}>{pSt.label}</span>
                                <span className="text-[#94A3B8]">·</span>
                                <span className="text-[#64748B]">{formatDateID(pay.paymentDate)}</span>
                              </div>
                              <p className="mt-1 font-mono text-sm font-bold tabular-nums text-[#172438]">
                                {formatRupiah(pay.amount)}{' '}
                                <span className="font-sans text-xs font-normal text-[#55657B]">
                                  ({pay.method === 'cash' ? 'Tunai' : `Transfer · ${pay.proofReference}`})
                                </span>
                              </p>
                              {pay.rejectionReason && (
                                <p className="mt-1.5 text-xs text-[#C43E4B]">
                                  Alasan penolakan: {pay.rejectionReason}
                                </p>
                              )}
                              {pay.reversalReason && (
                                <p className="mt-1.5 text-xs text-[#9A3412]">
                                  Koreksi reversal bendahara: {pay.reversalReason}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {pay.hasProofFile && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewProof({
                                      paymentId: pay.id,
                                      receiptNumber: pay.receiptNumber,
                                      fileName: pay.proofFileName || `bukti-${pay.receiptNumber}`,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-xs font-medium text-[#1B7A9E] hover:bg-[#F3F6FA] whitespace-nowrap"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  Lihat Bukti
                                </button>
                              )}
                              {pay.status === 'verified' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReceiptModal({
                                      schoolName: data.school?.name ?? 'Sekolah',
                                      receiptNumber: pay.receiptNumber,
                                      studentName: activeChild.fullName,
                                      studentNis: activeChild.nis,
                                      className: activeChild.className,
                                      method: pay.method,
                                      paymentDate: pay.paymentDate,
                                      proofReference: pay.proofReference,
                                      amount: pay.amount,
                                      status: pay.status,
                                      payerNote: pay.payerNote,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFEC] bg-white px-3.5 py-2 text-xs font-medium text-[#172438] hover:bg-[#F3F6FA] whitespace-nowrap"
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                  Lihat Kuitansi
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeChild && activeTab === 'distribution' && (
              <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
                <div className="px-5 py-4 border-b border-[#EEF2F7]">
                  <h2 className="text-sm font-semibold text-[#172438]">
                    Status Pengambilan Buku & Seragam — {activeChild.fullName}
                  </h2>
                </div>
                <div className="divide-y divide-[#EEF2F7]">
                  {activeChild.distributions.length === 0 ? (
                    <p className="p-6 text-sm text-[#64748B]">Belum ada alokasi buku atau seragam untuk anak ini.</p>
                  ) : (
                    activeChild.distributions.map((d) => {
                      const st = DIST_STATUS_META[d.status] ?? { label: d.status, colorClass: '' };
                      return (
                        <div key={d.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-[#172438]">{d.item?.name}</p>
                            <p className="text-xs text-[#55657B]">
                              {d.item?.sizeVariant} · Diambil{' '}
                              <strong className="font-mono">
                                {d.takenQty}/{d.allocatedQty}
                              </strong>
                            </p>
                            {d.receiptNote && <p className="mt-1 text-xs text-[#64748B]">Catatan: {d.receiptNote}</p>}
                          </div>
                          <span className={`text-xs font-semibold ${st.colorClass}`}>{st.label}</span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {activeTab === 'announcements' && (
              <div className="rounded-xl border border-[#E3EAF2] bg-white divide-y divide-[#EEF2F7]">
                {data.notifications.length === 0 ? (
                  <p className="p-6 text-sm text-[#64748B]">Belum ada pengumuman atau pengingat pribadi.</p>
                ) : (
                  data.notifications.map((n) => (
                    <div key={n.id} className="p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                        <span className="font-semibold text-[#1B7A9E]">
                          {n.targetType === 'guardian'
                            ? 'Pesan Pribadi Wali'
                            : n.targetType === 'class'
                              ? 'Pengumuman Kelas'
                              : 'Pengumuman Sekolah'}
                        </span>
                        <span className="font-mono">{formatDateTimeID(n.createdAt)}</span>
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-[#172438]">{n.title}</h3>
                      <p className="mt-1 text-sm text-[#4B5B70] leading-relaxed">{n.message}</p>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeChild && activeTab === 'profile' && (
              <div className="space-y-5">
                <div className="rounded-xl border border-[#E3EAF2] bg-white p-6 space-y-4">
                  <h2 className="text-base font-bold text-[#172438]">Profil Anak Terverifikasi</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    <div>
                      <p className="text-xs text-[#64748B]">Nama Lengkap</p>
                      <p className="font-semibold text-[#172438]">{activeChild.fullName}</p>
                    </div>
                    <div>
                      <p className="text-xs text-[#64748B]">Kelas Aktif</p>
                      <p className="font-semibold text-[#172438]">
                        Kelas {activeChild.className} ({activeChild.gradeLevel})
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#64748B]">NIS / NISN</p>
                      <p className="font-mono text-[#172438]">
                        {activeChild.nis} / {activeChild.nisn}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#64748B]">Tanggal Lahir</p>
                      <p className="text-[#172438]">{formatDateID(activeChild.birthDate)}</p>
                    </div>
                  </div>
                </div>

                {/* Live Server-Side Child Isolation Test */}
                <div className="rounded-xl border border-[#E3EAF2] bg-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#172438]">
                      <ShieldCheck className="h-4 w-4 text-[#1E8255]" />
                      Perlindungan Isolasi Data Anak (UU PDP)
                    </p>
                    <p className="mt-1 text-xs text-[#55657B]">
                      Akun wali Anda hanya dapat mengakses anak dengan relasi yang diverifikasi sekolah.
                    </p>
                    {privacyTestResult && (
                      <p className="mt-2 text-xs font-medium text-[#1E8255]">{privacyTestResult}</p>
                    )}
                  </div>
                  {DEMO_CONTROLS_ENABLED && data.unlinkedStudentTestId && (
                    <button
                      type="button"
                      onClick={testOtherChildAccess}
                      className="rounded-lg border border-[#D4DFEC] bg-[#FAFCFE] px-4 py-2 text-xs font-medium text-[#172438] hover:bg-[#F1F5F9] whitespace-nowrap shrink-0"
                    >
                      Uji Blokir Akses Anak Lain
                    </button>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'academics_future' && (
              <div className="rounded-xl border border-[#E3EAF2] bg-white p-6 max-w-xl">
                <p className="text-xs font-semibold text-[#1B7A9E]">Fase 2 — Belum Aktif di MVP</p>
                <h2 className="mt-1.5 text-lg font-bold text-[#172438]">Nilai, Rapor PDF & Absensi Harian</h2>
                <p className="mt-2 text-sm text-[#4B5B70]">
                  Sesuai PDD §04 M10, informasi nilai akademik, unduhan PDF rapor, dan rekap absensi akan otomatis tersedia di Parent Portal ketika modul Fase 2 diaktifkan oleh sekolah.
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Mobile Bottom Navigation Bar (<= 15% mobile sticky cap) */}
      <nav className="no-print fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-[#E3EAF2] bg-white px-2 py-2 lg:hidden">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium min-w-[64px] ${
                active ? 'text-[#1B7A9E]' : 'text-[#64748B]'
              }`}
            >
              {item.icon}
              <span className="truncate max-w-[72px]">{item.label.split(' ')[0]}</span>
            </button>
          );
        })}
      </nav>

      {/* Upload Manual Transfer Proof Modal */}
      <AnimatePresence>
        {uploadInvoice && activeChild && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            onClick={() => {
              if (!submitting) setUploadInvoice(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#172438]/40 p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSubmitProof}
              className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border border-[#E3EAF2] bg-white p-6 shadow-lg space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[#172438]">Unggah Bukti Transfer Manual</h3>
                  <p className="mt-1 text-xs text-[#55657B]">
                    {activeChild.fullName} · {uploadInvoice.title} (Sisa:{' '}
                    <strong className="font-mono">{formatRupiah(uploadInvoice.balance)}</strong>)
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setUploadInvoice(null)}
                  className="rounded-md p-1 text-[#55657B] hover:bg-[#F3F6FA]"
                  aria-label="Tutup modal bukti transfer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#324358] mb-1">Nominal Transfer (mendukung cicilan)</label>
                <input
                  required
                  type="number"
                  min={Math.min(10000, uploadInvoice.balance)}
                  max={uploadInvoice.balance}
                  value={proofForm.amount}
                  onChange={(e) => setProofForm({ ...proofForm, amount: Number(e.target.value) })}
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">Tanggal Transfer</label>
                  <input
                    required
                    type="date"
                    value={proofForm.paymentDate}
                    onChange={(e) => setProofForm({ ...proofForm, paymentDate: e.target.value })}
                    className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">No. Referensi Bank</label>
                  <input
                    required
                    value={proofForm.proofReference}
                    onChange={(e) => setProofForm({ ...proofForm, proofReference: e.target.value })}
                    placeholder="BSI-TRF-123456"
                    className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#324358] mb-1">
                  File Bukti Struk (JPG, PNG, atau PDF · Maks 2MB)
                </label>
                <input
                  required
                  type="file"
                  accept="image/jpeg,image/png,application/pdf"
                  onChange={(e) => handleSelectProofFile(e.target.files?.[0])}
                  className="w-full rounded-lg border border-[#D4DFEC] bg-[#FAFCFE] px-3 py-1.5 text-xs text-[#4B5B70]"
                />
                {proofForm.proofFileName && !fileError && (
                  <p className="mt-1.5 text-[11px] text-[#1E8255] font-medium">
                    Terpilih: {proofForm.proofFileName} ({(proofForm.proofFileSize / 1024).toFixed(0)} KB)
                  </p>
                )}
                {fileError && <p className="mt-1.5 text-[11px] text-[#C43E4B] font-medium">{fileError}</p>}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#324358] mb-1">Catatan untuk Bendahara</label>
                <input
                  value={proofForm.payerNote}
                  onChange={(e) => setProofForm({ ...proofForm, payerNote: e.target.value })}
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
                />
              </div>

              <p className="text-[11px] text-[#55657B]">
                Bukti transfer berstatus <strong>Menunggu Verifikasi</strong> dan belum mengurangi saldo tagihan sampai disetujui bendahara.
              </p>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setUploadInvoice(null)}
                  className="rounded-lg border border-[#D4DFEC] px-4 py-2 text-sm text-[#324358]"
                >
                  Batal
                </button>
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.98 }}
                  disabled={submitting || !proofForm.proofFileData}
                  className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-sm font-medium text-white hover:bg-[#14617F] disabled:opacity-50"
                >
                  {submitting ? 'Mengirim...' : 'Kirim Bukti Transfer'}
                </motion.button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      <ProofPreviewModal
        open={!!previewProof}
        proofUrl={previewProof ? `/api/parent/payments/${previewProof.paymentId}/proof` : null}
        membershipId={activeMembership.id}
        receiptNumber={previewProof?.receiptNumber}
        fileName={previewProof?.fileName}
        onClose={() => setPreviewProof(null)}
      />

      <ReceiptModal receipt={receiptModal} onClose={() => setReceiptModal(null)} />
    </AppShell>
  );
};
